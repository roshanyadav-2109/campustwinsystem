// The teacher's Home (class and subject teachers, schools and colleges), on the patterns of the student's Overview: today's
// classes with Take attendance, and the work waiting, come first; then the class teacher's own class, the other classes, care
// plans, leave, notices and events. The reads are the ones this page always had; every block fills in on its own.
import { attendanceMinimum } from "@/lib/data/attendance-minimum";
import { EmptyState, type ArtName } from "@/components/ui/empty";
import { Suspense, cache } from "react";
import Link from "@/components/ui/hover-link";
import { type Session } from "@/lib/session";
import { getT } from "@/i18n/server";
import { createClient } from "@/lib/supabase/server";
import { getStaffScope, type SectionMeta } from "@/lib/data/scope";
import { getSectionAttendanceRange } from "@/lib/data/attendance";
import { getClassCarePlans } from "@/lib/data/medical";
import { exam } from "@/lib/exam-db";
import { roleCanOpen } from "@/lib/access";
import { isScopedLead } from "@/lib/roles";
import { DepartmentPanel } from "@/components/dashboards/department-panel";
import { getFacultyDay } from "@/components/dashboards/higher-ed/data";
import { CarePlansTable } from "@/components/medical/care-plans-table";
import { currentOrNext, type MyDay } from "@/components/dashboards/home-panels";
import { onPhone } from "@/phone/on-phone";
import { TeacherPhoneHome } from "@/phone/home/teacher";
import { minutesIST, readEvents, readNotices, shortDate, todayIST } from "@/components/dashboards/student/home-data";
import { NoticesList } from "@/components/dashboards/student/notices-list";
import { AreaTrend, Btn, Card, Columns, Track, fmtPct } from "@/ui/parts";
import { Sign } from "@/ui/kit";
import { Icon } from "@/ui/icon";
import { DateBlocks, WorkBlocks } from "@/ui/blocks";
import { CareBlocks } from "@/components/medical/care-blocks";
import s from "@/components/dashboards/student/home.module.css";
import { FigBlock, FigBlocks } from "@/ui/fig-blocks";
import { PeriodMenu } from "@/ui/period-menu";
import { readPeriod } from "@/lib/period-server";
import { isOneDay } from "@/lib/periods";
type Span = Awaited<ReturnType<typeof readPeriod>>;
import tb from "@/components/teacher/teacher.module.css";

const D = "/dashboard";
const num = (n: number) => Number(n).toLocaleString("en-IN");
const greeting = () => { const m = minutesIST(); return m < 720 ? "Good morning" : m < 1020 ? "Good afternoon" : "Good evening"; };
const callName = (full: string) => { const first = full.trim().split(/\s+/)[0] ?? ""; return first.replace(/\./g, "").length > 2 ? first : full.trim(); };

type ClassSummary = { label: string; size: number; marked: boolean; absent: string[]; leave_pending: number; at_risk: number; fee_defaulters: number; birthdays: { name: string; on: string }[] };

// ---------------------------------------------------------------- reads (one each per request)
const myDay = cache(async () => {
  const supabase = await createClient();
  const { data } = await supabase.rpc("teacher_my_day" as never);
  return (data as MyDay | null) ?? null;
});
const classSummary = cache(async (sectionId: number) => {
  const supabase = await createClient();
  const { data } = await supabase.rpc("class_summary" as never, { p_section: sectionId } as never);
  return (data as ClassSummary | null) ?? null;
});
// Students of the class below the minimum attendance this year (whole-day attendance, holidays not counted).
export const belowMinimum = cache(async (sectionId: number, yearId: number) => {
  const supabase = await createClient();
  const { data: y } = await supabase.from("academic_year").select("start_date").eq("id", yearId).maybeSingle();
  const start = (y as { start_date: string | null } | null)?.start_date;
  if (!start) return null;
  const [rows, min] = await Promise.all([getSectionAttendanceRange(sectionId, start, todayIST(), yearId), attendanceMinimum()]);
  return rows.filter((r) => r.total > 0 && (r.pct ?? 0) < min).length;
});
// The class's present share on each of its last 30 marked days (migration 0825; empty until it is applied).
export const classDaily = cache(async (sectionId: number, nDays = 30) => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("section_attendance_daily" as never, { p_section: sectionId, p_days: nDays } as never);
  if (error || !Array.isArray(data)) return [];
  return (data as { on_date: string; present: number; total: number }[]).map((r) => {
    const present = Number(r.present), total = Number(r.total);
    return { date: r.on_date, present, total, pct: total ? Math.round((present / total) * 1000) / 10 : 0 };
  });
});
// Marks by band this year, all subjects (the same view the Progress page reads).
const BANDS = ["A1", "A2", "B1", "B2", "C1", "C2", "D", "E"];
const classBands = cache(async (sectionId: number, yearId: number) => {
  const supabase = await createClient();
  const { data } = await exam(supabase).from("v_section_distribution").select("band, n").eq("section_id", sectionId).eq("academic_year_id", yearId);
  const agg = new Map<string, number>();
  for (const r of (data ?? []) as { band: string | null; n: number | null }[]) if (r.band) agg.set(r.band, (agg.get(r.band) ?? 0) + Number(r.n ?? 0));
  return BANDS.map((b) => ({ band: b, n: agg.get(b) ?? 0 }));
});

