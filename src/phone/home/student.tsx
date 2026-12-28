import { roleCanOpen } from "@/lib/access";
import type { Session } from "@/lib/session";
import { inr } from "@/ui/parts";
import { EmptyState } from "@/components/ui/empty";
import { holidayToday, minutesIST, readAttendance, readFees, readSchoolYear, readSgpa, readToday, readWork, shortDate, todayIST } from "@/components/dashboards/student/home-data";
import { QuickLinks, type Ctx } from "@/components/dashboards/student/student-home";
import { Btn } from "@/ui/parts";
import { Bus } from "@/components/dashboards/parent/parent-home";
import { Home, News, Numbers, Part, Rows, type Row } from "./parts";
import { NowCard } from "./now-card";

const D = "/dashboard";

export function StudentPhoneHome({ session }: { session: Session }) {
  const he = !!session.school.higherEd;
  const can = (href: string) => roleCanOpen(session.navRole, href, session.school.modules, session.school.edition, session.accessTypes);
  const c: Ctx = { id: session.studentId!, schoolId: session.schoolId, he, can, feesOn: !!session.school.modules?.fees && can(`${D}/fees`), attendance: he ? `${D}/lectures` : `${D}/attendance` };
  return (
    <Home name={session.fullName} actions={can(`${D}/id-card`) && <Btn icon="idcard" href={`${D}/id-card`}>ID card</Btn>}>
      <Part h={176}><Now /></Part>
      <Part><Waits c={c} /></Part>
      <Part h={200}><QuickLinks session={session} c={c} /></Part>
      <Part h={104}><Standing c={c} results={he ? `${D}/results` : `${D}/progress`} /></Part>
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
  const name = c.he ? "Assignments" : "Homework", rows: Row[] = [];
  if (late.length) rows.push({ key: "late", label: `${name} overdue`, value: late.length, bad: true, href: `${D}/homework` });
  if (due.length) rows.push({ key: "due", label: due.length === 1 ? `${due[0].title}` : `${name} due`, value: due.length === 1 ? shortDate(due[0].due) : due.length, href: `${D}/homework` });
  if (fees && fees.due > 0) rows.push({ key: "fees", label: "Fees due", value: inr(fees.due), bad: !!fees.nextDue && fees.nextDue.slice(0, 10) < today, href: `${D}/fees` });
  if (att?.short.length) rows.push({ key: "short", label: att.short.length === 1 ? `Attendance short in ${att.short[0]}` : "Courses short of attendance", value: att.short.length === 1 ? undefined : att.short.length, bad: true, href: c.attendance });
  return <Rows title="Needs you" rows={rows} />;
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
