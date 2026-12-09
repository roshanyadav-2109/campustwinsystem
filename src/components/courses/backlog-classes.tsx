"use client";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
import { setBacklogMode, saveBatch, setMembers, deleteBatch, batchDetail, markBacklogLecture, saveBacklogMarks,
  type BacklogMode, type ModeRow, type Batch, type Waiting, type RosterRow, type LectureRow, type MarkRow } from "@/app/dashboard/courses/backlog-actions";

function useAct() {
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const run = (fn: () => Promise<{ ok: boolean; message?: string; error?: string }>, after?: () => void) => start(async () => {
    const r = await fn(); setMsg(r.ok ? { ok: true, text: r.message ?? "Done." } : { ok: false, text: r.error ?? "Failed." }); if (r.ok) { after?.(); router.refresh(); }
  });
  return { msg, pending, run };
}
function Msg({ m }: { m: { ok: boolean; text: string } | null }) {
  if (!m) return null;
  return <span role={m.ok ? "status" : "alert"} className={`text-[13px] font-medium ${m.ok ? "text-up" : "text-down"}`}>{m.text}</span>;
}
const MODES: { v: BacklogMode; l: string }[] = [
  { v: "with_juniors", l: "Classes with a junior section" }, { v: "separate", l: "A backlog class of its own" }, { v: "exam_only", l: "No classes: supplementary exam only" }];
const dmy = (iso: string) => iso.split("-").reverse().join("/");
const today = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);

// Settings: how each course clears a backlog.
export function BacklogModes({ rows }: { rows: ModeRow[] }) {
  const [q, setQ] = useState("");
  const [modes, setModes] = useState<Record<number, BacklogMode>>(() => Object.fromEntries(rows.map((r) => [r.course_id, r.backlog_mode])));
  const { msg, pending, run } = useAct();
  const shown = rows.filter((r) => !q.trim() || `${r.code} ${r.name}`.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 60);
  if (!rows.length) return null;
  return (
    <Card>
      <CardHeader title="Backlogs: classes or exam only" action={<Msg m={msg} />} />
      <CardBody className="space-y-2 text-[13px]">
        <p className="text-ink-700">How a student clears a failed course: attend with a junior section, attend a backlog class of its own, or only sit the supplementary exam. Also turn on re-registering (Course registration, Setup).</p>
        <Input className="h-9 w-64 text-[13px]" aria-label="Find a course" placeholder="Find a course" value={q} onChange={(e) => setQ(e.target.value)} />
        <table className="w-full">
          <tbody>{shown.map((r) => (
            <tr key={r.course_id} className="border-t border-hair">
              <td className="py-1 pr-3"><b>{r.code}</b> {r.name}</td>
              <td className="py-1 text-right">
                <Select className="h-8 text-[12px]" aria-label={`Backlogs in ${r.code}`} disabled={!r.can_change || pending} value={modes[r.course_id]}
                  onChange={(e) => { const v = e.target.value as BacklogMode; setModes((m) => ({ ...m, [r.course_id]: v })); run(() => setBacklogMode(r.course_id, v)); }}>
                  {MODES.map((m) => <option key={m.v} value={m.v}>{m.l}</option>)}</Select>
              </td>
            </tr>))}
          </tbody>
        </table>
        {rows.length > shown.length && <p className="text-[12px] text-ink-500">Showing {shown.length} of {rows.length}; search to find others.</p>}
      </CardBody>
    </Card>
  );
}