// ---------------------------------------------------------------- page
// lead: parts for a position held as well (a college position's panels, mentees). They follow the teacher's own day.
export async function TeacherDashboard({ session, lead }: { session: Session; lead?: React.ReactNode }) {
  if (await onPhone()) return <TeacherPhoneHome session={session} extra={lead} />;
  const { t } = await getT(session.school.edition);
  const scope = await getStaffScope();
  const higherEd = !!session.school.higherEd;
  const myClass = scope.sectionMeta.find((m) => m.isClassTeacher) ?? null;
  const attSpan = await readPeriod("class-att");
  const headLeads = higherEd && isScopedLead(session);
  const others = scope.sectionMeta.filter((m) => !m.isClassTeacher);
  const can = (href: string) => roleCanOpen(session.navRole, href, session.school.modules, session.school.edition, session.accessTypes);
  // schools: the class teacher marks the day; colleges and universities: every lecture is marked by its teacher
  const take = higherEd ? (can(`${D}/lectures`) ? `${D}/lectures` : null) : myClass ? `${D}/attendance?section=${myClass.id}` : null;
  const links = ([
    ["Attendance", "attendance", higherEd ? `${D}/lectures` : `${D}/attendance`], ["Marks", "grade-card", `${D}/marks`], ["Progress", "results", `${D}/progress`],
    [higherEd ? "Assignments" : "Homework", "assignments", `${D}/homework`], ["Schedule", "exam-timetable", `${D}/schedule`], ["Online tests", "test", `${D}/tests`],
  ] as const).filter(([, , href]) => can(href));

  return (
    <div className={s.home}>
      <header className={s.head}>
        <h1>{greeting()}{session.fullName ? `, ${callName(session.fullName)}` : ""}</h1>
        {can(`${D}/announcements`) && <Btn href={`${D}/announcements#new-notice`}>{t("dashboard.ctaPostNotice")}</Btn>}
        <span className={take ? "max-lg:hidden" : undefined}><Btn kind={take ? "secondary" : "primary"} icon="exams" href={`${D}/marks`}>{t("dashboard.ctaEnterMarks")}</Btn></span>
        {take && <Btn kind="primary" icon="attendance" href={take}>Take attendance</Btn>}
      </header>
      <nav aria-label="Quick links" className={s.quick}>
        <ul>{links.map(([label, art, href]) => (
          <li key={label}><Link prefetch={false} href={href}>
            {/* eslint-disable-next-line @next/next/no-img-element -- small fixed pictures, already sized */}
            <img src={`/art/home/${art}.webp`} alt="" width={60} height={60} /><span>{label}</span>
          </Link></li>
        ))}</ul>
      </nav>

      {/* a head of department at a college: the department leads the page, as before */}
      {headLeads && lead}
      <div className={`${s.grid} mb-4`}>
        <Tile title={higherEd ? "Lectures today" : "Classes today"} href={`${D}/schedule`} size="c7"><Today sections={scope.sectionMeta} higherEd={higherEd} canTake={!!take} /></Tile>
        <Tile title="To do" size="c5"><ToDo myClass={myClass} higherEd={higherEd} yearId={scope.currentYearId} /></Tile>
        {/* the class teacher's own class: the trend across the page; today's facts sit in To do (owner, 26 Dec 2026) */}
        {myClass && <Tile title={`${myClass.label} attendance`} href={`${D}/attendance?section=${myClass.id}`} size="" right={<PeriodMenu card="class-att" value={attSpan.key} />}><ClassAttendance section={myClass} yearId={scope.currentYearId} span={attSpan} /></Tile>}
      </div>

      {!headLeads && lead}
      {isScopedLead(session) && !higherEd && <DepartmentPanel session={session} />}

      {others.length > 0 && <OtherClasses title={higherEd ? "Sections you teach" : "Other classes you teach"} sections={others} yr={scope.currentYearId ?? ""} higherEd={higherEd} />}
      {higherEd && <Suspense fallback={null}><Duties /></Suspense>}
      {myClass && !higherEd && <Suspense fallback={null}><CarePlans /></Suspense>}

      <div className={s.grid}>
        {myClass && <Tile title={`${myClass.label} marks by grade`} href={`${D}/progress?section=${myClass.id}&year=${scope.currentYearId ?? ""}`} size={higherEd ? "" : "c7"}><Bands section={myClass} yearId={scope.currentYearId} /></Tile>}
        {!higherEd && <Tile title="My leave" size={myClass ? "c5" : ""}><Leave /></Tile>}
        <Tile title="Notices" href={`${D}/announcements`} size="c7"><Notices /></Tile>
        <Tile title="Coming up" href={`${D}/calendar`} size="c5"><Events /></Tile>
      </div>
    </div>
  );
}

