"use client";
import { StudentFace } from "@/ui/student-name";
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Face, Btn, Empty, PageHead } from "@/ui/parts";
import { FactsRow, Icon, MarkCell, StateButton } from "@/ui/kit";
import { FullWidth } from "@/ui/full-width";
import { MarkStateWord } from "@/components/marks/marks-list";
import type { State } from "@/components/marks/state";
import tb from "@/components/teacher/teacher.module.css";
import { saveMarks } from "@/app/dashboard/marks/actions";
import { UnsavedGuard } from "@/components/marks/unsaved-guard";

type Row = { id: number; name: string; roll: number | null; photo?: string | null; gender?: string | null };
type Col = { id: number; name: string; max: number; date: string; state: State };
type Entry = { marks: number | null; absent: boolean; exempt?: boolean };
const ABSENT = /^(a|ab|abs|absent)$/i;
const EXEMPT = /^(ex|exempt)$/i;
const shown = (e: Entry | undefined) => (!e ? "" : e.absent ? "AB" : e.exempt ? "EX" : e.marks != null ? String(e.marks) : "");

// Every exam of one subject as a column, the class down the side: type across and down like a spreadsheet.
// Saves only the boxes that changed, through the same save as the one-exam view.
export function MarksGrid({ cols, roster, initial, about, back, sheet, filters }: {
  cols: Col[]; roster: Row[]; initial: Record<number, Record<number, Entry>>;
  /** what the whole sheet shares: subject, class */
  about: [label: string, value: React.ReactNode][];
  back: string;
  /** the Excel sheet button */
  sheet?: React.ReactNode;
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
  const released = cols.filter((c) => c.state === "released").length;

  const set = (cid: number, rid: number, v: string) => { setMsg(null); setTyped((t) => ({ ...t, [cid]: { ...t[cid], [rid]: v } })); };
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

  const undo = () => { setTyped(base); setMsg(null); };
  return (
    <div>
      <FullWidth />
      <UnsavedGuard dirty={changed.length > 0 && !pending} what="marks" />
      <PageHead title="All exams" back={{ href: back, label: "Marks" }}>{sheet}</PageHead>
      {filters}
      <FactsRow facts={[...about, ["Students", roster.length], ["Marks entered", `${filled}/${total}`], ["Released", `${released}/${cols.length}`]]} />

      {roster.length === 0 ? <Empty art="no-students" icon="students" title="No students yet" /> : (
        <div className="overflow-x-auto">
          <table className={`w-full text-left ${tb.table}`}>
            <thead>
              <tr>
                <th className="sticky left-0 z-[2]">Student</th>
                {cols.map((c) => (
                  <th key={c.id} className="min-w-[96px] py-2.5! text-center">
                    <span className="block whitespace-nowrap">{c.name} /{c.max}</span>
                    <span className="mt-0.5 flex justify-center font-normal"><MarkStateWord state={c.state} /></span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {roster.map((r, ri) => (
                <tr key={r.id}>
                  <th scope="row" className="sticky left-0 z-[1] max-w-[240px] font-normal max-lg:bg-white">
                    <span className="flex items-center gap-3"><span className="min-w-[20px] whitespace-nowrap tabular-nums">{r.roll ?? ""}</span>{r.photo !== undefined ? <Face name={r.name} photo={r.photo} gender={r.gender} size={24} /> : <StudentFace id={r.id} name={r.name} size={24} />}<span className="min-w-0 truncate" title={r.name}>{r.name}</span></span>
                  </th>
                  {cols.map((c, ci) => {
                    const v = typed[c.id][r.id] ?? "";
                    return (
                      <td key={c.id} className="kc-mkc">
                        <MarkCell ref={(el) => { cells.current[`${ri}:${ci}`] = el; }} value={v} label={`${r.name}, ${c.name}`}
                          problem={wrong(c, v) ? `0 to ${c.max}, AB or EX` : null} changed={v !== (base[c.id][r.id] ?? "")} hint="AB absent, EX exempt" enterKeyHint="next"
                          onFocus={(e) => e.currentTarget.select()} onBlur={() => norm(c.id, r.id)}
                          onChange={(e) => set(c.id, r.id, e.target.value)} onKeyDown={(e) => onKey(ri, ci, e)} onPaste={(e) => onPaste(ri, ci, e)} />
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {(changed.length > 0 || msg || pending) && (
        <div className={`kc-save ${tb.save}`} role="region" aria-label="Save marks">
          <p aria-live="polite" className={bad.length || (msg && !msg.ok) ? "kc-warn" : undefined}>
            {msg && !msg.ok ? <><Icon name="warning-circle" size={18} />{msg.text}</>
              : bad.length ? <><Icon name="warning-circle" size={18} />{bad.length} {bad.length === 1 ? "mark is" : "marks are"} not possible</>
              : changed.length ? <><b className="font-semibold">{changed.length}</b> {changed.length === 1 ? "change" : "changes"} not saved</> : msg?.text}
          </p>
          {changed.length > 0 && <Btn kind="quiet" onClick={undo} disabled={pending}>Undo changes</Btn>}
          <StateButton state={pending ? "working" : msg?.ok && !changed.length ? "done" : "ready"} ready="Save marks" working="Saving" done="Saved" onClick={save} />
        </div>
      )}
    </div>
  );
}
