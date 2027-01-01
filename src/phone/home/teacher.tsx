import { Suspense } from "react";
import { getStaffScope } from "@/lib/data/scope";
import { getMentees } from "@/components/dashboards/higher-ed/data";
import { attendanceMinimum } from "@/lib/data/attendance-minimum";
import { roleCanOpen } from "@/lib/access";
import { isScopedLead } from "@/lib/roles";
import type { Session } from "@/lib/session";
import { Btn } from "@/ui/parts";
import { EmptyState } from "@/components/ui/empty";
import { getClassCarePlans } from "@/lib/data/medical";
import { minutesIST } from "@/components/dashboards/student/home-data";
import { CarePlans, Duties, OtherClasses, belowMinimum, classDaily, dayLines, todoItems } from "@/components/dashboards/teacher-dashboard";
import { readDepartment } from "@/components/dashboards/department-panel";
import { departmentAttentionLines, DepartmentDetail, DepartmentNumbers, MenteesPanel } from "@/components/dashboards/higher-ed/panels";
import { LeaveSteps } from "@/components/dashboards/leave-steps";
import { CiaSignoff } from "@/components/dashboards/cia-signoff";
import { Home, Needs, News, Numbers, Part, lineRows, type Row } from "./parts";
import { Fold } from "./fold";
import { Hero } from "./hero";
import { NowCard, type Slot } from "./now-card";

const D = "/dashboard";
type Scope = Awaited<ReturnType<typeof getStaffScope>>;

/** extra: the parts of a position held as well (bus in-charge, IT coordinator, hostel...). */
export async function TeacherPhoneHome({ session, extra }: { session: Session; extra?: React.ReactNode }) {
  const scope = await getStaffScope();
  const he = !!session.school.higherEd, lead = isScopedLead(session);
  const mine = scope.sectionMeta.find((m) => m.isClassTeacher) ?? null, others = scope.sectionMeta.filter((m) => !m.isClassTeacher);
  const can = (href: string) => roleCanOpen(session.navRole, href, session.school.modules, session.school.edition, session.accessTypes);
  const take = he ? (can(`${D}/lectures`) ? `${D}/lectures` : null) : mine ? `${D}/attendance?section=${mine.id}` : null;
  const links = ([
    ["Attendance", "attendance", he ? `${D}/lectures` : `${D}/attendance`], ["Marks", "grade-card", `${D}/marks`], ["Progress", "results", `${D}/progress`],
    [he ? "Assignments" : "Homework", "assignments", `${D}/homework`], ["Schedule", "exam-timetable", `${D}/schedule`], ["Online tests", "test", `${D}/tests`],
  ] as [string, string, string][]).filter(([, , href]) => can(href));
  return (
    <Home name={session.fullName} hero={lead ? <DepartmentDetail part="figures" view={Hero} /> : mine ? <MyClass id={mine.id} label={mine.label} yearId={scope.currentYearId} view={Hero} /> : <DayCount he={he} />} links={links} actions={<>
      {can(`${D}/announcements`) && <Btn href={`${D}/announcements#new-notice`}>Post a notice</Btn>}
      {take ? <Btn kind="primary" icon="attendance" href={take}>Take attendance</Btn> : <Btn kind="primary" icon="exams" href={`${D}/marks`}>Enter marks</Btn>}
    </>}>
      <Part h={176}><Now scope={scope} he={he} take={!!take} /></Part>
      <Part h={150}><Waits session={session} scope={scope} he={he} lead={lead} /></Part>
      {mine && lead && <Part h={104}><MyClass id={mine.id} label={mine.label} yearId={scope.currentYearId} /></Part>}
      {lead && <DepartmentParts session={session} />}
      {extra}
      <Part h={180}><News /></Part>
      {others.length > 0 && <Fold title={he ? "Sections you teach" : "Other classes"} same><OtherClasses title="" sections={others} yr={scope.currentYearId ?? ""} higherEd={he} /></Fold>}
      {he && <Suspense fallback={null}><Duties /></Suspense>}
      {he && <Suspense fallback={null}><Mentees /></Suspense>}
      {mine && !he && <Suspense fallback={null}><Care /></Suspense>}
    </Home>
  );
}