function Tile({ title, href, size, right, children }: { title: string; href?: string; size: "c7" | "c5" | ""; right?: React.ReactNode; children: React.ReactNode }) {
  return (
    <Card title={title} href={href} right={right} className={`${s.tile} ${size ? s[size] : ""}`}>
      <Suspense fallback={<div className="h-40"><span className="sr-only">Loading</span></div>}>{children}</Suspense>
    </Card>
  );
}
const Plain = ({ children, art = "nothing-yet" }: { children: React.ReactNode; art?: ArtName }) => <EmptyState size={150} art={art} title={children} />;

// ---------------------------------------------------------------- today
// One line per class: the time, what and where. At a college each lecture not marked yet has its own Take attendance, which
// opens with that class, course and period already chosen.
export type Line = { key: string; period: number; label: string; start: string | null; end: string | null; subject: string | null; section?: string; room?: string | null; cover?: boolean; marked?: boolean };
/** Today's classes in order, substitutions with them; null when there is no timetable. */
export async function dayLines(higherEd: boolean): Promise<Line[] | null> {
  const [d, f] = await Promise.all([myDay(), higherEd ? getFacultyDay() : null]);
  if (!d && !f) return null;
  const time = new Map((d?.periods ?? []).map((p) => [p.period, p]));
  const own: Line[] = f
    ? f.lectures.map((l) => ({ ...l, key: `l${l.period}${l.section}`, label: `Period ${l.period}`, start: time.get(l.period)?.start ?? null, end: time.get(l.period)?.end ?? null }))
    : (d?.periods ?? []).map((p) => ({ ...p, key: `p${p.period}${p.section ?? ""}` }));
  const cover: Line[] = (d?.substitutions ?? []).map((p) => ({ ...p, key: `c${p.period}${p.section ?? ""}`, cover: true }));
  return [...own, ...cover].sort((a, b) => a.period - b.period);
}
async function Today({ sections, higherEd, canTake }: { sections: SectionMeta[]; higherEd: boolean; canTake: boolean }) {
  const all = await dayLines(higherEd);
  if (!all) return <Plain art="no-timetable">No timetable yet</Plain>;
  if (!all.length) return <Plain art="no-classes-today">{higherEd ? "No lectures today" : "No classes today"}</Plain>;
  const { now, next } = currentOrNext(all.map((p) => ({ period: p.period, label: p.label, start: p.start, end: p.end, subject: p.subject })));
  // the day as blocks in order (owner, 31 Dec 2026): time, class, room. The subject only where the teacher has more than one
  const nowMin = minutesIST();
  const mins = (t: string | null) => (t ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)) : null);
  const many = new Set(all.map((p) => p.subject).filter(Boolean)).size > 1;
  return (
    <ol className="ct-hours">
      {all.map((p) => {
        const meta = sections.find((m) => m.label === p.section), subject = meta?.subjects.find((x) => x.name === p.subject);
        const word = now?.period === p.period ? "Now" : next?.period === p.period ? "Next" : null;
        const end = mins(p.end), done = word !== "Now" && end != null && end <= nowMin;
        const chips = [many && p.section ? p.subject : null, p.room, p.cover ? "Cover" : null].filter(Boolean);
        return (
          <li key={p.key} data-state={word === "Now" ? "now" : done ? "done" : "next"} title={[p.section, p.subject, p.room].filter(Boolean).join(", ")}>
            <time>{p.start ? `${p.start}${p.end ? ` to ${p.end}` : ""}` : p.label}</time>
            <b>{p.section ?? p.subject ?? "Free"}</b>
            {(chips.length > 0 || word) && <span className="ct-chips">{word && !p.marked && <span className={word === "Now" ? "is-now" : undefined}>{word}</span>}{chips.map((x) => <span key={x}>{x}</span>)}</span>}
            {p.marked ? <span className="ct-hours-sign"><Sign kind="ok" size={18} /><span className="sr-only">Attendance marked</span></span> : null}
            {p.marked === false && canTake && meta && <Btn kind="primary" size={28} href={`${D}/lectures?section=${meta.id}${subject ? `&subject=${subject.id}` : ""}&period=${p.period}`}>Take attendance</Btn>}
          </li>
        );
      })}
    </ol>
  );
}

