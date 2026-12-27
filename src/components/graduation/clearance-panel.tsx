"use client";
// Clearance (no dues) of a batch: every department's answer for every student in one table. A row opens at the side with the notes;
// a department marks the students it ticks. Each department marks in the product it works in, and only its own column here.
import { StudentName } from "@/ui/student-name";
import { useState } from "react";
import { onControl } from "@/components/teacher/go-row";
import tb from "@/components/teacher/teacher.module.css";
import { saveCsv } from "@/components/accreditation/csv";
import { inr, day } from "@/components/graduation/bits";
import type { Batch } from "@/components/graduation/staff-graduation";
import { Loading, SaveBtn, matches, useDesk, type Act, type Head } from "@/components/graduation/frame";
import { loadClearance, openClearance, refreshClearance, markClearance, closeClearance, saveDept, ensureDepts, type BoardRow, type Dept } from "@/app/dashboard/graduation/actions";
import { Btn, Chip, Empty, Filter, FilterBar, Fld, Input, Note, Select, fmtNum } from "@/ui/parts";
import { Bar, Checkbox, ConfirmDialog, FactsRow, FactsTable, Insight, InsightRow, OpenButton, SidePanel, Sign } from "@/ui/kit";

const SOURCE: Record<string, string> = { none: "Marked by hand", library: "Library books and fines", hostel: "Room not vacated", mess: "Unpaid mess bills",
  transport: "Bus route and bus pass", fees: "Unpaid fee invoices", exams: "Exam cell matters", placement: "Placement cell" };
// each department marks in the product it works in (0945); CampusTwin shows their state and marks only its own
const HOME: Record<string, string> = { ops: "Eternity Operations", finance: "Eternity Finance", placement: "Eternity Placement" };
const TYPES: [string, string][] = [["librarian", "Librarian"], ["student_affairs", "Student affairs"], ["finance_head", "Finance head"], ["dept_head", "Head of department"], ["exams_head", "Examinations head"], ["exams_deputy", "Deputy, examinations"],
  ["exams_staff", "Exam cell staff"], ["dean", "Dean"], ["advisor", "Class advisor"], ["office_staff", "Office staff"], ["service", "Service staff"]];
type Item = BoardRow["items"][number];
type Panel = "start" | "mark" | "depts" | number | null;
const when = (t: string) => new Date(t).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });
const State = ({ i, short }: { i: Item | undefined; short?: boolean }) => (!i ? <>{short ? "" : "Not in this clearance"}</> : i.status === "clear" ? short ? <Sign kind="ok" label="Clear" /> : <Chip tone="ok">Clear</Chip> : i.status === "due" ? <Chip tone="bad">{`Due${i.amount ? ` ${inr(i.amount)}` : ""}`}</Chip> : <Chip>Waiting</Chip>);

