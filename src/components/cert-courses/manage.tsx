"use client";
// One certification course for those who run it: who applied, the sessions with attendance, then marks and certificates. What the
// course is, and changing it, opens at the side.
import { StaffName, StudentFace, StudentName } from "@/ui/student-name";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { downloadPdf } from "@/lib/pdf";
import { addStudent, decide, deleteCourse, deleteSession, finishCourse, findStudents, markAttendance, revokeCertificate, saveMarks, saveSession, setStatus, withdraw, certificateData } from "@/app/dashboard/certification-courses/actions";
import { Figures } from "@/components/lead/figures";
import { Facts, usePanelOpen } from "@/components/student/record-list";
import { Notice, Records, State, useAct } from "@/components/student/records";
import { istToday } from "@/components/graduation/bits";
import { Btn, BtnRow, Fld, Input, Note, PageHead, Tabs, Textarea } from "@/ui/parts";
import { Checkbox, ConfirmDialog, SidePanel } from "@/ui/kit";
import { CourseForm } from "./course-form";
import { certPdf } from "./cert-pdf";
import { MODE, dmy, hrs, type CcDetail, type CcHome } from "./types";

export type CcView = "students" | "sessions" | "result";
type Row = CcDetail["rows"][number];
type Act = ReturnType<typeof useAct>;
const BASE = "/dashboard/certification-courses";
const STATUS: Record<string, string> = { applied: "To decide", waitlist: "Waiting list", enrolled: "In the course", rejected: "Not accepted" };
const statusOf = (r: Row) => (r.status === "applied" ? <State kind="act" word="To decide" /> : r.status === "enrolled" ? <State kind="ok" word={STATUS.enrolled} /> : STATUS[r.status] ?? r.status);

export function ManageCourse({ d, opts, verifyBase, view }: { d: CcDetail; opts: CcHome["create"]; verifyBase: string; view: CcView }) {
  const router = useRouter(), c = d.course, act = useAct();
  const [about, setAbout] = usePanelOpen<string>(null);
  const [asking, setAsking] = useState(false);
  const roll = d.rows.filter((r) => r.status === "enrolled"), waiting = d.rows.filter((r) => r.status === "applied").length;
  const pass = [c.min_attendance != null ? `${Number(c.min_attendance)}% attendance` : null, c.pass_marks != null ? `${Number(c.pass_marks)}/${Number(c.max_marks)} marks` : null].filter(Boolean).join(" and ") || "Everyone in the course passes";
  return (
    <div>
      <PageHead title={c.title} back={{ href: BASE, label: "Certification courses" }}>
        <Btn icon="info" onClick={() => setAbout("about")}>About the course</Btn>
        {d.manage && (c.status === "open" ? <Btn disabled={act.pending} onClick={() => act.run(() => setStatus(c.id, "closed"))}>Close applications</Btn> : <Btn kind="primary" disabled={act.pending} onClick={() => act.run(() => setStatus(c.id, "open"))}>Open to students</Btn>)}
      </PageHead>
      <Figures items={[{ title: "Status", value: c.status === "open" ? "Open" : c.status === "closed" ? "Closed" : "Draft" }, { title: "Students in the course", value: `${roll.length}${c.seats ? ` of ${c.seats}` : ""}` }, { title: "Applications to decide", value: waiting, bad: waiting > 0 }, { title: "Sessions marked", value: `${d.sessions.filter((s) => s.taken).length}/${d.sessions.length}` }]} />
      <div className="mt-6"><Tabs label="Course" items={([["students", "Students"], ["sessions", "Sessions"], ["result", "Marks and certificates"]] as const).map(([k, label]) => ({ href: `${BASE}/${c.id}${k === "students" ? "" : `?view=${k}`}`, label, active: view === k, needs: k === "students" && d.manage ? waiting : 0 }))} /></div>
      {view === "students" ? <Students d={d} act={act} /> : view === "sessions" ? <Sessions d={d} act={act} roll={roll} /> : <Result key={roll.map((r) => r.id).join()} d={d} act={act} roll={roll} pass={pass} verifyBase={verifyBase} />}

      <SidePanel open={!!about} onClose={() => setAbout(null)} title={about === "edit" ? "Change the course" : "About the course"}
        foot={about === "about" && d.manage && <><Btn disabled={act.pending} onClick={() => { act.setProblem(null); setAsking(true); }}>Remove the course</Btn>{opts && <Btn kind="primary" icon="edit" onClick={() => setAbout("edit")}>Change</Btn>}</>}>
        {about === "edit" && opts ? <CourseForm course={c} opts={opts} onSaved={() => setAbout(null)} /> : <div className="space-y-6">
          <Facts facts={[["Department", c.department ?? "Whole institution"], ["Coordinator", c.coordinator ? <StaffName key="c" id={c.coordinator_id} name={c.coordinator} /> : "Not chosen yet"], ["Where", MODE[c.mode]], ["Hours", hrs(c.hours)], ["Starts", dmy(c.starts_on)], ["Ends", dmy(c.ends_on)], ["Timings", c.schedule_note], ["Apply by", dmy(c.apply_by)], ["Open to", c.programmes], ["Years", c.year_nos.length > 0 && c.year_nos.join(", ")],
            ["Fee", c.fee ? `₹${Number(c.fee).toLocaleString("en-IN")}` : "Free"], ["Credits", c.credits != null && Number(c.credits)], ["To pass", pass], ["Students are accepted", c.approval === "auto" ? "At once" : "By the coordinator"]]} />
          {c.description && <p className="whitespace-pre-wrap">{c.description}</p>}</div>}
      </SidePanel>
      <ConfirmDialog open={asking} onClose={() => setAsking(false)} title="Remove this course?" confirm="Remove" busy={act.pending} error={act.problem} onConfirm={() => act.run(() => deleteCourse(c.id), () => router.push(BASE))}><p>Only a course with no students can be removed.</p></ConfirmDialog>
      <Notice said={act.said} onClose={act.hush} />
    </div>
  );
}