// ---------------------------------------------------------------- to do
export async function todoItems({ myClass, higherEd, yearId }: { myClass: SectionMeta | null; higherEd: boolean; yearId: number | null }) {
  const [d, f, c] = await Promise.all([myDay(), higherEd ? getFacultyDay() : null, myClass ? classSummary(myClass.id) : null]);
  const items: { key: string; label: string; word: string; href: string }[] = [];
  const add = (key: string, label: string, n: number | undefined, href: string) => { if (n) items.push({ key, label, word: num(n), href }); };
  if (c && !c.marked && !higherEd) items.push({ key: "att", label: `${c.label} attendance`, word: "Not marked", href: `${D}/attendance?section=${myClass!.id}` });
  // one line for an exam, however many classes it has; a sheet sent back keeps its own line
  const exams = Map.groupBy((d?.marks ?? []).filter((m) => m.approval !== "returned"), (m) => m.name);
  for (const m of (d?.marks ?? []).filter((x) => x.approval === "returned")) items.push({ key: `m${m.id}`, label: `${m.name}, ${m.subject}, ${m.section}`, word: "Returned", href: `${D}/marks?assessment=${m.id}` });
  for (const [name, list] of exams) items.push(list.length === 1
    ? { key: `m${list[0].id}`, label: `${name}, ${list[0].subject}, ${list[0].section}`, word: `${num(list[0].missing)} marks`, href: `${D}/marks?assessment=${list[0].id}` }
    : { key: `e${name}`, label: name, word: `${num(list.reduce((n, m) => n + m.missing, 0))} marks`, href: `${D}/marks` });
  add("hw", higherEd ? "Assignments to check" : "Homework to check", d?.to_check, `${D}/homework`);
  add("scripts", "Answer scripts to mark", f?.scripts_pending, `${D}/scripts`);
  add("board", "Student questions to answer", f?.board_unanswered, `${D}/discuss`);
  add("leave", "Leave to decide", c?.leave_pending, `${D}/leave`);
  add("risk", "Students at risk", c?.at_risk, `${D}/progress?section=${myClass?.id ?? ""}&year=${yearId ?? ""}`);
  if (c?.fee_defaulters) items.push({ key: "fees", label: `${c.label} students with fees overdue`, word: num(c.fee_defaulters), href: `${D}/students?section=${myClass!.id}` });
  return items;
}
async function ToDo({ myClass, higherEd, yearId }: { myClass: SectionMeta | null; higherEd: boolean; yearId: number | null }) {
  const items = await todoItems({ myClass, higherEd, yearId });
  if (!items.length) return <Plain art="all-done">All caught up</Plain>;
  const exams = items.filter((i) => i.word.endsWith(" marks")).length; // one exam needs no name
  return <WorkBlocks items={items.map((i) => ({ key: i.key, label: exams === 1 && i.word.endsWith(" marks") ? `Marks to enter, ${i.label}` : i.label, n: i.word.replace(/ marks$/, ""), href: i.href, bad: i.word === "Returned" }))} />;
}