export function ClearancePanel({ batch, admin, head, picker }: { batch: Batch; admin: boolean; head: Head; picker: React.ReactNode }) {
  const { data, error, msg, setMsg, pending, act, note } = useDesk(() => loadClearance(batch.id), batch.id);
  const [panel, setPanel] = useState<Panel>(null);
  const [ask, setAsk] = useState(false);
  const [dept, setDept] = useState<number | null>(null);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [state, setState] = useState(""), [at, setAt] = useState(""), [q, setQ] = useState("");
  const run = data?.run ?? null, rows = data?.rows ?? [], depts = data?.depts ?? [];
  const active = depts.filter((d) => d.active), markable = active.filter((d) => d.can_mark);
  const deptId = dept ?? markable[0]?.id ?? null;
  const open = run?.status === "open", ticks = open && markable.length > 0;
  const item = (r: BoardRow, d: number | null) => r.items.find((i) => i.dept_id === d);
  const shown = rows.filter((r) => (!state || (state === "clear") === r.all_clear) && (!at || ["due", "pending"].includes(item(r, Number(at))?.status ?? "")) && matches(q, r.full_name, r.admission_no));
  const clear = rows.filter((r) => r.all_clear).length, due = rows.reduce((a, r) => a + Number(r.dues || 0), 0);
  const cur = typeof panel === "number" ? rows.find((r) => r.student_id === panel) : undefined;
  const show = (p: Panel) => { setMsg(null); setPanel(p); };
  const ids = (list: BoardRow[]) => list.map((r) => item(r, deptId)?.id).filter((x): x is number => !!x);
  const csv = () => saveCsv(`clearance-${batch.name}.csv`, ["Name", "Admission no", ...active.map((d) => d.name), "All clear", "Amount due"],
    shown.map((r) => [r.full_name, r.admission_no, ...active.map((d) => { const i = item(r, d.id); return i ? `${i.status}${i.amount ? ` ${i.amount}` : ""}${i.note ? ` (${i.note})` : ""}` : ""; }), r.all_clear ? "Yes" : "No", r.dues]));
  const mark = (list: BoardRow[], done: () => void) => <MarkForm depts={markable} dept={deptId} setDept={setDept} ids={ids(list)} pending={pending} act={act} note={note} onDone={done} />;
  return (
    <>
      {head(<>
        {admin && data && <Btn onClick={() => show("depts")}>Departments</Btn>}
        {run && rows.length > 0 && <Btn icon="download-simple" onClick={csv}>Download CSV</Btn>}
        {run && open && <Btn disabled={pending} onClick={() => act(() => refreshClearance(run.id))}>Check dues again</Btn>}
        {run && admin && (open ? <Btn disabled={pending} onClick={() => { setMsg(null); setAsk(true); }}>Close clearance</Btn> : <Btn disabled={pending} onClick={() => act(() => closeClearance(run.id, true))}>Reopen</Btn>)}
        {!run && data && admin && <Btn kind="primary" onClick={() => show("start")}>Start clearance</Btn>}
      </>)}
      {error ? <>{picker}<Note ok={false}>{error}</Note></> : !data ? <>{picker}<Loading /></> : !run ? <>{picker}<Empty icon="students" title="Clearance not started" line={admin ? undefined : "The Registrar starts it."} /></> : <>
        <InsightRow className="[&>section]:min-h-0!">
          <Insight title="All clear" figure={fmtNum(clear)} word={`/${fmtNum(rows.length)} students`}><Bar pct={rows.length ? (clear / rows.length) * 100 : 0} label={`${clear} of ${rows.length} students are clear`} /></Insight>
          <Insight title="Not clear yet" figure={fmtNum(rows.length - clear)} />
          <Insight title="Amount due" figure={inr(due) || "₹0"} />
        </InsightRow>
        <FactsRow facts={[["Clearance", open ? "Open" : "Closed"], ["Departments clear by", run.closes_on && day(run.closes_on)], ["Dues last checked", run.refreshed_at && when(run.refreshed_at)]]} />
        <FilterBar clear={state || at || q ? () => { setState(""); setAt(""); setQ(""); } : undefined}>
          {picker}
          <Filter label="Status" value={state} changed={!!state} onChange={setState} options={[{ value: "", label: "Everyone" }, { value: "not", label: "Not clear yet" }, { value: "clear", label: "All clear" }]} />
          <Filter label="Not clear at" value={at} changed={!!at} onChange={setAt} options={[{ value: "", label: "Any department" }, ...active.map((d) => ({ value: String(d.id), label: d.name }))]} />
          <Input type="search" aria-label="Find a student" placeholder="Name or number" className="w-56!" value={q} onChange={(e) => setQ(e.target.value)} />
        </FilterBar>
        {msg && !panel && !ask && <div className="mb-4">{note}</div>}
        {!shown.length ? <Empty art="no-results" icon="students" title={rows.length ? "Nobody matches" : "No students in this batch"} /> : (
          <table className={`kc-stick w-full text-left ${tb.table}`}>
            <thead><tr>
              {ticks && <th className="w-10"><input type="checkbox" aria-label="Tick everyone shown" checked={shown.every((r) => picked.has(r.student_id))} onChange={(e) => setPicked(e.target.checked ? new Set(shown.map((r) => r.student_id)) : new Set())} /></th>}
              <th>Student</th><th className="max-xl:hidden">Admission no</th>{active.map((d) => <th key={d.id} className="text-center max-lg:hidden">{d.name}</th>)}<th className="lg:hidden">Status</th><th className="kc-go"><span className="sr-only">Open</span></th>
            </tr></thead>
            <tbody>{shown.map((r) => (
              <tr key={r.student_id} data-row="" onClick={(e) => { if (!onControl(e) && !window.getSelection()?.toString()) show(r.student_id); }}>
                {ticks && <td><input type="checkbox" aria-label={`Tick ${r.full_name}`} checked={picked.has(r.student_id)} onChange={(e) => { const n = new Set(picked); if (e.target.checked) n.add(r.student_id); else n.delete(r.student_id); setPicked(n); }} /></td>}
                <th scope="row"><StudentName id={r.student_id} name={r.full_name} /></th><td className="whitespace-nowrap max-xl:hidden">{r.admission_no}</td>
                {active.map((d) => <td key={d.id} className="text-center max-lg:hidden"><State i={item(r, d.id)} short /></td>)}
                <td className="lg:hidden">{r.all_clear ? <Chip tone="ok">All clear</Chip> : <Chip tone={r.dues ? "bad" : "neutral"}>{r.dues ? `Due ${inr(r.dues)}` : "Not clear yet"}</Chip>}</td>
                <td className="kc-go"><OpenButton label={`Clearance of ${r.full_name}`} open={panel === r.student_id} onClick={() => show(r.student_id)} /></td>
              </tr>))}</tbody>
          </table>
        )}
        {ticks && picked.size > 0 && <div className={`kc-save ${tb.save}`} role="region" aria-label="Ticked students">
          <p>{fmtNum(picked.size)} ticked</p><Btn onClick={() => setPicked(new Set())}>Clear</Btn><Btn kind="primary" onClick={() => show("mark")}>Mark clearance</Btn>
        </div>}
        <ConfirmDialog open={ask} onClose={() => setAsk(false)} busy={pending} error={msg && !msg.ok ? msg.text : null} title={`Close the clearance of ${batch.name}?`} confirm="Close clearance" keep="Keep open" onConfirm={() => act(() => closeClearance(run.id, false), () => setAsk(false))}>Departments can no longer mark. You can reopen it.</ConfirmDialog>
      </>}
      <SidePanel open={panel === "start" ? !run && admin : panel === "mark" ? !!ticks : panel === "depts" ? admin : !!cur} onClose={() => setPanel(null)} title={panel === "start" ? "Start clearance" : panel === "mark" ? "Mark clearance" : panel === "depts" ? "Departments" : cur?.full_name ?? "Student"}>
        {panel === "start" && <StartForm pending={pending} act={act} batch={batch} note={note} onDone={() => setPanel(null)} />}
        {panel === "mark" && mark(rows.filter((r) => picked.has(r.student_id)), () => { setPicked(new Set()); setPanel(null); })}
        {panel === "depts" && <Departments depts={depts} pending={pending} act={act} note={note} />}
        {cur && <div className="flex flex-col gap-7">
          <FactsTable facts={[["Admission no", cur.admission_no], ["Status", cur.all_clear ? <Chip key="s" tone="ok">All clear</Chip> : <Chip key="s">Not clear yet</Chip>], ["Amount due", cur.dues ? inr(cur.dues) : null]]} />
          <table className="kc-table w-full"><thead><tr><th>Department</th><th>Answer</th></tr></thead>
            <tbody>{active.map((d) => { const i = item(cur, d.id); return <tr key={d.id}><th scope="row">{d.name}</th><td><State i={i} />{i?.note && <span className="mt-1 block">{i.note}</span>}
              {i?.manual ? <span className="mt-1 block text-[12px]">{`Marked by the department${i.by && HOME[i.by] ? ` in ${HOME[i.by]}` : ""}`}</span> : d.home && HOME[d.home] ? <span className="mt-1 block text-[12px]">{`Marked in ${HOME[d.home]}`}</span> : null}</td></tr>; })}</tbody></table>
          {ticks && <section><h3 className="mb-4 text-[15.5px] font-semibold">Mark</h3>{mark([cur], () => {})}</section>}
        </div>}
      </SidePanel>
    </>
  );
}

