"use client";
// Coded answer scripts. ScriptsDesk (the confidential section): each paper goes from coding to evaluators to decoding, and the row
// opens on its next step. MyScripts (an evaluator): the scripts by code, with one box for each mark; names are never shown.
import { useState } from "react";
import { generateScripts, allotEvaluators, decodeScripts, saveScriptMarks } from "@/app/dashboard/exam-cell/actions";
import { UnsavedGuard } from "@/components/marks/unsaved-guard";
import { onControl } from "@/components/teacher/go-row";
import tb from "@/components/teacher/teacher.module.css";
import { Btn, Chip, Empty, Filter, FilterBar, Fld, IconBtn, Select } from "@/ui/parts";
import { Bar, FactsRow, FactsTable, Icon, Insight, InsightRow, MarkCell, OpenButton, SidePanel, StateButton } from "@/ui/kit";
import { TableHead, useAct } from "./desk-parts";
import { count, day, num } from "./fmt";
import { StaffFace } from "@/ui/student-name";

export type PaperProgress = { paper_id: number; subject: string; exam_date: string; class_name: string; scripts: number; allotted: number; marked: number; decoded: number };
export type MyScript = { id: number; code: string; subject: string; exam_date: string; max_marks: number; marks: number | null; is_absent: boolean; status: string };

// ---------------------------------------------------------------- the confidential section
// marked and decoded are counted apart: a decoded script is no longer in "marked"
type Step = "code" | "allot" | "mark" | "decode" | "done";
const stepOf = (r: PaperProgress): Step => !r.scripts ? "code" : r.allotted < r.scripts ? "allot" : r.marked ? "decode" : r.decoded < r.scripts ? "mark" : "done";
const STEP: Record<Step, string> = { code: "Code scripts", allot: "Allot evaluators", mark: "With evaluators", decode: "Decode", done: "Decoded" };
const RANK: Record<Step, number> = { decode: 0, allot: 1, code: 2, mark: 3, done: 4 };

export function ScriptsDesk({ rows, staff, filter, titled }: { rows: PaperProgress[]; staff: { id: number; name: string }[]; filter: React.ReactNode; titled?: boolean }) {
  const [step, setStep] = useState("");
  const [openId, setOpenId] = useState<number | null>(null);
  const total = (k: "scripts" | "allotted" | "marked" | "decoded") => rows.reduce((n, r) => n + r[k], 0);
  const scripts = total("scripts"), free = scripts - total("allotted"), out = total("allotted") - total("marked") - total("decoded");
  const share = (n: number) => (scripts ? (n / scripts) * 100 : 0);
  const list = rows.filter((r) => !step || stepOf(r) === step).sort((a, b) => RANK[stepOf(a)] - RANK[stepOf(b)] || a.exam_date.localeCompare(b.exam_date));
  const cur = rows.find((r) => r.paper_id === openId);
  return (
    <section aria-label="Papers of the exam">
      {titled && <TableHead title="Papers of the exam" />}
      {scripts > 0 && (
        <InsightRow className="[&>section]:min-h-0!">
          <Insight title="To allot" figure={num(free)} word={`/${count(scripts, "script")}`}><Bar pct={share(free)} label={`${free} of ${scripts} scripts to allot`} /></Insight>
          <Insight title="With evaluators" figure={num(out)} word={`/${count(scripts, "script")}`}><Bar pct={share(out)} label={`${out} of ${scripts} scripts with evaluators`} /></Insight>
          <Insight title="To decode" figure={num(total("marked"))} word={`/${count(scripts, "script")}`}><Bar pct={share(total("marked"))} label={`${total("marked")} of ${scripts} scripts to decode`} /></Insight>
          <Insight title="Decoded" figure={num(total("decoded"))} word={`/${count(scripts, "script")}`}><Bar pct={share(total("decoded"))} label={`${total("decoded")} of ${scripts} scripts decoded`} /></Insight>
        </InsightRow>
      )}
      <FilterBar clear={step ? () => setStep("") : undefined}>
        {filter}
        {rows.length > 0 && <Filter label="Next step" value={step} changed={!!step} onChange={setStep} options={[{ value: "", label: "All" }, ...(Object.keys(STEP) as Step[]).map((k) => ({ value: k, label: STEP[k] }))]} />}
      </FilterBar>
      {!list.length ? <Empty art="no-results" icon="exams" title={rows.length ? "No papers match" : "No papers in this exam yet"} /> : (
        <table className={`kc-stick w-full text-left ${tb.table}`}>
          <thead><tr><th>Paper</th><th className="max-lg:hidden">Class</th><th className="max-lg:hidden">Exam date</th><th className="text-center max-lg:hidden">Coded</th><th className="text-center max-lg:hidden">Allotted</th><th className="text-center max-lg:hidden">To decode</th><th className="text-center max-lg:hidden">Decoded</th><th>Next step</th><th className="kc-go"><span className="sr-only">Open</span></th></tr></thead>
          <tbody>{list.map((r) => {
            const s = stepOf(r);
            return (
              <tr key={r.paper_id} data-row="" onClick={(e) => { if (!onControl(e) && !window.getSelection()?.toString()) setOpenId(r.paper_id); }}>
                <th scope="row">{r.subject}<span className="block text-[12px] font-normal lg:hidden">{r.class_name}, {day(r.exam_date)}</span></th>
                <td className="whitespace-nowrap max-lg:hidden">{r.class_name}</td><td className="whitespace-nowrap tabular-nums max-lg:hidden">{day(r.exam_date)}</td>
                {[r.scripts, r.allotted, r.marked, r.decoded].map((n, i) => <td key={i} className="text-center tabular-nums max-lg:hidden">{num(n)}</td>)}
                <td className="lg:whitespace-nowrap">{s === "done" ? <Chip tone="ok">Decoded</Chip> : <span className={s === "mark" ? "" : "font-semibold"}>{STEP[s]}</span>}</td>
                <td className="kc-go"><OpenButton label={`${r.subject}, ${r.class_name}`} open={openId === r.paper_id} onClick={() => setOpenId(r.paper_id)} /></td>
              </tr>);
          })}</tbody>
        </table>
      )}
      <SidePanel open={!!cur} onClose={() => setOpenId(null)} title={cur?.subject ?? "Paper"}>{cur && <PaperSteps key={cur.paper_id} r={cur} staff={staff} />}</SidePanel>
    </section>
  );
}