// ---------------------------------------------------------------- the class teacher's own class
async function ClassAttendance({ section, yearId, span }: { section: SectionMeta; yearId: number | null; span: Span }) {
  const one = isOneDay(span);
  const [all, low, min] = await Promise.all([classDaily(section.id, one ? 2 : span.days), yearId ? belowMinimum(section.id, yearId) : null, attendanceMinimum()]);
  const days = one ? all.filter((x) => x.date === span.from) : all;
  const present = days.reduce((a, x) => a + x.present, 0), total = days.reduce((a, x) => a + x.total, 0);
  if (!total) return <Plain art="attendance-not-marked">{one ? `Not marked ${span.label.toLowerCase()}` : "No attendance yet"}</Plain>;
  if (one) return <FigBlocks><FigBlock label="Present" value={`${num(present)} /${num(total)}`} />{!!low && <FigBlock label={`Below ${min}% this year`} value={num(low)} bad><small>{low === 1 ? "student" : "students"}</small></FigBlock>}</FigBlocks>;
  return (
    <>
      <FigBlocks>
        <FigBlock label="Present" value={fmtPct(Math.round((present / total) * 1000) / 10)} />
        {!!low && <FigBlock label={`Below ${min}% this year`} value={num(low)} bad><small>{low === 1 ? "student" : "students"}</small></FigBlock>}
      </FigBlocks>
      <AreaTrend label={`${section.label} present each day`} height={150} min={days.some((x) => x.pct < 50) ? 0 : 50} max={100} format={(n) => `${Math.round(n)}%`}
        points={days.map((x) => ({ label: shortDate(x.date), value: x.pct, tip: `${shortDate(x.date)}: ${num(x.present)}/${num(x.total)}` }))} />
    </>
  );
}
async function Bands({ section, yearId }: { section: SectionMeta; yearId: number | null }) {
  const bands = yearId ? await classBands(section.id, yearId) : [];
  if (!bands.some((b) => b.n)) return <Plain art="no-marks">No marks yet</Plain>;
  return <Columns label={`${section.label} marks by grade`} values height={170} items={bands.map((b) => ({ key: b.band, label: b.band, value: b.n }))} />;
}

