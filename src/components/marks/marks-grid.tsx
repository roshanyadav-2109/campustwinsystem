"use client";
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Btn, BtnRow, Card, Chip, Info, Metric, Note, PageHead, Track } from "@/ui/parts";
import { cn } from "@/lib/utils";
import { saveMarks } from "@/app/dashboard/marks/actions";
import { UnsavedGuard } from "@/components/marks/unsaved-guard";

type Row = { id: number; name: string; roll: number | null };
type Col = { id: number; name: string; max: number; date: string; status: string | null };
type Entry = { marks: number | null; absent: boolean; exempt?: boolean };
const ABSENT = /^(a|ab|abs|absent)$/i;
const EXEMPT = /^(ex|exempt)$/i;
const shown = (e: Entry | undefined) => (!e ? "" : e.absent ? "AB" : e.exempt ? "EX" : e.marks != null ? String(e.marks) : "");

// Every exam of one subject as a column, the class down the side: type across and down like a spreadsheet.
// Saves only the boxes that changed, through the same save as the one-exam view.
export function MarksGrid({ cols, roster, initial, tools, side, filters }: {
  cols: Col[]; roster: Row[]; initial: Record<number, Record<number, Entry>>;
  /** buttons for the title row (New exam) */
  tools?: React.ReactNode;
  /** the narrow card beside the sheet (Excel sheet) */
  side?: React.ReactNode;
  filters?: React.ReactNode;
}) {
  const router = useRouter();
  const start0 = () => Object.fromEntries(cols.map((c) => [c.id, Object.fromEntries(roster.map((r) => [r.id, shown(initial[c.id]?.[r.id])]))]));
  const [typed, setTyped] = useState<Record<number, Record<number, string>>>(start0);
  const [base, setBase] = useState(start0);
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const cells = useRef<Record<string, HTMLInputElement | null>>({});

  const wrong = (c: Col, raw: string) => {
    const v = raw.trim();
    if (!v || ABSENT.test(v) || EXEMPT.test(v)) return false;
    const n = Number(v);
    return !Number.isFinite(n) || n < 0 || n > c.max;
  };
  const changed = cols.flatMap((c) => roster.filter((r) => (typed[c.id][r.id] ?? "") !== (base[c.id][r.id] ?? "")).map((r) => ({ c, r })));
  const bad = changed.filter(({ c, r }) => wrong(c, typed[c.id][r.id]));
  // summary: boxes filled across every exam, exams released
  const total = cols.length * roster.length;
  const filled = cols.reduce((n, c) => n + roster.filter((r) => (typed[c.id][r.id] ?? "").trim() !== "").length, 0);
  const released = cols.filter((c) => c.status === "Released").length;

  const set = (cid: number, rid: number, v: string) => setTyped((t) => ({ ...t, [cid]: { ...t[cid], [rid]: v } }));
  const focus = (ri: number, ci: number) => { const el = cells.current[`${ri}:${ci}`]; if (el) { el.focus(); el.select(); } };
  function onKey(ri: number, ci: number, ev: React.KeyboardEvent<HTMLInputElement>) {
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "s") { ev.preventDefault(); save(); return; }
    if (ev.key === "Enter" || ev.key === "ArrowDown") { ev.preventDefault(); focus(ri + 1, ci); }
    else if (ev.key === "ArrowUp") { ev.preventDefault(); focus(ri - 1, ci); }
    else if (ev.key === "ArrowRight" && ev.currentTarget.selectionStart === ev.currentTarget.value.length) { ev.preventDefault(); focus(ri, ci + 1); }
    else if (ev.key === "ArrowLeft" && ev.currentTarget.selectionStart === 0 && ev.currentTarget.selectionEnd === 0) { ev.preventDefault(); focus(ri, ci - 1); }
  }
  // paste a block from Excel: rows go down, columns go across
  function onPaste(ri: number, ci: number, ev: React.ClipboardEvent<HTMLInputElement>) {
    const lines = ev.clipboardData.getData("text").replace(/\r/g, "").split("\n");
    while (lines.length && lines[lines.length - 1].trim() === "") lines.pop();
    const grid = lines.map((l) => l.split("\t"));
    if (grid.length < 2 && (grid[0]?.length ?? 0) < 2) return;
    ev.preventDefault();
    setTyped((t) => {
      const next = { ...t };
      grid.forEach((line, dr) => line.forEach((v, dc) => {
        const r = roster[ri + dr], c = cols[ci + dc];
        if (!r || !c || v.trim() === "") return;
        next[c.id] = { ...next[c.id], [r.id]: v.trim() };
      }));
      return next;
    });
  }
  const norm = (cid: number, rid: number) => { const v = (typed[cid][rid] ?? "").trim(); if (ABSENT.test(v)) set(cid, rid, "AB"); else if (EXEMPT.test(v)) set(cid, rid, "EX"); };

  function save() {
    setMsg(null);
    if (bad.length) { setMsg({ ok: false, text: `Check ${bad.slice(0, 4).map(({ c, r }) => `${r.name}, ${c.name} (${typed[c.id][r.id]})`).join("; ")}${bad.length > 4 ? " and more" : ""}: up to the exam's maximum, AB or EX.` }); return; }
    if (!changed.length) { setMsg({ ok: true, text: "Nothing changed." }); return; }
    start(async () => {
      const byCol = new Map<number, { c: Col; rows: Row[] }>();
      for (const x of changed) byCol.set(x.c.id, { c: x.c, rows: [...(byCol.get(x.c.id)?.rows ?? []), x.r] });
      const fails: string[] = [];
      let n = 0;
      const nowBase = { ...base };
      for (const { c, rows } of byCol.values()) {
        const entries = rows.map((r) => {
          const v = (typed[c.id][r.id] ?? "").trim();
          return { studentId: r.id, marks: !v || ABSENT.test(v) || EXEMPT.test(v) ? null : Number(v), absent: ABSENT.test(v), exempt: EXEMPT.test(v) };
        });
        const res = await saveMarks({ assessmentId: c.id, entries });
        if (res.ok) { n += rows.length; nowBase[c.id] = { ...nowBase[c.id], ...Object.fromEntries(rows.map((r) => [r.id, typed[c.id][r.id] ?? ""])) }; }
        else fails.push(`${c.name}: ${res.error ?? "not saved"}`);
      }
      setBase(nowBase);
      setMsg({ ok: !fails.length, text: `${n} marks saved.${fails.length ? ` Not saved: ${fails.join(" ")}` : ""}` });
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <UnsavedGuard dirty={changed.length > 0 && !pending} what="marks" />
      <PageHead title="All exams">{tools && <BtnRow>{tools}</BtnRow>}</PageHead>
      {filters}

      <Card>
        <div className="ct-metrics gap-y-4 [&>*]:min-w-[132px] [&>*]:flex-1">
          <Metric label="Exams" value={String(cols.length)} />
          <Metric label="Students" value={String(roster.length)} zero={!roster.length} />
          <Metric label="Entered" value={`${filled}/${total}`} zero={!filled}
            note={<Track done={filled} total={total} className="mt-1 w-full max-w-[160px]" />} />
          <Metric label="Released" value={`${released}/${cols.length}`} zero={!released} />
        </div>
      </Card>

      <div className="grid items-start gap-4 lg:grid-cols-12">
        <div className="min-w-0 lg:col-span-8">
          <Card title="All exams" flush
            right={<Info text="Enter or down: next student. Tab or arrows: across. AB absent, EX exempt. Paste a block from Excel. Ctrl+S saves." />}>
            <div className="overflow-x-auto px-5">
              <table className="ct-table w-auto! min-w-full">
                <thead>
                  <tr>
                    <th className="sticky left-0 z-[1] bg-white">Student</th>
                    {cols.map((c) => (
                      <th key={c.id} className="num px-1! align-bottom">
                        <div className="whitespace-nowrap">{c.name}</div>
                        <div className="mt-1 flex items-center justify-end gap-1.5 whitespace-nowrap text-[var(--ct-muted)]">
                          <span className="tabular-nums">/{c.max}</span>
                          {c.status && <Chip tone={c.status === "Released" ? "ok" : "link"}>{c.status}</Chip>}
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {roster.map((r, ri) => (
                    <tr key={r.id}>
                      <td className="sticky left-0 z-[1] max-w-[200px] truncate bg-white">
                        <span className="ct-code mr-2 inline-block min-w-[20px]">{r.roll ?? ""}</span><span className="text-[14px] font-medium">{r.name}</span>
                      </td>
                      {cols.map((c, ci) => {
                        const v = typed[c.id][r.id] ?? "";
                        const isWrong = wrong(c, v);
                        const isChanged = v !== (base[c.id][r.id] ?? "");
                        return (
                          <td key={c.id} className="num px-1!">
                            <input ref={(el) => { cells.current[`${ri}:${ci}`] = el; }} value={v}
                              aria-label={`${r.name}, ${c.name}`} aria-invalid={isWrong || undefined}
                              type="text" inputMode="decimal" autoComplete="off" enterKeyHint="next"
                              onFocus={(e) => e.currentTarget.select()} onBlur={() => norm(c.id, r.id)}
                              onChange={(e) => set(c.id, r.id, e.target.value)} onKeyDown={(e) => onKey(ri, ci, e)} onPaste={(e) => onPaste(ri, ci, e)}
                              className={cn("ct-input w-16 px-2 text-right tabular-nums",
                                isWrong ? "border-[var(--ct-bad)] text-[var(--ct-bad)]" : isChanged && "border-[var(--ct-link)]")} />
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="sticky bottom-0 z-10 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-b-[8px] bg-white px-5 py-3 shadow-[inset_0_1px_0_var(--ct-line)]">
              {changed.length > 0 ? <Chip tone="link">{changed.length} not saved</Chip> : <span className="text-[14px] tabular-nums">{filled}/{total} entered</span>}
              {msg && <Note ok={msg.ok}>{msg.text}</Note>}
              <BtnRow className="ml-auto">
                <Btn kind="primary" icon="check" onClick={save} disabled={pending}>{pending ? "Saving…" : changed.length ? `Save ${changed.length} ${changed.length === 1 ? "mark" : "marks"}` : "Save marks"}</Btn>
              </BtnRow>
            </div>
          </Card>
        </div>
        {side && <div className="flex min-w-0 lg:col-span-4">{side}</div>}
      </div>
    </div>
  );
}