// ---------------------------------------------------------------- who applied, who is in
function Students({ d, act }: { d: CcDetail; act: Act }) {
  const { pending, run, problem, setProblem } = act, c = d.course;
  const [open, setOpen] = usePanelOpen<string>(null);
  const [reason, setReason] = useState("");
  const [q, setQ] = useState(""), [found, setFound] = useState<{ id: number; name: string; admission_no: string }[] | null>(null);
  const now = d.rows.find((r) => String(r.id) === open) ?? null, shut = () => setOpen(null), show = (k: string) => { setReason(""); setProblem(null); setOpen(k); };
  const states = Object.keys(STATUS).filter((s) => d.rows.some((r) => r.status === s));
  const canDecide = d.manage && now?.status === "applied", canLeave = d.manage && (now?.status === "enrolled" || now?.status === "waitlist") && now.result == null;
  return (
    <>
      <Records title="Students" rows={d.rows} rowKey={(r) => String(r.id)} name={(r) => r.name} none="Nobody has applied yet" page={30} open={open} onOpen={show}
        right={d.manage && <Btn icon="new" onClick={() => show("add")}>Add a student</Btn>}
        filters={states.length > 1 ? [{ key: "status", label: "Show", all: "All", options: states.map((s) => ({ value: s, label: STATUS[s] })), test: (r, v) => r.status === v }] : []}
        cols={[{ head: "Student", cell: (r) => <StudentName id={r.student_id} name={r.name} />, lead: true }, { head: "Admission no", cell: (r) => r.admission_no, width: "20%" }, { head: "Applied", cell: (r) => dmy(r.applied_at), width: "18%" }, { head: "Status", cell: statusOf, width: "22%" }]} />
      <SidePanel open={!!now} onClose={shut} title={now?.name ?? ""} foot={canDecide ? <><Btn disabled={pending || reason.trim().length < 3} onClick={() => now && run(() => decide(now.id, false, reason), shut)}>Refuse</Btn><Btn kind="primary" disabled={pending} onClick={() => now && run(() => decide(now.id, true, ""), shut)}>Accept</Btn></>
        : canLeave && <Btn kind="danger" disabled={pending} onClick={() => now && run(() => withdraw(now.id), shut)}>Take off the course</Btn>}>
        {now && <div className="space-y-6"><Facts facts={[["Admission no", now.admission_no], ["Status", STATUS[now.status] ?? now.status], ["Applied", dmy(now.applied_at)], ["Reason", now.status === "rejected" && now.note], ["Attended", !!now.held && `${now.present_count}/${now.held}`]]} />
          {canDecide && <Fld label="Reason, to refuse" htmlFor="cc-why"><Textarea id="cc-why" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} /></Fld>}
          {problem && <Note ok={false}>{problem}</Note>}</div>}
      </SidePanel>
      <SidePanel open={open === "add" && d.manage} onClose={shut} title="Add a student">
        <div className="space-y-5">
          <form className="flex items-end gap-2" onSubmit={async (e) => { e.preventDefault(); setFound(await findStudents(c.id, q)); }}>
            <Fld className="flex-1" label="Name or admission number" htmlFor="cc-find"><Input id="cc-find" value={q} onChange={(e) => setQ(e.target.value)} /></Fld><Btn type="submit" disabled={q.trim().length < 2}>Search</Btn>
          </form>
          {found && (found.length === 0 ? <p>Nobody found who can join.</p> : <ul className="space-y-2">{found.map((s) => <li key={s.id} className="flex items-center gap-3 rounded-[8px] bg-panel py-2 pl-4 pr-2"><span className="min-w-0 flex-1"><b className="block font-semibold">{s.name}</b>{s.admission_no}</span><Btn size={28} disabled={pending} onClick={() => run(() => addStudent(c.id, s.id), () => setFound((f) => f?.filter((x) => x.id !== s.id) ?? null))}>Add</Btn></li>)}</ul>)}
          {problem && <Note ok={false}>{problem}</Note>}
        </div>
      </SidePanel>
    </>
  );
}

