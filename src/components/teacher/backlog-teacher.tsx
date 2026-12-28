"use client";
// A teacher's backlog class: mark a lecture at any day and time, enter a test's marks, see the lectures held.
import { StudentName } from "@/ui/student-name";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { batchDetail, markBacklogLecture, saveBacklogMarks, type Batch, type LectureRow, type MarkRow, type RosterRow } from "@/app/dashboard/courses/backlog-actions";
import { UnsavedGuard } from "@/components/marks/unsaved-guard";
import { Empty, Filter, FilterBar, FilterDate, Fld, Input, Select } from "@/ui/parts";
import { Checkbox, FactsRow, Icon, StateButton } from "@/ui/kit";
import { MarkSeg } from "./mark-seg";
import tb from "./teacher.module.css";

const today = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
type Issue = { student_id: number; student_name: string; course_code: string; issue: string };
type Detail = { roster: RosterRow[]; lectures: LectureRow[]; marks: MarkRow[] };

export function BacklogTeacher({ batches, types, issues }: { batches: Batch[]; types: { id: number; name: string }[]; issues: Issue[] }) {
  const [id, setId] = useState(batches[0]?.id ?? 0);
  const [view, setView] = useState("attendance");
  const b = batches.find((x) => x.id === id);
  return (
    <>
      {!b ? <Empty icon="classes" title="No backlog classes this semester" /> : <>
        <FactsRow facts={[["Course", `${b.course_code} ${b.course_name}`], ["Students", b.members], ["Lectures marked", b.lectures], ["Teachers", b.teachers]]} />
        <BatchWork key={b.id} b={b} types={types} view={view} filters={<>
          <Filter label="Class" value={String(id)} onChange={(v) => setId(Number(v))} options={batches.map((x) => ({ value: String(x.id), label: `${x.course_code} ${x.name}` }))} />
          <Filter label="Show" value={view} onChange={setView} options={[{ value: "attendance", label: "Take attendance" }, { value: "marks", label: "Enter marks" }, { value: "lectures", label: "Lectures held" }]} />
        </>} />
      </>}
      {issues.length > 0 && (
        <section className="mt-10">
          <h2 className="ct-h2 mb-3">Needs attention</h2>
          <table className={`w-full text-left ${tb.table}`}>
            <thead><tr><th>Student</th><th>Course</th><th>What is wrong</th></tr></thead>
            <tbody>{issues.map((i) => <tr key={`${i.student_id}-${i.course_code}`}><th scope="row" className="font-normal"><StudentName id={i.student_id} name={i.student_name} /></th><td>{i.course_code}</td><td>{i.issue}</td></tr>)}</tbody>
          </table>
        </section>
      )}
    </>
  );
}