function StartForm({ batch, pending, act, note, onDone }: { batch: Batch; pending: boolean; act: Act; note: React.ReactNode; onDone: () => void }) {
  const [closes, setCloses] = useState(""), [text, setText] = useState("");
  return (
    <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); act(() => openClearance(batch.id, closes, text), onDone); }}>
      <Fld label="Departments clear by" htmlFor="cl-by"><Input id="cl-by" type="date" value={closes} onChange={(e) => setCloses(e.target.value)} /></Fld>
      <Fld label="Note for departments" htmlFor="cl-n"><Input id="cl-n" value={text} onChange={(e) => setText(e.target.value)} /></Fld>
      <Btn type="submit" kind="primary" className="self-start" disabled={pending}>{pending ? "Starting…" : "Start clearance"}</Btn>
      {note}
      <p>Every student gets a line for every department. Dues already on record are filled in.</p>
    </form>
  );
}

function MarkForm({ depts, dept, setDept, ids, pending, act, note, onDone }: { depts: Dept[]; dept: number | null; setDept: (d: number) => void; ids: number[]; pending: boolean; act: Act; note: React.ReactNode; onDone: () => void }) {
  const [amount, setAmount] = useState(""), [text, setText] = useState("");
  const off = pending || !ids.length;
  const n = ids.length === 1 ? "" : ` ${fmtNum(ids.length)}`;
  const done = () => { setAmount(""); setText(""); onDone(); };
  return (
    <div className="flex flex-col gap-5">
      {depts.length > 1 ? <Fld label="Department" htmlFor="mk-d"><Select id="mk-d" value={dept ?? ""} onChange={(e) => setDept(Number(e.target.value))}>{depts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select></Fld> : <p className="font-semibold">{depts[0]?.name}</p>}
      <Fld label="Amount due, ₹" htmlFor="mk-a"><Input id="mk-a" inputMode="decimal" className="w-36!" value={amount} onChange={(e) => setAmount(e.target.value)} /></Fld>
      <Fld label="Note" htmlFor="mk-n"><Input id="mk-n" placeholder="Lab coat not returned" value={text} onChange={(e) => setText(e.target.value)} /></Fld>
      <div className="flex flex-wrap gap-2">
        <Btn kind="primary" disabled={off} onClick={() => act(() => markClearance(ids, "clear", "", text), done)}>{`Mark${n} clear`}</Btn>
        <Btn disabled={off} onClick={() => act(() => markClearance(ids, "due", amount, text), done)}>Mark due</Btn>
        <Btn disabled={off} onClick={() => act(() => markClearance(ids, "automatic", "", ""), done)}>Back to automatic</Btn>
      </div>
      {!ids.length && <p>Not part of this department&apos;s clearance.</p>}
      {note}
      <p>Your mark stands until you set it back to automatic.</p>
    </div>
  );
}

// Which departments clear, and which positions mark for them.
function Departments({ depts, pending, act, note }: { depts: Dept[]; pending: boolean; act: Act; note: React.ReactNode }) {
  const [edit, setEdit] = useState<number | null>(null);
  const [name, setName] = useState("");
  const cur = depts.find((d) => d.id === edit);
  if (cur) return <DeptForm key={cur.id} d={cur} pending={pending} act={act} note={note} onBack={() => setEdit(null)} />;
  return (
    <div className="flex flex-col gap-7">
      {!depts.length ? <Btn kind="primary" className="self-start" disabled={pending} onClick={() => act(ensureDepts)}>Add the usual departments</Btn> : (
        <table className="kc-table w-full"><thead><tr><th>Department</th><th>Checks</th><th className="kc-go"><span className="sr-only">Change</span></th></tr></thead>
          <tbody>{depts.map((d) => <tr key={d.id}><th scope="row">{d.name}{!d.active && <span className="block text-[12px] font-normal">Not in use</span>}</th><td>{SOURCE[d.source] ?? d.source}</td><td className="kc-go"><OpenButton label={`Change ${d.name}`} onClick={() => setEdit(d.id)} /></td></tr>)}</tbody></table>
      )}
      <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); act(() => saveDept({ id: null, name, code: name, source: "none", accessTypes: [], active: true }), () => setName("")); }}>
        <Fld label="New department" htmlFor="dp-n"><Input id="dp-n" required value={name} onChange={(e) => setName(e.target.value)} /></Fld>
        <Btn type="submit" className="self-start" disabled={pending || !name.trim()}>Add department</Btn>
      </form>
      {note}
      <p>Changes count from the next check of dues.</p>
    </div>
  );
}

