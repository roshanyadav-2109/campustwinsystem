// The student's Overview on a computer (owner, 24 Dec: approved design). A greeting with the two main jobs, eight quick
// links, then the cards. Every figure is the student's own record. The page and the card titles come first; each card
// fills in on its own and keeps its height, so nothing moves. Phones keep their own home (student-dashboard.tsx).
import { Suspense } from "react";
import Link from "@/components/ui/hover-link";
import { Icon } from "./icon";
import { AreaTrend, Btn, Card, Columns, inr } from "@/ui/parts";
import { roleCanOpen } from "@/lib/access";
import { menuTrim } from "@/lib/menu-trim";
import { createClient } from "@/lib/supabase/server";
import type { Session } from "@/lib/session";
import {
  calendarDays, holidayToday, minutesIST, MONTHS_AHEAD, MONTHS_BACK, readActivity, readAttendance, readFees, readNotices, readSchoolYear, readSgpa, readToday, readWork, shortDate, todayIST,
} from "./home-data";
import { ClassesToday } from "./classes-card";
import { Month } from "./month";
import { NoticesList } from "./notices-list";
import { TodoList } from "./todo-list";
import { Change, SignMark, UrgentMark } from "./signs";
import s from "./home.module.css";

const D = "/dashboard";
const greeting = () => { const m = minutesIST(); return m < 720 ? "Good morning" : m < 1020 ? "Good afternoon" : "Good evening"; };
// "Harsh Vardhan" is greeted as Harsh; "K. Ramesh" keeps the whole name
const callName = (full: string) => { const first = full.trim().split(/\s+/)[0] ?? ""; return first.replace(/\./g, "").length > 2 ? first : full.trim(); };

type Ctx = { id: number; schoolId: number; he: boolean; can: (href: string) => boolean; feesOn: boolean; attendance: string };

export async function StudentHome({ session }: { session: Session }) {
  const he = !!session.school.higherEd;
  const can = (href: string) => roleCanOpen(session.navRole, href, session.school.modules, session.school.edition, session.accessTypes);
  const c: Ctx = { id: session.studentId!, schoolId: session.schoolId, he, can, feesOn: !!session.school.modules?.fees && can(`${D}/fees`), attendance: he ? `${D}/lectures` : `${D}/attendance` };
  const work = can(`${D}/homework`), results = he ? `${D}/results` : `${D}/progress`;
  // Fees due stands above the cards, so it is known before they are drawn and nothing is pushed down later. The cards' own
  // reads start alongside it, so the page does not wait twice; a card that fails says so itself.
  const feesP = c.feesOn ? readFees(c.id) : null;
  for (const read of [readToday(), readAttendance(c.id, c.schoolId, he), work ? readWork(c.id) : null]) read?.catch(() => {});
  const fees = await feesP;
  return (
    <div className={s.home}>
      <header className={s.head}>
        <h1>{greeting()}{session.fullName ? `, ${callName(session.fullName)}` : ""}</h1>
        {/* in a school the parent applies for leave, so the student has no form there */}
        {he && can(`${D}/leave`) && <Btn kind="primary" icon="calendar-minus" href={`${D}/leave`}>Apply leave</Btn>}
        {work && <Btn kind="primary" icon="upload-simple" href={`${D}/homework`}>Submit work</Btn>}
      </header>
      <Suspense fallback={<div className={s.quick} aria-hidden><div className={s.quickWait} /></div>}><QuickLinks session={session} c={c} /></Suspense>
      {fees && fees.due > 0 && <FeesDue due={fees.due} by={fees.nextDue} />}
      <div className={s.grid}>
        <Tile title="Classes today" size="c7 row1"><Classes he={he} /></Tile>
        <Tile title="Notices" href={`${D}/announcements`} size="c5 row1"><Notices c={c} /></Tile>
        {work && <Tile title="To do" href={`${D}/homework`} size="c5 row2"><Todo c={c} /></Tile>}
        <Tile title="Attendance" href={c.attendance} size={work ? "c7 row2" : "row2"}><Attendance c={c} /></Tile>
        <Tile title="Recent activity" size="c7 row3"><Activity c={c} /></Tile>
        <Tile title="Calendar" href={`${D}/calendar`} size="c5 row3"><Calendar c={c} /></Tile>
        <Tile title={he ? "SGPA by semester" : "Results"} href={results} size="row4">{he ? <Sgpa id={c.id} /> : <SchoolMarks id={c.id} />}</Tile>
      </div>
    </div>
  );
}

// A card with its title there from the start; the inside arrives when its read is done.
function Tile({ title, href, size, children }: { title: string; href?: string; size: string; children: React.ReactNode }) {
  return (
    <Card title={title} href={href} className={`${s.tile} ${size.split(" ").map((x) => s[x]).join(" ")}`}>
      <Suspense fallback={<span className="sr-only">Loading</span>}>{children}</Suspense>
    </Card>
  );
}
const Plain = ({ children }: { children: React.ReactNode }) => <p className={s.none}>{children}</p>;
const Failed = () => <p className={s.none} role="status">This could not be loaded. Reload the page to try again.</p>;