function BatchWork({ b, types, view, filters }: { b: Batch; types: { id: number; name: string }[]; view: string; filters: React.ReactNode }) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const [date, setDate] = useState(today());
  const [time, setTime] = useState("17:00");
  const [absent, setAbsent] = useState<Set<number>>(new Set());
  const [reason, setReason] = useState("");
  const [saved, setSaved] = useState(false); // the marks stay in view after a save; another day or time starts afresh
  const [test, setTest] = useState({ name: "", type: types[0]?.id ?? 0, max: "20", date: today() });
  const [marks, setMarks] = useState<Record<number, { marks: string; absent: boolean }>>({});
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  useEffect(() => {
    let live = true;
    void batchDetail(b.id).then((d) => { if (live) setDetail(d); });
    return () => { live = false; };
  }, [b.id, msg]);
  const run = (fn: () => Promise<{ ok: boolean; message?: string; error?: string }>, after: () => void) => start(async () => {
    const r = await fn();
    setMsg(r.ok ? { ok: true, text: r.message ?? "Saved" } : { ok: false, text: r.error ?? "Not saved" });
    if (r.ok) { after(); router.refresh(); }
  });
  const already = detail?.lectures.find((l) => l.on_date === date && l.hour === Number(time.slice(0, 2)));
  const roster = detail?.roster ?? [], typed = Object.values(marks).some((m) => m.absent || m.marks.trim());
  const entered = [...new Set((detail?.marks ?? []).map((m) => `${m.test_name} /${Number(m.max_marks)}`))];
  const say = (idle: React.ReactNode) => <p aria-live="polite" className={msg && !msg.ok ? "kc-warn" : undefined}>{msg ? <>{!msg.ok && <Icon name="warning-circle" size={18} />}{msg.text}</> : idle}</p>;
  const state = pending ? "working" as const : msg?.ok ? "done" as const : "ready" as const;
  const edit = <T,>(set: (v: T) => void) => (v: T) => { if (msg) setMsg(null); set(v); };

  const move = () => { setMsg(null); if (saved) { setAbsent(new Set()); setSaved(false); } };

  return (
    <>
      <UnsavedGuard dirty={(absent.size > 0 && !saved) || !!reason.trim() || typed} what="backlog class" />
      <FilterBar label="Backlog class">
        {filters}
        {view === "attendance" && <>
          <FilterDate label="Date" value={date} max={today()} onChange={(v) => { move(); setDate(v); }} />
          <label className="flex items-center gap-2">Time<Input required type="time" className="w-32!" value={time} onChange={(e) => { move(); setTime(e.target.value); }} /></label>
        </>}
      </FilterBar>
      {!detail ? <p>Loading</p> : view === "lectures" ? (
        detail.lectures.length === 0 ? <Empty icon="attendance" title="No lectures marked yet" /> : (
          <table className={`w-full text-left ${tb.table}`}>
            <thead><tr><th>Date</th><th>Time</th><th>Present</th><th>Absent</th></tr></thead>
            <tbody>{detail.lectures.map((l) => <tr key={`${l.on_date}-${l.hour}`}><th scope="row" className="font-normal">{day(l.on_date)}</th><td className="tabular-nums">{String(l.hour).padStart(2, "0")}:00</td><td className="tabular-nums">{l.present}</td><td className="tabular-nums">{l.absent}</td></tr>)}</tbody>
          </table>
        )
      ) : roster.length === 0 ? <Empty art="no-students" icon="students" title="No students in this class yet" /> : view === "attendance" ? (
        <>
          <table className={`kc-stick w-full text-left ${tb.table}`}>
            <thead><tr><th>Student</th><th className="max-lg:hidden">Admission no</th><th className="max-lg:hidden">Section</th><th className="lg:w-[260px]">Attendance</th><th className="max-lg:hidden">Attended here</th></tr></thead>
            <tbody>{roster.map((r) => (
              <tr key={r.student_id}>
                <th scope="row" className="font-normal"><StudentName id={r.student_id} name={r.student_name} /></th><td className="max-lg:hidden">{r.admission_no}</td><td className="max-lg:hidden">{r.section_label ?? ""}</td>
                <td className="whitespace-nowrap"><MarkSeg name={r.student_name} absent={absent.has(r.student_id)} onSet={(off) => { setMsg(null); setSaved(false); setAbsent((a) => { const n = new Set(a); if (off) n.add(r.student_id); else n.delete(r.student_id); return n; }); }} /></td>
                <td className="tabular-nums max-lg:hidden">{r.held ? `${r.attended}/${r.held}, ${Number(r.percent)}%` : ""}</td>
              </tr>
            ))}</tbody>
          </table>
          <div className={`kc-save ${tb.save}`} role="region" aria-label="Save attendance">
            {say(<><b className="font-semibold">{roster.length - absent.size}</b> present, <b className="font-semibold">{absent.size}</b> absent</>)}
            {already && <Input required value={reason} onChange={(e) => edit(setReason)(e.target.value)} placeholder="Already marked: reason for the change *" aria-label="Reason for the change" className="w-auto! min-w-[260px] flex-1" />}
            <StateButton state={state} ready="Save attendance" working="Saving" done="Saved" disabled={!!already && !msg?.ok && !reason.trim()}
              onClick={() => run(() => markBacklogLecture(b.id, date, time, [...absent], reason), () => { setSaved(true); setReason(""); })} />
          </div>
        </>
      ) : (
        <>
          <div className="mb-5 grid max-w-[860px] grid-cols-2 gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1.4fr)_110px_170px]">
            <Fld label="Test name" htmlFor="bt-name"><Input required id="bt-name" value={test.name} onChange={(e) => edit(setTest)({ ...test, name: e.target.value })} /></Fld>
            <Fld label="Kind of test" htmlFor="bt-type"><Select required id="bt-type" value={test.type} onChange={(e) => edit(setTest)({ ...test, type: Number(e.target.value) })}>{types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select></Fld>
            <Fld label="Out of" htmlFor="bt-max"><Input required id="bt-max" inputMode="decimal" value={test.max} onChange={(e) => edit(setTest)({ ...test, max: e.target.value })} /></Fld>
            <Fld label="Date" htmlFor="bt-date"><Input id="bt-date" type="date" value={test.date} onChange={(e) => edit(setTest)({ ...test, date: e.target.value })} /></Fld>
          </div>
          <table className={`kc-stick w-full text-left ${tb.table}`}>
            <thead><tr><th>Student</th><th className="max-lg:hidden">Section</th><th className="w-[140px]">Marks</th><th className="w-[140px]">Absent</th></tr></thead>
            <tbody>{roster.map((r) => {
              const m = marks[r.student_id] ?? { marks: "", absent: false };
              const put = (x: Partial<typeof m>) => { setMsg(null); setMarks({ ...marks, [r.student_id]: { ...m, ...x } }); };
              return (
                <tr key={r.student_id}>
                  <th scope="row" className="font-normal"><StudentName id={r.student_id} name={r.student_name} /></th><td className="max-lg:hidden">{r.section_label ?? ""}</td>
                  <td><Input inputMode="decimal" className="w-24! text-right" aria-label={`Marks for ${r.student_name}`} disabled={m.absent} value={m.marks} onChange={(e) => put({ marks: e.target.value })} /></td>
                  <td><Checkbox label="Absent" checked={m.absent} onChange={(e) => put({ absent: e.target.checked })} /></td>
                </tr>
              );
            })}</tbody>
          </table>
          <div className={`kc-save ${tb.save}`} role="region" aria-label="Save marks">
            {say(entered.length ? `Entered: ${entered.join(", ")}` : "No test entered yet")}
            <StateButton state={state} ready="Save marks" working="Saving" done="Saved" disabled={test.name.trim().length < 2 || !test.type}
              onClick={() => run(() => saveBacklogMarks(b.id, test.name, test.type, test.max, test.date, roster.map((r) => ({ id: r.student_id, ...(marks[r.student_id] ?? { marks: "", absent: false }) }))), () => setMarks({}))} />
          </div>
        </>
      )}
    </>
  );
}