function DeptForm({ d, pending, act, note, onBack }: { d: Dept; pending: boolean; act: Act; note: React.ReactNode; onBack: () => void }) {
  const [name, setName] = useState(d.name), [types, setTypes] = useState<string[]>(d.access_types), [active, setActive] = useState(d.active);
  return (
    <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); act(() => saveDept({ id: d.id, name, code: d.code, source: d.source, accessTypes: types, active }), onBack); }}>
      <Fld label="Name" htmlFor="df-n"><Input id="df-n" required value={name} onChange={(e) => setName(e.target.value)} /></Fld>
      {d.home && HOME[d.home] ? <p>Marked in {HOME[d.home]}</p> : (
        <fieldset><legend className="ct-label mb-3">Who marks here</legend><div className="flex flex-col gap-2.5">{TYPES.map(([t, l]) => <Checkbox key={t} label={l} checked={types.includes(t)} onChange={(e) => setTypes(e.target.checked ? [...types, t] : types.filter((x) => x !== t))} />)}</div>
          <p className="mt-3">The Registrar, the Controller of Examinations and the head can always mark.</p></fieldset>
      )}
      <Checkbox label="In use" checked={active} onChange={(e) => setActive(e.target.checked)} />
      <div className="flex gap-2"><SaveBtn pending={pending}>Save</SaveBtn><Btn onClick={onBack}>Back</Btn></div>
      {note}
    </form>
  );
}