function PaperSteps({ r, staff }: { r: PaperProgress; staff: { id: number; name: string }[] }) {
  const [ev, setEv] = useState<number[]>([]);
  const { note, pending, run } = useAct();
  const step = stepOf(r);
  const kind = (s: Step) => (step === s ? "primary" : "secondary");
  return (
    <div className="flex flex-col gap-7">
      <FactsTable facts={[["Class", r.class_name], ["Exam date", day(r.exam_date)], ["Coded", num(r.scripts)], ["Allotted", num(r.allotted)], ["To decode", num(r.marked)], ["Decoded", num(r.decoded)]]} />
      {note}
      <section>
        <h3 className="mb-3 text-[15.5px] font-semibold">1. Code</h3>
        <Btn kind={kind("code")} disabled={pending} onClick={() => run(() => generateScripts(r.paper_id))}>Code scripts</Btn>
      </section>
      <section>
        <h3 className="mb-3 text-[15.5px] font-semibold">2. Allot to evaluators</h3>
        <Fld label="Evaluators" htmlFor="sc-ev"><Select id="sc-ev" value="" onChange={(e) => { const v = Number(e.target.value); if (v && !ev.includes(v)) setEv([...ev, v]); }}>
          <option value="">Add a teacher</option>{staff.filter((s) => !ev.includes(s.id)).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Fld>
        {ev.length > 0 && <ul className="mt-2">{ev.map((id) => { const name = staff.find((s) => s.id === id)?.name ?? ""; return (
          <li key={id} className="flex min-h-10 items-center gap-2"><StaffFace id={id} name={name} />{name}<IconBtn icon="x" className="ml-auto" label={`Remove ${name}`} onClick={() => setEv(ev.filter((x) => x !== id))} /></li>); })}</ul>}
        <Btn kind={kind("allot")} className="mt-3" disabled={pending || !ev.length} onClick={() => run(() => allotEvaluators(r.paper_id, ev), () => setEv([]))}>Allot</Btn>
      </section>
      <section>
        <h3 className="mb-3 text-[15.5px] font-semibold">3. Decode into the marks</h3>
        <Btn kind={kind("decode")} disabled={pending || !r.marked} onClick={() => run(() => decodeScripts(r.paper_id))}>Decode {r.marked ? count(r.marked, "script") : ""}</Btn>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------- an evaluator's scripts
export function MyScripts({ rows, titled }: { rows: MyScript[]; titled?: boolean }) {
  const [vals, setVals] = useState<Record<number, { marks: string; absent: boolean }>>(Object.fromEntries(rows.map((r) => [r.id, { marks: r.marks == null ? "" : String(Number(r.marks)), absent: r.is_absent }])));
  const [paper, setPaper] = useState("");
  const { msg, setMsg, pending, run } = useAct();
  const at = (r: MyScript) => vals[r.id] ?? { marks: r.marks == null ? "" : String(Number(r.marks)), absent: r.is_absent };
  const set = (r: MyScript, v: Partial<{ marks: string; absent: boolean }>) => { setMsg(null); setVals({ ...vals, [r.id]: { ...at(r), ...v } }); };
  // a value that isn't a number from 0 to the paper's maximum is flagged and stops the save
  const wrong = (r: MyScript) => { const v = at(r); if (v.absent || !v.marks.trim()) return false; const n = Number(v.marks); return !Number.isFinite(n) || n < 0 || n > Number(r.max_marks); };
  const bad = rows.filter(wrong);
  // typed but not saved: differs from what the page loaded
  const touched = (r: MyScript) => { const v = at(r); return v.absent !== r.is_absent || (!v.absent && v.marks !== (r.marks == null ? "" : String(Number(r.marks)))); };
  const changed = rows.filter(touched).length;
  const done = rows.filter((r) => at(r).absent || at(r).marks.trim()).length;
  const keyOf = (r: MyScript) => `${r.subject}|${r.exam_date}`;
  const papers = [...new Set(rows.map(keyOf))];
  const shown = rows.filter((r) => !paper || keyOf(r) === paper);
  // Enter or down goes to the next script, up to the one before
  const move = (ev: React.KeyboardEvent<HTMLInputElement>) => {
    if (!["Enter", "ArrowDown", "ArrowUp"].includes(ev.key)) return;
    ev.preventDefault();
    const all = [...document.querySelectorAll<HTMLInputElement>("input[data-script-mark]:not(:disabled)")];
    const next = all[all.indexOf(ev.currentTarget) + (ev.key === "ArrowUp" ? -1 : 1)];
    if (next) { next.focus(); next.select(); }
  };
  return (
    <section aria-label="Scripts for you to mark">
      {titled && <TableHead title="Scripts for you to mark" />}
      <UnsavedGuard dirty={changed > 0 && !pending} what="script marks" />
      <FactsRow facts={[["Scripts", num(rows.length)], ["Marked", num(done)], ["Left", num(rows.length - done)], ["Papers", papers.length > 1 ? papers.length : null], ["Paper", papers.length === 1 ? rows[0].subject : null], ["Exam date", papers.length === 1 ? day(rows[0].exam_date) : null]]} />
      {papers.length > 1 && <FilterBar clear={paper ? () => setPaper("") : undefined}><Filter label="Paper" value={paper} changed={!!paper} onChange={setPaper} options={[{ value: "", label: "All" }, ...papers.map((p) => ({ value: p, label: `${p.split("|")[0]}, ${day(p.split("|")[1])}` }))]} /></FilterBar>}
      <table className={`kc-stick w-full text-left ${tb.table}`}>
        <thead><tr><th>Code</th>{papers.length > 1 && <><th className="max-lg:hidden">Paper</th><th className="max-lg:hidden">Exam date</th></>}<th className="text-center lg:w-[180px]">Marks</th><th className="text-center lg:w-[120px]">Out of</th><th className="text-center lg:w-[120px]">Absent</th></tr></thead>
        <tbody>{shown.map((r) => { const v = at(r); return (
          <tr key={r.id}>
            <th scope="row" className="tabular-nums">{r.code}{papers.length > 1 && <span className="block text-[12px] font-normal lg:hidden">{r.subject}</span>}</th>
            {papers.length > 1 && <><td className="max-lg:hidden">{r.subject}</td><td className="whitespace-nowrap tabular-nums max-lg:hidden">{day(r.exam_date)}</td></>}
            <td className="kc-mkc"><MarkCell label={`Marks for script ${r.code}`} problem={wrong(r) ? `0 to ${Number(r.max_marks)}` : null} changed={touched(r)} data-script-mark enterKeyHint="next" disabled={v.absent} value={v.absent ? "" : v.marks} onKeyDown={move} onChange={(e) => set(r, { marks: e.target.value })} /></td>
            <td className="text-center tabular-nums">{Number(r.max_marks)}</td>
            <td className="text-center"><input type="checkbox" aria-label={`Script ${r.code}: absent`} checked={v.absent} onChange={(e) => set(r, { absent: e.target.checked })} /></td>
          </tr>); })}</tbody>
      </table>
      <div className={`kc-save ${tb.save}`} role="region" aria-label="Save marks">
        <p aria-live="polite" className={bad.length || (msg && !msg.ok) ? "kc-warn" : undefined}>
          {bad.length > 0 ? <><Icon name="warning-circle" size={18} />Check {bad.map((r) => r.code).slice(0, 3).join(", ")}: marks are 0 to the maximum</>
            : msg ? <>{!msg.ok && <Icon name="warning-circle" size={18} />}{msg.text}</> : changed ? `${count(changed, "change")} not saved` : `${num(done)}/${num(rows.length)} marked`}
        </p>
        <StateButton state={pending ? "working" : msg?.ok ? "done" : "ready"} ready="Save marks" working="Saving" done="Saved" disabled={bad.length > 0 || !changed} onClick={() => run(() => saveScriptMarks(rows.map((r) => ({ id: r.id, ...at(r) }))))} />
      </div>
    </section>
  );
}
