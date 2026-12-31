"use client";
// Requests to decide: one table, the waiting ones first. A row opens the request in the side panel, with everything needed to
// decide it and the two buttons. Several waiting: tick them and say yes to all at once (saying no stays one at a time, with its
// reason). The page passes its own actions; nothing here knows what is being decided.
import { useState } from "react";
import { Records, Notice, useAct, type Col, type RowFilter } from "@/components/student/records";
import { Facts, usePanelOpen } from "@/components/student/record-list";
import { Btn, Fld, Note, Textarea } from "@/ui/parts";
import { SidePanel } from "@/ui/kit";
import type { PhoneBlock } from "@/phone/block";

type Said = { ok: boolean; message?: string; error?: string };
export type Request = { id: number; name: string; waiting: boolean; facts: [string, React.ReactNode][]; body?: React.ReactNode };

export function Decisions<T extends Request>({ title, named, rows, cols, filters, none, page = 25, yes, no, noteLabel = "Note", noteMax = 500, decide, many, extra, phone }: {
  /** How a request reads on a phone. */ phone?: (row: T) => PhoneBlock;
  title: string; named?: boolean; rows: T[]; cols: Col<T>[]; filters?: RowFilter<T>[]; none: string; page?: number;
  /** done: what is said afterwards, "Approved". */ yes: { word: string; done: string };
  /** needsNote: a reason has to be written before saying no. */ no: { word: string; done: string; needsNote?: boolean };
  noteLabel?: string; noteMax?: number;
  decide: (row: T, ok: boolean, note: string) => Promise<Said>;
  many?: (ids: number[]) => Promise<{ done: number; failed: { id: number; error: string }[] }>;
  /** more in the panel of a row, under its facts: opening a proof, another action. */ extra?: (row: T) => React.ReactNode;
}) {
  const [open, setOpen] = usePanelOpen<string>(null);
  const [on, setOn] = useState<Set<string>>(new Set());
  const [note, setNote] = useState("");
  const [failed, setFailed] = useState<Record<string, string>>({});
  const { pending, run, problem, setProblem, said, hush } = useAct();
  const now = rows.find((r) => String(r.id) === open) ?? null;
  const waiting = rows.filter((r) => r.waiting);
  const chosen = waiting.filter((r) => on.has(String(r.id)));
  const show = (id: string | null) => { setOpen(id); setNote(""); setProblem(null); };
  const say = (row: T, ok: boolean) => {
    if (!ok && no.needsNote && note.trim().length < 2) { setProblem(`Write the reason, then press ${no.word}.`); return; }
    run(() => decide(row, ok, note.trim()), () => { show(null); setOn((s) => { const n = new Set(s); n.delete(String(row.id)); return n; }); }, `${ok ? yes.done : no.done}: ${row.name}.`);
  };
  const all = () => run(async () => {
    const r = await many!(chosen.map((x) => x.id));
    setFailed(Object.fromEntries(r.failed.map((f) => [f.id, f.error])));
    setOn(new Set(r.failed.map((f) => String(f.id))));
    if (r.failed.length) return { ok: false, error: `${yes.done} ${r.done}. ${r.failed.length} could not be done: open them for the reason.` };
    return { ok: true, message: `${yes.done} ${r.done}.` };
  });
  const bar = chosen.length > 0 && (
    <div role="group" aria-label="For the chosen ones" className="mb-4 flex min-h-[44px] flex-wrap items-center gap-3">
      <span className="font-semibold tabular-nums">{chosen.length} chosen</span>
      <Btn kind="primary" size={28} disabled={pending} onClick={all}>{pending ? "Saving" : `${yes.word} ${chosen.length}`}</Btn>
      <Btn kind="quiet" size={28} disabled={pending} onClick={() => setOn(new Set())}>Clear</Btn>
    </div>
  );
  return (
    <>
      {problem && !now && <div className="mb-4"><Note ok={false}>{problem}</Note></div>}
      <Records<T> title={title} named={named} rows={rows} rowKey={(r) => String(r.id)} name={(r) => r.name} cols={cols} filters={filters} page={page} none={none} phone={phone}
        open={open} onOpen={(k) => show(k)} tick={many && waiting.length > 1 ? { can: (r) => r.waiting, on, set: setOn } : undefined} bar={bar || undefined} />
      <SidePanel open={!!now} onClose={() => show(null)} title={now?.name ?? ""}
        foot={now?.waiting && <><Btn kind="primary" disabled={pending} onClick={() => say(now, true)}>{pending ? "Saving" : yes.word}</Btn><Btn disabled={pending} onClick={() => say(now, false)}>{no.word}</Btn></>}>
        {now && (
          <div className="space-y-6">
            {failed[now.id] && <Note ok={false}>{failed[now.id]}</Note>}
            <Facts facts={now.facts} />
            {now.body}
            {extra?.(now)}
            {now.waiting && <Fld label={no.needsNote && noteLabel === "Note" ? `Note, needed to ${no.word.toLowerCase()}` : noteLabel} htmlFor="decision-note" error={problem}><Textarea id="decision-note" rows={3} maxLength={noteMax} value={note} onChange={(e) => setNote(e.target.value)} /></Fld>}
          </div>
        )}
      </SidePanel>
      <Notice said={said} onClose={hush} />
    </>
  );
}
