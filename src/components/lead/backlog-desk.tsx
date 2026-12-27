"use client";
// Backlog classes for whoever makes them (the office, the exam department, a head of department): every class in one table, its
// students and teachers at the side. Attendance and marks are taken on the teachers' own screen, a view away.
import { StudentName, StudentFace } from "@/ui/student-name";
import { useState } from "react";
import { deleteBatch, saveBatch, setMembers, type Batch, type Waiting } from "@/app/dashboard/courses/backlog-actions";
import { PanelButton, usePanelOpen } from "@/components/student/record-list";
import { Notice, Records, useAct } from "@/components/student/records";
import { Btn, Fld, IconBtn, Input, Note } from "@/ui/parts";
import { Checkbox, ConfirmDialog, SidePanel, StateButton } from "@/ui/kit";
import { PickOne } from "./pick";

type Person = { id: number; name: string };
type Course = { id: number; code: string; name: string };

export function NewBacklogClass({ semesterId, courses, staff }: { semesterId: number; courses: Course[]; staff: Person[] }) {
  return <PanelButton icon="new" label="New backlog class"><NewForm semesterId={semesterId} courses={courses} staff={staff} /></PanelButton>;
}
function NewForm({ semesterId, courses, staff }: { semesterId: number; courses: Course[]; staff: Person[] }) {
  const [course, setCourse] = useState(courses.length === 1 ? String(courses[0].id) : "");
  const [name, setName] = useState("");
  const [teacher, setTeacher] = useState("");
  const { pending, run, problem, said } = useAct();
  return (
    <form noValidate className="space-y-5" onSubmit={(e) => { e.preventDefault(); run(() => saveBatch({ id: null, semesterId, courseId: Number(course), name, teachers: teacher ? [Number(teacher)] : [], note: "" }), () => setName(""), "Class made."); }}>
      <PickOne label="Course" placeholder="Course code or name" options={courses.map((c) => ({ value: String(c.id), label: `${c.code} ${c.name}` }))} value={course} onChange={setCourse} />
      <Fld label="Class name" htmlFor="bc-name"><Input id="bc-name" required value={name} onChange={(e) => setName(e.target.value)} /></Fld>
      <PickOne label="Teacher (can be added later)" options={staff.map((s) => ({ value: String(s.id), label: s.name }))} value={teacher} onChange={setTeacher} />
      {problem ? <Note ok={false}>{problem}</Note> : said && !name && <Note ok>{said.text}</Note>}
      <StateButton type="submit" state={pending ? "working" : problem ? "failed" : "ready"} ready="Make the class" working="Saving" done="Made" disabled={!course || !name.trim()} />
    </form>
  );
}

export function BacklogClasses({ semesterId, batches, waiting, staff }: { semesterId: number; batches: Batch[]; waiting: Waiting[]; staff: Person[] }) {
  const [open, setOpen] = usePanelOpen<string>(null);
  const b = batches.find((x) => String(x.id) === open);
  const without = waiting.filter((w) => !w.batch_id);
  return (
    <>
      <Records title="Backlog classes" rows={batches} rowKey={(x) => String(x.id)} name={(x) => `${x.course_code} ${x.name}`} none="No backlog classes this semester" open={open} onOpen={setOpen} cols={[
        { head: "Class", cell: (x) => x.name, lead: true }, { head: "Course", cell: (x) => `${x.course_code} ${x.course_name}`, width: "30%" }, { head: "Teachers", cell: (x) => x.teachers || "None yet", width: "24%" },
        { head: "Students", cell: (x) => x.members, align: "r", width: "12%" }, { head: "Lectures", cell: (x) => x.lectures, align: "r", width: "12%" },
      ]} />
      {without.length > 0 && <Records title="Not in a class yet" named rows={without} rowKey={(w) => `${w.course_id}-${w.student_id}`} name={(w) => w.student_name} none="" cols={[
        { head: "Student", cell: (w) => <StudentName id={w.student_id} name={w.student_name} />, lead: true }, { head: "Section", cell: (w) => w.section_label, width: "25%" },
        { head: "Course", cell: (w) => `${w.course_code} ${w.course_name}`, width: "40%" },
      ]} />}
      <SidePanel open={!!b} onClose={() => setOpen(null)} title={b?.name ?? ""}>
        {b && <Edit key={b.id} b={b} semesterId={semesterId} waiting={waiting.filter((w) => w.course_id === b.course_id)} staff={staff} onGone={() => setOpen(null)} />}
      </SidePanel>
    </>
  );
}