// ---------------------------------------------------------------- sessions and attendance
function Sessions({ d, act, roll }: { d: CcDetail; act: Act; roll: Row[] }) {
  const { pending, run, problem, setProblem } = act, c = d.course, today = istToday();
  const [open, setOpen] = usePanelOpen<string>(null);
  const [on, setOn] = useState(today), [topic, setTopic] = useState(""), [hours, setHours] = useState("");
  const [here, setHere] = useState<Set<number>>(new Set());
  const [gone, setGone] = useState(false);
  const now = d.sessions.find((s) => String(s.id) === open) ?? null, shut = () => setOpen(null), canMark = d.manage && roll.length > 0 && !!now && now.on_date <= today;
  const show = (k: string) => { setProblem(null); setHere(new Set(roll.filter((r) => r.ticks[k]).map((r) => r.student_id))); setOpen(k); };
  return (
    <>
      <Records title="Sessions" rows={d.sessions} rowKey={(s) => String(s.id)} name={(s) => `${dmy(s.on_date)}${s.topic ? `, ${s.topic}` : ""}`} none="No session yet" page={30} open={open} onOpen={show}
        right={d.manage && <Btn icon="new" onClick={() => show("new")}>Add a session</Btn>}
        cols={[{ head: "Date", cell: (s) => dmy(s.on_date), width: "16%" }, { head: "Topic", cell: (s) => s.topic ?? "", lead: true }, { head: "Hours", cell: (s) => (s.hours ? Number(s.hours) : ""), align: "r", width: "10%" }, { head: "Attendance", cell: (s) => (s.taken ? `${s.present} present` : s.on_date <= today ? <State kind="act" word="Not marked" /> : "Not held yet"), width: "22%" }]} />
      <SidePanel open={!!now} onClose={shut} title={now ? `${dmy(now.on_date)}${now.topic ? `, ${now.topic}` : ""}` : ""} foot={d.manage && <><Btn disabled={pending} onClick={() => { setProblem(null); setGone(true); }}>Remove the session</Btn>{canMark && <Btn kind="primary" disabled={pending} onClick={() => now && run(() => markAttendance(now.id, [...here]), shut)}>Save attendance</Btn>}</>}>
        {now && <div className="space-y-6"><Facts facts={[["Hours", now.hours && hrs(now.hours)], ["Attendance", now.taken ? `${now.present} present` : "Not marked"]]} />
          {canMark ? <><BtnRow align="start"><b className="mr-auto font-semibold">{here.size}/{roll.length} present</b><Btn size={28} onClick={() => setHere(new Set(here.size === roll.length ? [] : roll.map((r) => r.student_id)))}>{here.size === roll.length ? "None present" : "All present"}</Btn></BtnRow>
            <ul className="space-y-1">{roll.map((r) => <li key={r.student_id} className="flex items-center gap-3"><StudentFace id={r.student_id} name={r.name} /><Checkbox label={r.name} help={r.admission_no} checked={here.has(r.student_id)} onChange={(e) => { const next = new Set(here); if (e.target.checked) next.add(r.student_id); else next.delete(r.student_id); setHere(next); }} /></li>)}</ul></>
            : d.manage ? <p>{roll.length === 0 ? "Nobody is in the course yet." : "Attendance opens on the day of the session."}</p> : now.taken && <ul className="space-y-1">{roll.filter((r) => r.ticks[String(now.id)]).map((r) => <li key={r.student_id}><StudentName id={r.student_id} name={r.name} /></li>)}</ul>}
          {problem && !gone && <Note ok={false}>{problem}</Note>}</div>}
      </SidePanel>
      <SidePanel open={open === "new" && d.manage} onClose={shut} title="Add a session">
        <form noValidate className="space-y-5" onSubmit={(e) => { e.preventDefault(); run(() => saveSession(null, c.id, on, topic, hours), () => { setTopic(""); setHours(""); shut(); }); }}>
          <Fld label="Date" htmlFor="cc-son"><Input id="cc-son" type="date" required value={on} onChange={(e) => setOn(e.target.value)} /></Fld>
          <Fld label="Topic" htmlFor="cc-stopic"><Input id="cc-stopic" maxLength={200} value={topic} onChange={(e) => setTopic(e.target.value)} /></Fld>
          <Fld label="Hours" htmlFor="cc-shours"><Input id="cc-shours" className="max-w-[120px]" inputMode="decimal" value={hours} onChange={(e) => setHours(e.target.value)} /></Fld>
          {problem && <Note ok={false}>{problem}</Note>}
          <Btn type="submit" kind="primary" disabled={pending || !on}>Add the session</Btn>
        </form>
      </SidePanel>
      <ConfirmDialog open={gone && !!now} onClose={() => setGone(false)} title="Remove this session?" confirm="Remove" busy={pending} error={problem} onConfirm={() => now && run(() => deleteSession(now.id), () => { setGone(false); shut(); })}><p>Its attendance goes with it.</p></ConfirmDialog>
    </>
  );
}

