import { roleCanOpen } from "@/lib/access";
import type { Session } from "@/lib/session";
import { inr } from "@/ui/parts";
import { EmptyState } from "@/components/ui/empty";
import { holidayToday, minutesIST, readAttendance, readFees, readSchoolYear, readSgpa, readToday, readWork, todayIST } from "@/components/dashboards/student/home-data";
import { QuickLinks, type Ctx } from "@/components/dashboards/student/student-home";
import { Bus } from "@/components/dashboards/parent/parent-home";
import { Home, Jobs, News, Numbers, Part, Sign, Tiles, TopPages, type Job } from "./parts";
import { SubjectMark } from "../subject";
import { dueIn } from "../due";
import { NowCard } from "./now-card";

const D = "/dashboard";
// the first four stand at the top, the next four are cards, the rest pills
const ORDER = ["Homework", "Assignments", "Exam timetable", "Online tests", "Attendance", "My progress", "Results", "Report card", "Grade card", "ID card", "Admit card", "Hall ticket"];

export function StudentPhoneHome({ session }: { session: Session }) {
  const he = !!session.school.higherEd;
  const can = (href: string) => roleCanOpen(session.navRole, href, session.school.modules, session.school.edition, session.accessTypes);
  const c: Ctx = { id: session.studentId!, schoolId: session.schoolId, he, can, feesOn: !!session.school.modules?.fees && can(`${D}/fees`), attendance: he ? `${D}/lectures` : `${D}/attendance` };
  return (
    <Home name={session.fullName} top={<Part h={92}><QuickLinks session={session} c={c} order={ORDER} view={TopPages} /></Part>}>
      <Part h={176}><Now /></Part>
      <Part><Waits c={c} /></Part>
      <Part h={104}><Standing c={c} results={he ? `${D}/results` : `${D}/progress`} /></Part>
      <Part h={200}><QuickLinks session={session} c={c} order={ORDER} view={Tiles} /></Part>
      <Part><Bus id={c.id} /></Part>
      <Part h={180}><News /></Part>
    </Home>
  );
}

async function Now() {
  const [{ today }, holiday] = await Promise.all([readToday(), holidayToday()]);
  if (holiday) return <EmptyState size={150} art="holiday" title={holiday} />;
  if (!today) return null;
  if (!today.periods.length) return <EmptyState size={150} art="no-classes-today" title="No classes today" />;
  return <NowCard now={minutesIST()} href={`${D}/schedule`} what="class" slots={today.periods.map((p) => ({ key: String(p.period), title: p.subject ?? "Free period", sub: p.room, start: p.start, end: p.end }))} />;
}

async function Waits({ c }: { c: Ctx }) {
  const today = todayIST();
  const [work, fees, att] = await Promise.all([c.can(`${D}/homework`) ? readWork(c.id).catch(() => null) : null, c.feesOn ? readFees(c.id) : null, readAttendance(c.id, c.schoolId, c.he).catch(() => null)]);
  const open = (work ?? []).filter((w) => !w.submittedAt), late = open.filter((w) => w.due < today), due = open.filter((w) => w.due >= today).sort((a, b) => a.due.localeCompare(b.due));
  const jobs: Job[] = [];
  if (fees && fees.due > 0) { const when = fees.nextDue ? dueIn(fees.nextDue, today) : undefined; jobs.push({ key: "pay", lead: <Sign name="fees" bad={when?.tone === "bad"} />, title: "Fees due", line: inr(fees.due), when, act: "Pay", href: `${D}/fees` }); }
  for (const w of [...due, ...late].slice(0, 6)) jobs.push({ key: `w${w.id}`, lead: <SubjectMark name={w.subject} />, title: w.subject, line: w.title, when: dueIn(w.due, today), act: "Submit", href: `${D}/homework` });
  for (const name of att?.short ?? []) jobs.push({ key: `a${name}`, lead: <Sign name="attendance" bad />, title: name, when: { text: "Attendance short", tone: "bad" }, act: "View", href: c.attendance });
  return <Jobs title="To do" href={open.length > 0 ? `${D}/homework` : undefined} jobs={jobs} />;
}

/** Attendance and the latest result, for a student or a parent's child. */
export async function Standing({ c, results }: { c: Ctx; results: string }) {
  const [att, year, sems] = await Promise.all([readAttendance(c.id, c.schoolId, c.he).catch(() => null), c.he ? null : readSchoolYear(c.id).catch(() => null), c.he ? readSgpa(c.id).catch(() => null) : null]);
  const last = sems?.at(-1), was = sems?.at(-2), whole = att?.pct == null ? 0 : Math.round(att.pct);
  const moved = (by: number, unit = "") => (by ? { by: `${Math.abs(by)}${unit}`, up: by > 0 } : undefined);
  return (
    <Numbers items={[
      att?.pct != null && { title: "Attendance", value: `${att.pct < att.minimum && whole >= att.minimum ? att.pct.toFixed(1) : whole}%`, bad: att.pct < att.minimum, href: c.attendance },
      last && { title: `SGPA, ${last.name}`, value: last.sgpa.toFixed(1), change: was && moved(Math.round((last.sgpa - was.sgpa) * 10) / 10), href: results },
      !!year && year.avg != null && year.marks.length > 0 && { title: "Latest exam", value: `${year.avg}%`, change: year.prevAvg != null ? moved(Math.round(year.avg - year.prevAvg), " points") : undefined, href: results },
    ]} />
  );
}