// The backlog classes desk: the office, exam department or HoD makes classes and assigns teachers; teachers mark lectures and marks.
export function BacklogDesk({ semesterId, batches, waiting, staff, courses, types, issues }: {
  semesterId: number; batches: Batch[]; waiting: Waiting[]; staff: { id: number; name: string }[]; courses: { id: number; code: string; name: string }[];
  types: { id: number; name: string }[]; issues: { student_id: number; student_name: string; course_code: string; issue: string }[];
}) {
  const { msg, pending, run } = useAct();
  const [course, setCourse] = useState(courses[0]?.id ?? 0);
  const [name, setName] = useState("");
  const [teacher, setTeacher] = useState(0);
  const [open, setOpen] = useState<number | null>(batches[0]?.id ?? null);
  const canManage = courses.length > 0;
  const unplaced = waiting.filter((w) => !w.batch_id);
  return (
    <div className="space-y-4">
      {issues.length > 0 && (
        <Card>
          <CardHeader title={`Courses taken again that need attention (${issues.length})`} />
          <CardBody className="text-[13px]"><ul className="space-y-0.5">{issues.map((i) => <li key={`${i.student_id}-${i.course_code}`}><b>{i.student_name}</b>, {i.course_code}: {i.issue}</li>)}</ul></CardBody>
        </Card>
      )}
      {canManage && (
        <Card>
          <CardHeader title="New backlog class" action={<Msg m={msg} />} />
          <CardBody className="flex flex-wrap items-end gap-2 text-[13px]">
            <label className="text-[12px] text-ink-700">Course<Select required className="h-9 text-[13px]" aria-label="Course" value={course} onChange={(e) => setCourse(Number(e.target.value))}>
              {courses.map((c) => <option key={c.id} value={c.id}>{c.code} {c.name}</option>)}</Select></label>
            <label className="text-[12px] text-ink-700">Class name<Input required className="h-9 w-48 text-[13px]" aria-label="Class name" value={name} onChange={(e) => setName(e.target.value)} /></label>
            <Select className="h-9 text-[13px]" aria-label="Teacher" value={teacher} onChange={(e) => setTeacher(Number(e.target.value))}>
              <option value={0}>Teacher</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>
            <Button size="sm" disabled={pending || !course || !name.trim()} onClick={() => run(() => saveBatch({ id: null, semesterId, courseId: course, name, teachers: teacher ? [teacher] : [], note: "" }), () => setName(""))}>Create</Button>
            {unplaced.length > 0 && <span className="text-ink-700">{unplaced.length} student{unplaced.length > 1 ? "s" : ""} retaking a course without a backlog class.</span>}
          </CardBody>
        </Card>
      )}
      {batches.length === 0 ? <p className="text-[13px] text-ink-500">No backlog classes this semester.</p> : batches.map((b) => (
        <Card key={b.id}>
          <CardHeader title={`${b.course_code} ${b.course_name}: ${b.name}`} action={
            <Button size="sm" variant="ghost" onClick={() => setOpen(open === b.id ? null : b.id)}>{open === b.id ? "Close" : "Open"}</Button>} />
          <CardBody className="space-y-1 text-[13px]">
            <p className="text-ink-700">{b.members} student{b.members === 1 ? "" : "s"}, {b.lectures} lecture{b.lectures === 1 ? "" : "s"} marked. Teachers: {b.teachers || "none yet"}.</p>
            {open === b.id && <BatchPanel b={b} waiting={waiting.filter((w) => w.course_id === b.course_id)} staff={staff} types={types} semesterId={semesterId} />}
          </CardBody>
        </Card>
      ))}
    </div>
  );
}

