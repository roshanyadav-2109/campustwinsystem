// The teacher's Home (class and subject teachers, schools and colleges), on the patterns of the student's Overview: today's
// classes with Take attendance, and the work waiting, come first; then the class teacher's own class, the other classes, care
// plans, leave, notices and events. The reads are the ones this page always had; every block fills in on its own.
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
import { EmergencyCardButton } from "@/components/medical/emergency-card";
import { currentOrNext, type MyDay } from "@/components/dashboards/home-panels";
import { minutesIST, readEvents, readNotices, shortDate, todayIST } from "@/components/dashboards/student/home-data";
import { NoticesList } from "@/components/dashboards/student/notices-list";
import { AreaTrend, Btn, Card, Chip, Columns, Track, fmtPct } from "@/ui/parts";
import { Sign } from "@/ui/kit";
import { Icon } from "@/ui/icon";
import s from "@/components/dashboards/student/home.module.css";
import { FigBlock, FigBlocks } from "@/ui/fig-blocks";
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
// Students of the class below 75% this year (whole-day attendance, holidays not counted).
const below75 = cache(async (sectionId: number, yearId: number) => {
  const supabase = await createClient();
  const { data: y } = await supabase.from("academic_year").select("start_date").eq("id", yearId).maybeSingle();
  const start = (y as { start_date: string | null } | null)?.start_date;
  if (!start) return null;
  const rows = await getSectionAttendanceRange(sectionId, start, todayIST(), yearId);
  return rows.filter((r) => r.total > 0 && (r.pct ?? 0) < 75).length;
});
// The class's present share on each of its last 30 marked days (migration 0825; empty until it is applied).
const classDaily = cache(async (sectionId: number) => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("section_attendance_daily" as never, { p_section: sectionId, p_days: 30 } as never);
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
  const { t } = await getT(session.school.edition);
  const scope = await getStaffScope();
  const higherEd = !!session.school.higherEd;
  const myClass = scope.sectionMeta.find((m) => m.isClassTeacher) ?? null;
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
        <Btn kind={take ? "secondary" : "primary"} icon="exams" href={`${D}/marks`}>{t("dashboard.ctaEnterMarks")}</Btn>
        {take && <Btn kind="primary" icon="attendance" href={take}>Take attendance</Btn>}
      </header>
      <nav aria-label="Quick links" className={s.quick}>
        <ul>{links.map(([label, art, href]) => (
          <li key={label}><Link prefetch={false} href={href}>
            {/* eslint-disable-next-line @next/next/no-img-element -- small fixed pictures, already sized */}
            <img src={`/art/home/${art}.webp`} alt="" width={46} height={46} /><span>{label}</span>
          </Link></li>
        ))}</ul>
      </nav>

      {/* a head of department at a college: the department leads the page, as before */}
      {headLeads && lead}
      <div className={`${s.grid} mb-4`}>
        <Tile title={higherEd ? "Lectures today" : "Classes today"} href={`${D}/schedule`} size="c7"><Today sections={scope.sectionMeta} higherEd={higherEd} canTake={!!take} /></Tile>
        <Tile title="To do" size="c5"><ToDo myClass={myClass} higherEd={higherEd} yearId={scope.currentYearId} /></Tile>
        {myClass && <Tile title={`${myClass.label} attendance`} href={`${D}/attendance?section=${myClass.id}`} size="c7"><ClassAttendance section={myClass} yearId={scope.currentYearId} /></Tile>}
        {myClass && <Tile title={`${myClass.label} today`} size="c5"><ClassToday section={myClass} /></Tile>}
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

function Tile({ title, href, size, children }: { title: string; href?: string; size: "c7" | "c5" | ""; children: React.ReactNode }) {
  return (
    <Card title={title} href={href} className={`${s.tile} ${size ? s[size] : ""}`}>
      <Suspense fallback={<div className="h-40"><span className="sr-only">Loading</span></div>}>{children}</Suspense>
    </Card>
  );
}
const Plain = ({ children, art = "nothing-yet" }: { children: React.ReactNode; art?: ArtName }) => <EmptyState size={96} art={art} title={children} />;
const Go = () => <span className={s.rd} aria-hidden><Icon name="chevron-right" size={13} /></span>;

// ---------------------------------------------------------------- today
// One line per class: the time, what and where. At a college each lecture not marked yet has its own Take attendance, which
// opens with that class, course and period already chosen.
async function Today({ sections, higherEd, canTake }: { sections: SectionMeta[]; higherEd: boolean; canTake: boolean }) {
  const [d, f] = await Promise.all([myDay(), higherEd ? getFacultyDay() : null]);
  if (!d && !f) return <Plain art="no-timetable">No timetable yet</Plain>;
  type Line = { key: string; period: number; label: string; start: string | null; end: string | null; subject: string | null; section?: string; room?: string | null; cover?: boolean; marked?: boolean };
  const time = new Map((d?.periods ?? []).map((p) => [p.period, p]));
  const own: Line[] = f
    ? f.lectures.map((l) => ({ ...l, key: `l${l.period}${l.section}`, label: `Period ${l.period}`, start: time.get(l.period)?.start ?? null, end: time.get(l.period)?.end ?? null }))
    : (d?.periods ?? []).map((p) => ({ ...p, key: `p${p.period}${p.section ?? ""}` }));
  const cover: Line[] = (d?.substitutions ?? []).map((p) => ({ ...p, key: `c${p.period}${p.section ?? ""}`, cover: true }));
  const all = [...own, ...cover].sort((a, b) => a.period - b.period);
  if (!all.length) return <Plain art="no-classes-today">{higherEd ? "No lectures today" : "No classes today"}</Plain>;
  const { now, next } = currentOrNext(all.map((p) => ({ period: p.period, label: p.label, start: p.start, end: p.end, subject: p.subject })));
  return (
    <ul className={s.list}>
      {all.map((p) => {
        const meta = sections.find((m) => m.label === p.section), subject = meta?.subjects.find((x) => x.name === p.subject);
        const word = now?.period === p.period ? "Now" : next?.period === p.period ? "Next" : null;
        return (
          <li key={p.key} className={`flex min-h-[52px] items-center gap-4 rounded-[5px] px-3 py-1.5 ${word === "Now" ? "bg-[var(--k-on)]" : ""}`}>
            <span className="w-28 flex-none whitespace-nowrap tabular-nums">{p.start ? `${p.start}${p.end ? ` to ${p.end}` : ""}` : p.label}</span>
            <span className="min-w-0 flex-1">
              <span className="font-semibold">{p.subject ?? "Free period"}</span>
              {(p.section || p.room) && <span className="block">{p.section}{p.room ? `, ${p.room}` : ""}</span>}
            </span>
            {p.cover && <Chip>Cover</Chip>}
            {word && <span className="font-semibold">{word}</span>}
            {p.marked != null && (p.marked
              ? <span className="flex items-center gap-1.5"><Sign kind="ok" size={18} />Marked</span>
              : canTake && meta && <Btn size={28} href={`${D}/lectures?section=${meta.id}${subject ? `&subject=${subject.id}` : ""}&period=${p.period}`}>Take attendance</Btn>)}
          </li>
        );
      })}
    </ul>
  );
}

// ---------------------------------------------------------------- to do
async function ToDo({ myClass, higherEd, yearId }: { myClass: SectionMeta | null; higherEd: boolean; yearId: number | null }) {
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
  if (!items.length) return <Plain art="all-done">All caught up</Plain>;
  return (
    <ul className={s.list}>{items.map((i) => (
      <li key={i.key}><Link prefetch={false} href={i.href} className={s.row}><span title={i.label}>{i.label}</span><em className="font-semibold">{i.word}</em><Go /></Link></li>
    ))}</ul>
  );
}

// ---------------------------------------------------------------- the class teacher's own class
async function ClassAttendance({ section, yearId }: { section: SectionMeta; yearId: number | null }) {
  const [days, low] = await Promise.all([classDaily(section.id), yearId ? below75(section.id, yearId) : null]);
  const present = days.reduce((a, x) => a + x.present, 0), total = days.reduce((a, x) => a + x.total, 0);
  if (!total) return <Plain art="attendance-not-marked">No attendance marked yet</Plain>;
  return (
    <>
      <FigBlocks>
        <FigBlock label={`Present, last ${days.length} days`} value={fmtPct(Math.round((present / total) * 1000) / 10)} />
        {!!low && <FigBlock label="Below 75% this year" value={num(low)} bad><small>{low === 1 ? "student" : "students"}</small></FigBlock>}
      </FigBlocks>
      <AreaTrend label={`${section.label} present each day`} height={150} cap={100} format={(n) => `${Math.round(n)}%`}
        points={days.map((x) => ({ label: shortDate(x.date), value: x.pct, tip: `${shortDate(x.date)}: ${num(x.present)}/${num(x.total)}` }))} />
    </>
  );
}
async function ClassToday({ section }: { section: SectionMeta }) {
  const c = await classSummary(section.id);
  if (!c) return <Plain>Nothing to show</Plain>;
  // the same rows as To do (label left, figure right), not a boxed table (owner, 26 Dec 2026)
  const rows: { key: string; label: string; word: string; href?: string }[] = [
    { key: "present", label: "Present", word: c.marked ? `${num(Math.max(0, c.size - c.absent.length))} /${num(c.size)}` : "Not marked", href: `${D}/attendance?section=${section.id}` },
  ];
  if (c.marked) rows.push({ key: "absent", label: "Absent", word: c.absent.length ? c.absent.join(", ") : "Nobody" });
  if (c.fee_defaulters) rows.push({ key: "fees", label: "Fees overdue", word: `${num(c.fee_defaulters)} ${c.fee_defaulters === 1 ? "student" : "students"}` });
  if (c.birthdays.length) rows.push({ key: "bday", label: "Birthdays", word: c.birthdays.map((b) => `${b.name}, ${shortDate(b.on)}`).join("; ") });
  return (
    <ul className={s.list}>{rows.map((r) => (
      <li key={r.key}>{r.href
        ? <Link prefetch={false} href={r.href} className={s.row}><span>{r.label}</span><em className="font-semibold" title={r.word}>{r.word}</em><Go /></Link>
        : <div className={s.row}><span>{r.label}</span><em className="font-semibold" title={r.word}>{r.word}</em></div>}
      </li>
    ))}</ul>
  );
}
async function Bands({ section, yearId }: { section: SectionMeta; yearId: number | null }) {
  const bands = yearId ? await classBands(section.id, yearId) : [];
  if (!bands.some((b) => b.n)) return <Plain art="no-marks">No marks yet</Plain>;
  return <Columns label={`${section.label} marks by grade`} values height={170} items={bands.map((b) => ({ key: b.band, label: b.band, value: b.n }))} />;
}

// ---------------------------------------------------------------- the other classes, duties, care plans: tables on the page
function OtherClasses({ title, sections, yr, higherEd }: { title: string; sections: SectionMeta[]; yr: number | string; higherEd: boolean }) {
  // one card per class (owner, 26 Dec 2026: the table looked bad); past 8, the rest open under "Show all"
  const card = (m: SectionMeta) => (
    <li key={m.id} className="ct-classcard">
      <b>{m.label}</b>
      <span title={m.subjects.map((x) => x.name).join(", ")}>{m.subjects.map((x) => x.name).join(", ") || (higherEd ? "No courses" : "No subjects")}</span>
      <p>
        <Btn kind="primary" size={28} href={`${D}/marks?section=${m.id}`}>Marks</Btn>
        <Btn kind="primary" size={28} href={`${D}/progress?section=${m.id}&year=${yr}${m.subjects[0] ? `&subject=${m.subjects[0].id}` : ""}`}>Progress</Btn>
      </p>
    </li>
  );
  const first = sections.slice(0, 8), rest = sections.slice(8);
  return (
    <section className="mb-8">
      <h2 className="ct-h2 mb-3">{title}</h2>
      <ul className="ct-classcards">{first.map(card)}</ul>
      {rest.length > 0 && (
        <details className="ct-bl-more ct-classcards-more">
          <summary>Show all {sections.length}</summary>
          <ul className="ct-classcards">{rest.map(card)}</ul>
        </details>
      )}
    </section>
  );
}
async function Duties() {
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
async function CarePlans() {
  const rows = await getClassCarePlans();
  if (!rows.length) return null;
  return (
    <section className="mb-8">
      <h2 className="ct-h2 mb-3">Care plans</h2>
      <table className={`w-full text-left ${tb.table}`}>
        <thead><tr><th>Student</th><th>What to do</th><th className="max-lg:hidden">Allergies</th><th className="max-lg:hidden">Blood group</th><th><span className="sr-only">Emergency card</span></th></tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.student_id}>
            <th scope="row" className="font-normal">{r.student_name}</th>
            <td>{r.plans.map((p, i) => <span key={i} className="block"><b className="font-semibold">{p.name}</b>{p.instruction ? `: ${p.instruction}` : ""}</span>)}{r.allergies && <span className="block lg:hidden">Allergies: {r.allergies}</span>}</td>
            <td className="max-lg:hidden">{r.allergies ?? ""}</td><td className="max-lg:hidden">{r.blood_group ?? ""}</td>
            <td><EmergencyCardButton studentId={r.student_id} label="Emergency card" /></td>
          </tr>
        ))}</tbody>
      </table>
    </section>
  );
}