// ---------------------------------------------------------------- quick links
// Eight pages this student can really open, in the order they are used most; the later ones fill in where a module is off.
async function QuickLinks({ session, c }: { session: Session; c: Ctx }) {
  // where the university runs the exams it prints the grade cards, so there is none here (the menu rule hides transcripts for the same reason)
  const trim = await menuTrim(session, (await createClient()) as never);
  const byUniversity = c.he && !!trim.hide?.includes(`${D}/transcripts`);
  const all: ([string, string, string] | null)[] = c.he ? [
    ["Hall ticket", "hall-ticket", `${D}/exam-timetable`], ["Exam timetable", "exam-timetable", `${D}/exam-timetable`], ["Assignments", "assignments", `${D}/homework`],
    ["Attendance", "attendance", c.attendance], ["Results", "results", `${D}/results`], ["Pay fees", "pay-fees", `${D}/fees`], ["Fee receipt", "fee-receipt", `${D}/fees`],
    byUniversity ? null : ["Grade card", "grade-card", `${D}/results`], ["Online tests", "test", `${D}/tests`], ["Certificates", "certificate", `${D}/certificates`], ["ID card", "hall-ticket", `${D}/id-card`],
  ] : [
    ["Admit card", "hall-ticket", `${D}/exam-timetable`], ["Exam timetable", "exam-timetable", `${D}/exam-timetable`], ["Homework", "assignments", `${D}/homework`],
    ["Attendance", "attendance", c.attendance], ["My progress", "results", `${D}/progress`], ["Pay fees", "pay-fees", `${D}/fees`], ["Fee receipt", "fee-receipt", `${D}/fees`],
    ["Report card", "grade-card", `${D}/report-cards`], ["Online tests", "test", `${D}/tests`], ["Certificates", "certificate", `${D}/certificates`], ["ID card", "hall-ticket", `${D}/id-card`],
  ];
  const links = all.filter((l): l is [string, string, string] => !!l && c.can(l[2])).slice(0, 8);
  return (
    <nav aria-label="Quick links" className={s.quick}>
      <ul>
        {links.map(([label, art, href]) => (
          <li key={label}>
            <Link prefetch={false} href={href}>
              {/* eslint-disable-next-line @next/next/no-img-element -- small fixed pictures, already sized */}
              <img src={`/art/home/${art}.webp`} alt="" width={46} height={46} /><span>{label}</span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

// ---------------------------------------------------------------- fees due
// Only while money is pending. The total can hold bills not yet late, so overdue is a red mark, not a red total.
function FeesDue({ due, by }: { due: number; by: string | null }) {
  const late = !!by && by.slice(0, 10) < todayIST();
  return (
    <Link prefetch={false} href={`${D}/fees`} className={s.fees}>
      {late && <UrgentMark label="Overdue" />}
      <span>Fees due</span><b>{inr(due)}</b>{by && <span>{late ? "Overdue since" : "Pay by"} {shortDate(by)}</span>}
      <span className={s.rd} aria-hidden><Icon name="chevron-right" size={13} /></span>
    </Link>
  );
}

// ---------------------------------------------------------------- cards
function Off({ art, title, note }: { art: string; title: string; note?: string }) {
  return (
    <div className={s.off}>
      {/* eslint-disable-next-line @next/next/no-img-element -- small fixed picture, already sized */}
      <img src={`/art/home/${art}.webp`} alt="" width={120} height={120} /><h3>{title}</h3>{note && <p>{note}</p>}
    </div>
  );
}

async function Classes({ he }: { he: boolean }) {
  const [{ failed, today }, holiday] = await Promise.all([readToday(), holidayToday()]);
  if (holiday) return <Off art="holiday" title={holiday} note="No classes" />;
  if (failed) return <Failed />;
  if (!today) return <Plain>{he ? "Your classes show here once you are in a class section." : "Your classes show here once you are in a class."}</Plain>;
  if (!today.periods.length) return <Off art="no-classes" title="No classes today" />;
  return <ClassesToday periods={today.periods} now={minutesIST()} />;
}

async function Notices({ c }: { c: Ctx }) {
  const [items, att] = await Promise.all([readNotices(), readAttendance(c.id, c.schoolId, c.he)]);
  const short = att?.short ?? [];
  const alerts = short.length > 2 ? [{ text: `Attendance short in ${short.length} courses`, href: c.attendance }]
    : short.map((x) => ({ text: `Attendance short in ${x}`, href: c.attendance }));
  if (!c.he && att?.pct != null && att.pct < att.minimum) alerts.push({ text: `Attendance below ${att.minimum}%`, href: c.attendance });
  if (!items.length && !alerts.length) return <Plain>No notices yet</Plain>;
  return <NoticesList items={items} alerts={alerts} href={`${D}/announcements`} />;
}

async function Todo({ c }: { c: Ctx }) {
  const all = await readWork(c.id);
  if (!all) return <Failed />;
  const today = todayIST(), open = all.filter((w) => !w.submittedAt).map((w) => ({ id: w.id, title: w.title, subject: w.subject, day: w.due, date: shortDate(w.due) }));
  const due = open.filter((w) => w.day >= today).reverse(), late = open.filter((w) => w.day < today); // soonest due first; latest missed first
  // everything due on one day this week: the day is said once, on the count
  const one = due.length && due.every((w) => w.day === due[0].day) ? due[0].day : null;
  const ahead = one ? Math.round((Date.parse(one) - Date.parse(today)) / 86_400_000) : 99;
  const sameDay = !one ? null : ahead === 0 ? "today" : ahead === 1 ? "tomorrow" : ahead < 7 ? new Date(`${one}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "long", timeZone: "UTC" }) : null;
  return <TodoList due={due} late={late} sameDay={sameDay} href={`${D}/homework`} />;
}

async function Attendance({ c }: { c: Ctx }) {
  const a = await readAttendance(c.id, c.schoolId, c.he);
  if (!a) return <Failed />;
  if (a.pct == null) return <Plain>No attendance marked yet</Plain>;
  const whole = Math.round(a.pct), shown = a.pct < a.minimum && whole >= a.minimum ? a.pct.toFixed(1) : String(whole); // 74.6% is not shown as 75%
  const low = Math.min(a.minimum, ...a.weeks.map((w) => w.pct)), min = low > 50 ? 50 : 0;
  const unit = c.he ? "classes" : "days";
  return (
    <>
      <p className={s.fig}><b>{shown}%</b><span>{a.present} of {a.total} {unit}</span></p>
      {a.weeks.length > 1 && (
        <div className={s.weeks} style={{ "--at": `${((a.minimum - min) / (100 - min)) * 100}%`, "--says": `"${a.minimum}% minimum"` } as React.CSSProperties}>
          {min > 0 && <small>Axis from {min}%</small>}
          <AreaTrend label="Attendance by week" height={186} min={min} max={100} format={(n) => `${Math.round(n)}%`}
            points={a.weeks.map((w) => ({ label: shortDate(w.start), value: w.pct, tip: `Week of ${shortDate(w.start)}: ${w.pct}%, ${w.ok} of ${w.n} ${unit}` }))} />
        </div>
      )}
    </>
  );
}

async function Activity({ c }: { c: Ctx }) {
  const list = await readActivity(c.id, {
    work: c.can(`${D}/homework`) ? `${D}/homework` : null, workName: c.he ? "assignments" : "homework tasks", leave: c.he && c.can(`${D}/leave`) ? `${D}/leave` : null,
    attendance: c.attendance, fees: c.feesOn ? `${D}/fees` : null, results: c.he ? `${D}/results` : null,
  });
  if (!list.length) return <Plain>Nothing yet</Plain>;
  return (
    <ul className={`${s.msgs} ${s.acts}`}>
      {list.map((a) => (
        <li key={a.key}>
          <Link prefetch={false} href={a.href} className={s.msg}>
            <SignMark sign={a.sign} word={a.word} /><span title={a.text}>{a.text}</span><time dateTime={a.date}>{shortDate(a.date)}</time>
            <span className={s.rd} aria-hidden><Icon name="chevron-right" size={13} /></span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

async function Calendar({ c }: { c: Ctx }) {
  const { failed, days } = await calendarDays(c.id, c.can(`${D}/homework`) ? (c.he ? "assignments" : "homework tasks") : null, c.can(`${D}/tests`));
  if (failed) return <Failed />;
  return <Month days={days} today={todayIST()} back={MONTHS_BACK} ahead={MONTHS_AHEAD} />;
}

async function Sgpa({ id }: { id: number }) {
  const sems = await readSgpa(id);
  if (!sems) return <Failed />;
  if (!sems.length) return <Plain>No results published yet</Plain>;
  const last = sems[sems.length - 1], was = sems[sems.length - 2];
  return (
    <>
      <p className={s.fig}><b>{last.sgpa.toFixed(1)}</b>{was && <Change by={Math.round((last.sgpa - was.sgpa) * 10) / 10} from={was.name.toLowerCase()} />}</p>
      <Columns label="SGPA by semester" values height={200} format={(n) => (Number.isInteger(n) ? String(n) : n.toFixed(1))}
        items={sems.map((x, i) => ({ key: String(i), label: x.name, value: x.sgpa, tip: `${x.name}: SGPA ${x.sgpa.toFixed(2)}` }))} />
    </>
  );
}

// Schools have no SGPA: the latest exam's marks by subject, as on My progress.
async function SchoolMarks({ id }: { id: number }) {
  const x = await readSchoolYear(id);
  if (!x.marks.length || x.avg == null) return <Plain>No results published yet</Plain>;
  return (
    <>
      <p className={s.fig}><b>{x.avg}%</b>{x.prevAvg != null && x.prevExam && <Change by={x.avg - x.prevAvg} from={x.prevExam} />}<span>{x.exam}</span></p>
      <Columns label={`Marks in ${x.exam}`} values height={200} format={(n) => `${Math.round(n)}%`}
        items={x.marks.map((m) => ({ key: m.key, label: x.marks.length > 8 ? m.code : m.subject, value: m.pct, tip: `${m.subject}: ${m.pct}%` }))} />
    </>
  );
}