function BatchPanel({ b, waiting, staff, types, semesterId }: { b: Batch; waiting: Waiting[]; staff: { id: number; name: string }[]; types: { id: number; name: string }[]; semesterId: number }) {
  const { msg, pending, run } = useAct();
  const [detail, setDetail] = useState<{ roster: RosterRow[]; lectures: LectureRow[]; marks: MarkRow[] } | null>(null);
  const [date, setDate] = useState(today());
  const [time, setTime] = useState("17:00");
  const [absent, setAbsent] = useState<Set<number>>(new Set());
  const [reason, setReason] = useState("");
  const [picked, setPicked] = useState<Set<number>>(() => new Set(waiting.filter((w) => w.batch_id === b.id).map((w) => w.student_id)));
  const [teachers, setTeachers] = useState<number[]>(b.teacher_ids);
  const [test, setTest] = useState({ name: "", type: types[0]?.id ?? 0, max: "20", date: today() });
  const [marks, setMarks] = useState<Record<number, { marks: string; absent: boolean }>>({});
  useEffect(() => {
    let live = true;
    batchDetail(b.id).then((d) => { if (live) setDetail(d); });
    return () => { live = false; };
  }, [b.id, msg]);
  const already = detail?.lectures.find((l) => l.on_date === date && l.hour === Number(time.slice(0, 2)));
  return (
    <div className="space-y-3 border-t border-hair pt-2">
      <Msg m={msg} />
      {b.can_manage && (
        <div className="space-y-1">
          <p className="font-medium">Students and teachers</p>
          <div className="flex flex-wrap gap-x-4 gap-y-1">{waiting.map((w) => (
            <label key={w.student_id} className="flex items-center gap-1"><input type="checkbox" checked={picked.has(w.student_id)}
              onChange={(e) => setPicked((p) => { const n = new Set(p); if (e.target.checked) n.add(w.student_id); else n.delete(w.student_id); return n; })} />
              {w.student_name} <span className="text-ink-500">{w.section_label}{w.batch_id && w.batch_id !== b.id ? ", in another class" : ""}</span></label>))}
            {!waiting.length && <span className="text-ink-500">Nobody is retaking this course.</span>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="subtle" disabled={pending} onClick={() => run(() => setMembers(b.id, [...picked]))}>Save students</Button>
            <Select className="h-8 text-[12px]" aria-label="Add a teacher" value={0} onChange={(e) => { const v = Number(e.target.value); if (v && !teachers.includes(v)) setTeachers([...teachers, v]); }}>
              <option value={0}>Add a teacher</option>{staff.filter((s) => !teachers.includes(s.id)).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>
            {teachers.map((t) => <span key={t} className="inline-flex items-center gap-1 rounded-sm border border-hair px-1.5 text-[12px]">{staff.find((s) => s.id === t)?.name ?? t}
              <button type="button" aria-label="Remove teacher" onClick={() => setTeachers(teachers.filter((x) => x !== t))}>×</button></span>)}
            <Button size="sm" variant="subtle" disabled={pending} onClick={() => run(() => saveBatch({ id: b.id, semesterId, courseId: b.course_id, name: b.name, teachers, note: b.note ?? "" }))}>Save teachers</Button>
            {b.members === 0 && <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => deleteBatch(b.id))}>Remove the class</Button>}
          </div>
        </div>
      )}
      {detail && detail.roster.length > 0 && (
        <>
          <div className="space-y-1">
            <p className="font-medium">Mark a lecture (any day and time)</p>
            <div className="flex flex-wrap items-end gap-2">
              <label className="text-[12px] text-ink-700">Date<Input required type="date" className="h-9 text-[13px]" aria-label="Date" value={date} max={today()} onChange={(e) => setDate(e.target.value)} /></label>
              <label className="text-[12px] text-ink-700">Time<Input required type="time" className="h-9 text-[13px]" aria-label="Time" value={time} onChange={(e) => setTime(e.target.value)} /></label>
              {already && <label className="text-[12px] text-ink-700">Reason for the change<Input required className="h-9 w-56 text-[13px]" aria-label="Reason for the change" value={reason} onChange={(e) => setReason(e.target.value)} /></label>}
            </div>
            <p className="text-[12px] text-ink-500">Tap the students who are absent.</p>
            <div className="flex flex-wrap gap-1.5">{detail.roster.map((r) => (
              <button key={r.student_id} type="button" aria-pressed={absent.has(r.student_id)} aria-label={`${r.student_name}: absent`}
                onClick={() => setAbsent((a) => { const n = new Set(a); if (n.has(r.student_id)) n.delete(r.student_id); else n.add(r.student_id); return n; })}
                className={`rounded-sm border px-2 py-1 text-[12px] ${absent.has(r.student_id) ? "border-down bg-[#FDF3F4] text-down" : "border-hair bg-white"}`}>{r.student_name}</button>))}
            </div>
            <Button size="sm" disabled={pending || (!!already && !reason.trim())} onClick={() => run(() => markBacklogLecture(b.id, date, time, [...absent], reason), () => { setAbsent(new Set()); setReason(""); })}>Save attendance</Button>
          </div>
          <table className="w-full">
            <thead><tr className="text-left text-[12px] text-ink-500"><th className="py-1 pr-3 font-medium">Student</th><th className="py-1 pr-3 font-medium">Section</th><th className="py-1 text-right font-medium">Attendance here</th></tr></thead>
            <tbody>{detail.roster.map((r) => (
              <tr key={r.student_id} className="border-t border-hair"><td className="py-1 pr-3">{r.student_name} <span className="text-ink-500">{r.admission_no}</span></td><td className="py-1 pr-3">{r.section_label}</td>
                <td className="py-1 text-right tabular">{r.held ? `${r.attended}/${r.held} (${Number(r.percent)}%)` : "-"}</td></tr>))}
            </tbody>
          </table>
          {detail.lectures.length > 0 && <p className="text-[12px] text-ink-500">Lectures: {detail.lectures.slice(0, 12).map((l) => `${dmy(l.on_date)} ${String(l.hour).padStart(2, "0")}:00 (${l.absent} absent)`).join(", ")}{detail.lectures.length > 12 ? " ..." : ""}</p>}
          <div className="space-y-1">
            <p className="font-medium">Marks</p>
            <div className="flex flex-wrap items-end gap-2">
              <label className="text-[12px] text-ink-700">Test name<Input required className="h-9 w-44 text-[13px]" aria-label="Test name" value={test.name} onChange={(e) => setTest({ ...test, name: e.target.value })} /></label>
              <label className="text-[12px] text-ink-700">Kind of test<Select required className="h-9 text-[13px]" aria-label="Kind of test" value={test.type} onChange={(e) => setTest({ ...test, type: Number(e.target.value) })}>{types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select></label>
              <label className="text-[12px] text-ink-700">Out of<Input required className="mt-0.5 h-9 w-20 text-[13px]" value={test.max} onChange={(e) => setTest({ ...test, max: e.target.value })} /></label>
              <Input type="date" className="h-9 text-[13px]" aria-label="Test date" value={test.date} onChange={(e) => setTest({ ...test, date: e.target.value })} />
            </div>
            <table className="w-full"><tbody>{detail.roster.map((r) => { const m = marks[r.student_id] ?? { marks: "", absent: false }; return (
              <tr key={r.student_id} className="border-t border-hair"><td className="py-1 pr-3">{r.student_name}</td>
                <td className="py-1"><span className="inline-flex items-center gap-2">
                  <Input className="h-8 w-20 text-right text-[13px]" aria-label={`Marks for ${r.student_name}`} disabled={m.absent} value={m.marks} onChange={(e) => setMarks({ ...marks, [r.student_id]: { ...m, marks: e.target.value } })} />
                  <label className="flex items-center gap-1 text-[12px]"><input type="checkbox" checked={m.absent} onChange={(e) => setMarks({ ...marks, [r.student_id]: { ...m, absent: e.target.checked } })} />Absent</label></span></td></tr>); })}
            </tbody></table>
            <Button size="sm" disabled={pending || test.name.trim().length < 2 || !test.type} onClick={() => run(() => saveBacklogMarks(b.id, test.name, test.type, test.max, test.date,
              detail.roster.map((r) => ({ id: r.student_id, ...(marks[r.student_id] ?? { marks: "", absent: false }) }))))}>Save marks</Button>
            {detail.marks.length > 0 && <p className="text-[12px] text-ink-500">Entered: {[...new Set(detail.marks.map((m) => `${m.test_name} (out of ${Number(m.max_marks)})`))].join(", ")}</p>}
          </div>
        </>
      )}
    </div>
  );
}

// A student's (or parent's) backlog classes.
export function MyBacklogClasses({ rows }: { rows: { course_code: string; course_name: string; batch_name: string; teachers: string | null; held: number; attended: number }[] }) {
  if (!rows.length) return null;
  return (
    <Card>
      <CardHeader title="Backlog classes" />
      <CardBody className="space-y-1 text-[13px]">{rows.map((r) => (
        <p key={r.course_code}><b>{r.course_code}</b> {r.course_name}: {r.batch_name}{r.teachers ? `, ${r.teachers}` : ""}. Attendance {r.held ? `${r.attended}/${r.held} (${Math.round((r.attended / r.held) * 1000) / 10}%)` : "not marked yet"}.</p>))}
      </CardBody>
    </Card>
  );
}