async function Now({ scope, he, take }: { scope: Scope; he: boolean; take: boolean }) {
  const all = await dayLines(he);
  if (!all?.length) return <EmptyState size={150} art={all ? "no-classes-today" : "no-timetable"} title={all ? (he ? "No lectures today" : "No classes today") : "No timetable yet"} />;
  const slots = all.map((p): Slot => {
    const meta = scope.sectionMeta.find((m) => m.label === p.section), subject = meta?.subjects.find((x) => x.name === p.subject);
    return {
      key: p.key, title: p.section ?? p.subject ?? "Free period", start: p.start, end: p.end,
      sub: [p.section ? p.subject : null, p.room, p.cover ? "cover" : null].filter(Boolean).join(", "),
      act: p.marked === false && take && meta ? { label: "Take attendance", href: `${D}/lectures?section=${meta.id}${subject ? `&subject=${subject.id}` : ""}&period=${p.period}` } : null,
    };
  });
  return <NowCard now={minutesIST()} href={`${D}/schedule`} what={he ? "lecture" : "class"} slots={slots} />;
}

async function Waits({ session, scope, he, lead }: { session: Session; scope: Scope; he: boolean; lead: boolean }) {
  const mine = scope.sectionMeta.find((m) => m.isClassTeacher) ?? null;
  const [own, dept] = await Promise.all([todoItems({ myClass: mine, higherEd: he, yearId: scope.currentYearId }), lead ? departmentRows(session) : []]);
  return <Needs rows={[...dept, ...own.map((i) => ({ key: i.key, label: i.label, value: i.word, bad: i.word === "Not marked" || i.word === "Returned", href: i.href }))]} />;
}

/** Nobody's class teacher: how much there is to teach today. */
async function DayCount({ he }: { he: boolean }) {
  const n = (await dayLines(he))?.length;
  return n ? <Hero items={[{ title: he ? "Lectures today" : "Classes today", value: String(n), href: `${D}/schedule` }]} /> : null;
}
async function MyClass({ id, label, yearId, view: View = Numbers }: { view?: typeof Numbers; id: number; label: string; yearId: number | null }) {
  const [days, low, min] = await Promise.all([classDaily(id), yearId ? belowMinimum(id, yearId) : null, attendanceMinimum()]);
  const ok = days.reduce((a, d) => a + d.present, 0), n = days.reduce((a, d) => a + d.total, 0), href = `${D}/attendance?section=${id}`;
  return (
    <View items={[
      n > 0 && { title: `${label} attendance`, value: `${Math.round((ok / n) * 100)}%`, bad: (ok / n) * 100 < min, min, href },
      low != null && { title: `Below ${min}%`, value: String(low), bad: low > 0, href },
    ]} />
  );
}

async function Care() {
  const rows = await getClassCarePlans();
  return rows.length ? <Fold title="Care plans"><CarePlans bare /></Fold> : null;
}
async function Mentees() {
  return (await getMentees())?.length ? <Fold title="My mentees" same><MenteesPanel /></Fold> : null;
}

// ---------------------------------------------------------------- head of department, dean, programme coordinator
export async function departmentRows(session: Session): Promise<Row[]> {
  const [d, bad] = await Promise.all([readDepartment(session), departmentAttentionLines()]);
  return lineRows([...d.lines, ...bad]);
}
export function DepartmentParts({ session }: { session: Session }) {
  return (
    <>
      <Suspense fallback={null}><DepartmentLists session={session} /></Suspense>
    </>
  );
}
async function DepartmentLists({ session }: { session: Session }) {
  const d = await readDepartment(session);
  return (
    <>
      {d.leave.length > 0 && <Fold title="Staff leave to decide" same><LeaveSteps rows={d.leave} /></Fold>}
      {d.marks.length > 0 && <Fold title="Internal marks to sign off" same><CiaSignoff semesterId={d.semId} rows={d.marks} /></Fold>}
      <Fold title="Courses and teachers"><DepartmentDetail part="lists" /><DepartmentNumbers dean={session.accessTypes.includes("dean")} sections={d.sections.map((x) => x.label)} /></Fold>
    </>
  );
}