// ---------------------------------------------------------------- the other classes, duties, care plans: tables on the page
export function OtherClasses({ title, sections, yr, higherEd }: { title: string; sections: SectionMeta[]; yr: number | string; higherEd: boolean }) {
  // one card per class (owner, 26 Dec 2026: the table looked bad); past 8, the rest open under "Show all"
  const card = (m: SectionMeta) => (
    <li key={m.id} className="ct-classcard">
      <b>{m.label}</b>
      <span title={m.subjects.map((x) => x.name).join(", ")}>{m.subjects.map((x) => x.name).join(", ") || (higherEd ? "No courses" : "No subjects")}</span>
      <p>
        <Link prefetch={false} href={`${D}/marks?section=${m.id}`}><Icon name="exam" size={17} />Marks</Link>
        <Link prefetch={false} href={`${D}/progress?section=${m.id}&year=${yr}${m.subjects[0] ? `&subject=${m.subjects[0].id}` : ""}`}><Icon name="chart-bar" size={17} />Progress</Link>
      </p>
    </li>
  );
  const first = sections.slice(0, 8), rest = sections.slice(8);
  return (
    <section className="relative mb-8">
      <h2 className="ct-h2 mb-3">{title}</h2>
      <ul className="ct-classcards">{first.map(card)}</ul>
      {rest.length > 0 && (
        <details className="ct-bl-more ct-classcards-more">
          <summary>Show all</summary>
          <ul className="ct-classcards">{rest.map(card)}</ul>
        </details>
      )}
    </section>
  );
}
export async function Duties() {
  const supabase = await createClient();
  const { data } = await supabase.rpc("my_duties" as never);
  const rows = (data ?? []) as unknown as { session_name: string; exam_date: string; starts_at: string; room: string; candidates: number }[];
  if (!rows.length) return null;
  return (
    <section className="mb-8">
      <div className="mb-3 flex items-center gap-3"><h2 className="ct-h2 mr-auto">Your invigilation duties</h2><Btn size={28} href={`${D}/invigilation`}>Open rosters</Btn></div>
      <table className={`w-full text-left ${tb.table}`}>
        <thead><tr><th>Date</th><th>Time</th><th>Room</th><th className="max-lg:hidden">Exam</th><th className="max-lg:hidden">Students</th></tr></thead>
        <tbody>{rows.slice(0, 8).map((r, i) => (
          <tr key={i}><th scope="row" className="font-normal">{shortDate(r.exam_date)}</th><td className="tabular-nums">{r.starts_at.slice(0, 5)}</td><td>{r.room}</td><td className="max-lg:hidden">{r.session_name}</td><td className="tabular-nums max-lg:hidden">{r.candidates}</td></tr>
        ))}</tbody>
      </table>
    </section>
  );
}
// Only the emergency care plans of the class teacher's own class (0260). No medical history.
export async function CarePlans({ bare }: { bare?: boolean } = {}) {
  const rows = await getClassCarePlans();
  if (!rows.length) return null;
  // pictures and gender come from the student record (the care-plan list does not carry them)
  const supabase = await createClient();
  const { data: who } = await supabase.from("student").select("id, photo_path, gender").in("id", rows.map((r) => r.student_id));
  const pic = new Map(((who ?? []) as { id: number; photo_path: string | null; gender: string | null }[]).map((w) => [w.id, w]));
  const list = rows.map((r) => ({
    id: r.student_id, name: r.student_name, photo: pic.get(r.student_id)?.photo_path ?? null, gender: pic.get(r.student_id)?.gender ?? null,
    plans: r.plans.map((p) => ({ name: p.name, instruction: p.instruction ?? null })), allergies: r.allergies ?? null, blood: r.blood_group ?? null,
  }));
  if (bare) return <CarePlansTable tableClass={tb.table} rows={list} />;
  return <section className="mb-8"><h2 className="ct-h2 mb-3">Care plans</h2><CareBlocks rows={list} /></section>;
}

// ---------------------------------------------------------------- leave, notices, events
async function Leave() {
  const leave = (await myDay())?.leave ?? [];
  return (
    <div className="flex flex-col gap-4">
      {leave.length ? <ul className="ct-left">{leave.filter((l) => l.paid || l.taken > 0).map((l) => (
        <li key={l.name}><b>{num(l.paid ? l.left : l.taken)}</b><small>{l.paid ? `/${num(l.allowed)} left` : "taken"}</small><span>{l.name}</span>{l.paid && l.allowed > 0 && <Track pct={(l.left / l.allowed) * 100} />}</li>
      ))}<li className="is-add"><Link href={`${D}/hr`}><Icon name="plus" size={20} />Apply for leave</Link></li></ul> : <Plain>No leave types</Plain>}
      {!leave.length && <div><Btn icon="calendar-minus" href={`${D}/hr`}>Apply for leave</Btn></div>}
    </div>
  );
}
async function Notices() {
  const items = await readNotices();
  return items.length ? <NoticesList items={items} alerts={[]} href={`${D}/announcements`} /> : <Plain art="no-notices">No new notices</Plain>;
}
async function Events() {
  const today = todayIST(), rows = (await readEvents())?.filter((e) => e.to >= today).slice(0, 4);
  if (!rows) return <Plain>Couldn&apos;t load this. Refresh to try again.</Plain>;
  if (!rows.length) return <Plain>Nothing planned</Plain>;
  return <DateBlocks rows={rows} />;
}