function Edit({ b, semesterId, waiting, staff, onGone }: { b: Batch; semesterId: number; waiting: Waiting[]; staff: Person[]; onGone: () => void }) {
  const [picked, setPicked] = useState(() => new Set(waiting.filter((w) => w.batch_id === b.id).map((w) => w.student_id)));
  const [teachers, setTeachers] = useState(b.teacher_ids);
  const [sure, setSure] = useState(false);
  const { pending, run, problem, said, hush } = useAct();
  if (!b.can_manage) return <p>{b.course_code} {b.course_name}. {b.teachers || "No teacher yet"}. {b.members} students.</p>;
  const flip = (id: number, on: boolean) => setPicked((p) => { const n = new Set(p); if (on) n.add(id); else n.delete(id); return n; });
  return (
    <div className="space-y-8">
      <p>{b.course_code} {b.course_name}</p>
      {problem && <Note ok={false}>{problem}</Note>}
      <section>
        <h3 className="mb-2 text-[16px] font-semibold">Students</h3>
        {waiting.length ? <>
          <div className="space-y-1">{waiting.map((w) => <span key={w.student_id} className="flex items-center gap-3"><StudentFace id={w.student_id} name={w.student_name} /><Checkbox label={`${w.student_name}, ${w.section_label}${w.batch_id && w.batch_id !== b.id ? " (in another class)" : ""}`} checked={picked.has(w.student_id)} onChange={(e) => flip(w.student_id, e.target.checked)} /></span>)}</div>
          <Btn kind="primary" className="mt-3" disabled={pending} onClick={() => run(() => setMembers(b.id, [...picked]), undefined, "Students saved.")}>Save students</Btn>
        </> : <p>Nobody is taking this course again.</p>}
      </section>
      <section className="space-y-3">
        <h3 className="text-[16px] font-semibold">Teachers</h3>
        {teachers.map((t) => (
          <div key={t} className="flex min-h-[46px] items-center gap-2 rounded-[8px] bg-panel py-1 pl-4 pr-1"><span className="min-w-0 flex-1">{staff.find((s) => s.id === t)?.name ?? t}</span><IconBtn icon="x" label="Remove this teacher" onClick={() => setTeachers(teachers.filter((x) => x !== t))} /></div>
        ))}
        <PickOne label="Add a teacher" options={staff.filter((s) => !teachers.includes(s.id)).map((s) => ({ value: String(s.id), label: s.name }))} value="" onChange={(v) => v && setTeachers([...teachers, Number(v)])} />
        <Btn disabled={pending} onClick={() => run(() => saveBatch({ id: b.id, semesterId, courseId: b.course_id, name: b.name, teachers, note: b.note ?? "" }), undefined, "Teachers saved.")}>Save teachers</Btn>
      </section>
      {b.members === 0 && <Btn kind="danger" icon="trash" disabled={pending} onClick={() => setSure(true)}>Remove this class</Btn>}
      <ConfirmDialog open={sure} onClose={() => setSure(false)} title={`Remove ${b.name}?`} confirm="Remove" busy={pending} error={problem} onConfirm={() => run(() => deleteBatch(b.id), () => { setSure(false); onGone(); }, "Class removed.")} />
      <Notice said={said} onClose={hush} />
    </div>
  );
}