// ---------------------------------------------------------------- marks, results, certificates
function Result({ d, act, roll, pass, verifyBase }: { d: CcDetail; act: Act; roll: Row[]; pass: string; verifyBase: string }) {
  const { pending, run, make, problem, setProblem } = act, c = d.course, scored = c.max_marks != null;
  const [marks, setMarks] = useState<Record<number, string>>(() => Object.fromEntries(roll.map((r) => [r.id, r.marks == null ? "" : String(Number(r.marks))])));
  const [open, setOpen] = usePanelOpen<string>(null);
  const [why, setWhy] = useState(""), [finish, setFinish] = useState(false);
  const now = roll.find((r) => String(r.id) === open) ?? null, cert = now?.cert_id && !now.cert_revoked ? now.cert_id : null;
  const print = (id: number) => make(async () => { const r = await certificateData(id); if (!r.ok) return r.error; await downloadPdf(certPdf(r.data, `${verifyBase}${r.data.token}`)); });
  const result = (r: Row) => (r.result === "pass" ? <State kind="ok" word="Passed" /> : r.result === "fail" ? <State kind="no" word="Not passed" /> : "Not decided");
  return (
    <>
      {problem && !now && !finish && <div className="mb-4"><Note ok={false}>{problem}</Note></div>}
      <Records title="Marks and certificates" rows={roll} rowKey={(r) => String(r.id)} name={(r) => r.name} none="Nobody is in the course yet" page={200} open={open} onOpen={(k) => { setWhy(""); setProblem(null); setOpen(k); }}
        right={d.manage && roll.length > 0 && <>{scored && <Btn disabled={pending} onClick={() => run(() => saveMarks(c.id, roll.map((r) => ({ enrolment_id: r.id, marks: marks[r.id] ?? "" }))))}>Save marks</Btn>}<Btn kind="primary" disabled={pending} onClick={() => { setProblem(null); setFinish(true); }}>Finish the course</Btn></>}
        cols={[{ head: "Student", cell: (r) => <StudentName id={r.student_id} name={r.name} />, lead: true }, { head: "Attended", cell: (r) => (r.held ? `${r.present_count}/${r.held} (${Number(r.pct)}%)` : ""), align: "r", width: "17%" },
          ...(scored ? [{ head: `Marks /${Number(c.max_marks)}`, cell: (r: Row) => (d.manage ? <Input aria-label={`Marks of ${r.name}`} inputMode="decimal" className="ml-auto w-20! text-right" value={marks[r.id] ?? ""} onChange={(e) => setMarks({ ...marks, [r.id]: e.target.value })} /> : r.marks ?? ""), align: "r" as const, width: "15%" }] : []),
          { head: "Result", cell: result, width: "17%" }, { head: "Certificate", cell: (r) => (r.cert_revoked ? "Withdrawn" : r.cert_id ? r.cert_number : ""), width: "18%" }]} />
      <SidePanel open={!!now} onClose={() => setOpen(null)} title={now?.name ?? ""} foot={cert && <>{d.manage && <Btn disabled={pending || why.trim().length < 3} onClick={() => run(() => revokeCertificate(cert, why), () => setWhy(""))}>Withdraw it</Btn>}<Btn kind="primary" icon="download" disabled={pending} onClick={() => print(cert)}>Certificate</Btn></>}>
        {now && <div className="space-y-6"><Facts facts={[["Admission no", now.admission_no], ["Attended", !!now.held && `${now.present_count}/${now.held} (${Number(now.pct)}%)`], ["Marks", now.marks != null && `${Number(now.marks)}/${Number(c.max_marks)}`], ["Result", now.result === "pass" ? "Passed" : now.result === "fail" ? "Not passed" : "Not decided"], ["Certificate", now.cert_revoked ? "Withdrawn" : now.cert_number]]} />
          {cert && d.manage && <Fld label="Reason, to withdraw the certificate" htmlFor="cc-rev"><Textarea id="cc-rev" rows={2} value={why} onChange={(e) => setWhy(e.target.value)} /></Fld>}
          {problem && <Note ok={false}>{problem}</Note>}</div>}
      </SidePanel>
      <ConfirmDialog open={finish} onClose={() => setFinish(false)} title="Finish the course?" confirm="Finish" busy={pending} error={problem} onConfirm={() => run(() => finishCourse(c.id), () => setFinish(false))}>
        <Facts facts={[["To pass", pass], ["Those who pass get", `A certificate${c.credits != null ? ` and ${Number(c.credits)} credits` : ""}`]]} /><p className="mt-3">Save the marks first. You can finish again after changing attendance or marks.</p>
      </ConfirmDialog>
    </>
  );
}