// ---------------------------------------------------------------- leave, notices, events
async function Leave() {
  const leave = (await myDay())?.leave ?? [];
  return (
    <div className="flex flex-col gap-4">
      {leave.length ? <ul className="flex flex-col gap-3">{leave.map((l) => (
        <li key={l.name}>
          <span className="flex justify-between gap-3"><span>{l.name}</span><b className="font-semibold">{l.paid ? `${num(l.left)}/${num(l.allowed)} left` : `${num(l.taken)} taken`}</b></span>
          {l.paid && l.allowed > 0 && <Track pct={(l.left / l.allowed) * 100} className="mt-1.5" />}
        </li>
      ))}</ul> : <Plain>No leave types</Plain>}
      <div><Btn icon="calendar-minus" href={`${D}/hr`}>Apply for leave</Btn></div>
    </div>
  );
}
async function Notices() {
  const items = await readNotices();
  return items.length ? <NoticesList items={items} alerts={[]} href={`${D}/announcements`} /> : <Plain art="no-notices">No notices yet</Plain>;
}
async function Events() {
  const today = todayIST(), rows = (await readEvents())?.filter((e) => e.to >= today).slice(0, 4);
  if (!rows) return <Plain>This could not be loaded. Reload the page to try again.</Plain>;
  if (!rows.length) return <Plain>Nothing coming up</Plain>;
  return (
    <ul>{rows.map((e, i) => (
      <li key={i} className="flex min-h-[48px] items-center gap-4"><time dateTime={e.from} className="w-16 flex-none font-semibold tabular-nums">{shortDate(e.from)}</time><span className="min-w-0 flex-1">{e.title}</span><span className="capitalize">{e.type.replace(/_/g, " ")}</span></li>
    ))}</ul>
  );
}
