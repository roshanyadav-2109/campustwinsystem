// The parent's Overview on a computer (approved patterns, 24 Dec 2026), one child at a time: what needs the parent, then the child's
// attendance, work and results. The cards are the student Overview's own (../student), read for the child; row security keeps a
// parent to their own children. School parents apply for leave and give reasons for absences; college and university parents do not.
import { Suspense } from "react";
import Link from "@/components/ui/hover-link";
import { Btn, inr } from "@/ui/parts";
import { FactsRow, Icon } from "@/ui/kit";
import { AttendanceMark, Sign } from "@/ui/marks";
import { roleCanOpen } from "@/lib/access";
import { acad } from "@/lib/acad-db";
import { chosenChildCookie } from "@/lib/chosen-child-server";
import { getRideSummaries } from "@/lib/data/transport";
import { getCurrentYear, type Session } from "@/lib/session";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { transportOn } from "@/lib/transport-on";
import { getDashT } from "@/i18n/server";
import { TransportCard } from "@/components/transport/transport-card";
import { busLabels } from "@/components/dashboards/family-data";
import type { ChildHome } from "@/components/dashboards/guardian-home";
import { readAttendance, readFees, readNotices, readSchoolYear, readSgpa, readWork, shortDate, todayIST } from "../student/home-data";
import { NoticesList } from "../student/notices-list";
import { UrgentMark } from "../student/signs";
import { arrange, Attendance, Calendar, callName, greeting, NoneLine, QuickNav, SchoolMarks, Sgpa, Tile, Todo, type Block, type Ctx } from "../student/student-home";
import s from "../student/home.module.css";
import { ChildSwitch } from "./child-switch";

const D = "/dashboard";

/** Everything both homes (this one and the phone's, src/phone/home/parent.tsx) need to know about the parent and the chosen child. */
export type ParentPage = Awaited<ReturnType<typeof parentPage>>;
export async function parentPage(session: Session) {
  const supabase = await createClient();
  const [{ data }, wanted] = await Promise.all([supabase.rpc("guardian_home" as never), chosenChildCookie()]);
  const kids = ((data ?? []) as ChildHome[]).filter((k, i, all) => all.findIndex((x) => x.id === k.id) === i); // one per child, even with two guardian links
  const he = !!session.school.higherEd;
  const child = kids.find((k) => k.id === wanted) ?? kids[0];
  const can = (href: string) => roleCanOpen(session.navRole, href, session.school.modules, session.school.edition, session.accessTypes);
  if (!child) return { child: null, he, can } as const;

  // for the default pictures on the child buttons (guardian_home does not return gender)
  const faces = new Map(kids.length > 1 ? ((await supabase.from("student").select("id, gender, photo_path").in("id", kids.map((k) => k.id))).data ?? []).map((r) => [r.id, r] as const) : []);
  const feesOn = !!session.school.modules?.fees && can(`${D}/fees`);
  const to = (path: string) => `${D}/${path}?child=${child.id}`;
  const c: Ctx = { id: child.id, schoolId: session.schoolId, he, can, feesOn, attendance: to("attendance") };
  const [fees, online] = await Promise.all([
    feesOn ? readFees(child.id) : null,
    feesOn ? supabase.rpc("online_payment_available" as never).then((r) => !!((r.data ?? []) as unknown[])[0]) : false,
  ]);
  const due = feesOn ? fees?.due ?? child.fee_due : 0, by = fees ? fees.nextDue : child.fee_next;
  const links: [string, string, string][] = he ? [
    ["Attendance", "attendance", "attendance"], ["Results", "results", "results"], ["Exam timetable", "exam-timetable", "exam-timetable"], ["Pay fees", "pay-fees", "fees"], ["Fee receipt", "fee-receipt", "fees"], ["Certificates", "certificate", "certificates"],
  ] : [
    ["Homework", "assignments", "homework"], ["Attendance", "attendance", "attendance"], ["Progress", "results", "progress"], ["Report card", "grade-card", "report-cards"], ["Exam timetable", "exam-timetable", "exam-timetable"], ["Pay fees", "pay-fees", "fees"], ["Fee receipt", "fee-receipt", "fees"], ["Certificates", "certificate", "certificates"],
  ];
  return {
    child, he, can, c, to, due, by, online,
    kids: kids.map((k) => ({ id: k.id, name: k.name, gender: faces.get(k.id)?.gender, photo: faces.get(k.id)?.photo_path, section: k.section })),
    links: links.filter(([, , p]) => can(`${D}/${p}`)).map(([label, art, p]): [string, string, string] => [label, art, to(p)]),
  } as const;
}

export async function ParentHome({ session }: { session: Session }) {
  const p = await parentPage(session);
  const hello = `${greeting()}${session.fullName ? `, ${callName(session.fullName)}` : ""}`;
  if (!p.child) return <div className={s.home}><header className={s.head}><h1>{hello}</h1></header><p>No child is linked to this account yet. Ask the {p.he ? "institution's" : "school"} office to link them.</p></div>;
  const { child, he, can, c, to, due, by, online, kids, links } = p;
  return (
    <div className={s.home}>
      <header className={s.head}>
        <h1>{hello}</h1>
        {!he && can(`${D}/health`) && <Btn href={to("health")}>Health</Btn>}
        {can(`${D}/new-request`) && <Btn href={`${D}/new-request`}>New request</Btn>}
        {!he && can(`${D}/leave`) && <Btn kind="primary" icon="calendar-minus" href={`${D}/leave`}>Apply leave</Btn>}
        {due > 0 && online && <Btn kind="primary" icon="receipt" href={to("fees")}>Pay fees</Btn>}
      </header>
      <ChildSwitch kids={kids} shown={child.id} />
      <Suspense key={`f${child.id}`} fallback={<div className="h-[62px]" />}><Who child={child} alone={kids.length === 1} he={he} /></Suspense>
      <QuickNav links={links} />
      <Suspense key={`c${child.id}`} fallback={<div className="min-h-[640px]"><span className="sr-only">Loading</span></div>}><Cards c={c} child={child} due={due} by={by} /></Suspense>
      <Suspense key={`b${child.id}`} fallback={null}><Bus id={child.id} /></Suspense>
    </div>
  );
}

// ---------------------------------------------------------------- the child
export async function Who({ child, alone, he }: { child: ChildHome; alone: boolean; he: boolean }) {
  // only the office reads identity records, so this parent's own child is read here (guardian_home returns theirs only)
  const { data } = await createAdminClient().from("student_identity" as never).select("apaar_id").eq("student_id", child.id).maybeSingle();
  const apaar = (data as unknown as { apaar_id: string | null } | null)?.apaar_id;
  const today = child.attendance;
  return <FactsRow facts={[
    ["Child", alone && child.name], [he ? "Section" : "Class", alone && child.section], ["Roll number", child.roll],
    ["Attendance today", today === "present" || today === "absent" ? <AttendanceMark status={today} word /> : today === "late" ? <span className="kc-word"><Sign kind="ok" size={18} />Late</span> : "Not marked yet"],
    [he ? "APAAR or ABC ID" : "APAAR ID", <>
      {apaar ? apaar.replace(/(\d{4})(?=\d)/g, "$1 ") : "Ask the office"}
      <button type="button" popoverTarget="apaar-help" aria-label="What is APAAR ID?" className="ml-2 inline-grid h-6 w-6 cursor-pointer place-items-center rounded-full bg-white align-middle text-[13px] font-semibold">?</button>
      <span id="apaar-help" popover="auto" className="m-auto max-w-[280px] rounded-[8px] bg-white p-4 text-[14px] shadow-[var(--ct-shadow-pop)]">A 12-digit national ID that keeps a student&apos;s school and college records.</span>
    </>],
  ]} />;
}

// ---------------------------------------------------------------- what needs the parent
type Need = { key: string; mark: "bad" | "no" | "plain"; text: string; when?: string; href: string };
/** Days marked absent this year that still have no reason, latest first. Schools ask the parent for one. */
async function unexplained(id: number): Promise<string[]> {
  const year = await getCurrentYear();
  if (!year) return [];
  const { data } = await acad(await createClient()).from("absence_notice").select("on_date").eq("student_id", id).eq("status", "pending").eq("academic_year_id", year.id).order("on_date", { ascending: false }).limit(80);
  return (data ?? []).map((n) => n.on_date);
}

export async function readNeeds(c: Ctx, child: ChildHome, due: number, by: string | null) {
  const work = c.can(`${D}/homework`), today = todayIST();
  const [att, noReason, tasks] = await Promise.all([
    readAttendance(c.id, c.schoolId, c.he).catch(() => null),
    !c.he && c.can(`${D}/leave`) ? unexplained(c.id).catch((): string[] => []) : ([] as string[]),
    work ? readWork(c.id).catch(() => null) : [],
  ]);
  const q = `?child=${c.id}`;
  const open = (tasks ?? []).filter((w) => !w.submittedAt), late = open.filter((w) => w.due < today).length;
  const needs: Need[] = [];
  if (due > 0) { const over = !!by && by.slice(0, 10) < today; needs.push({ key: "fees", mark: over ? "bad" : "plain", text: `Fees due, ${inr(due)}`, when: by ? `${over ? "Overdue since" : "Pay by"} ${shortDate(by)}` : undefined, href: `${D}/fees${q}` }); }
  if (noReason.length) needs.push({ key: "reason", mark: "bad", text: noReason.length === 1 ? "Absent without a reason" : `Absent without a reason on ${noReason.length} days`, when: `${noReason.length > 1 ? "Latest " : ""}${shortDate(noReason[0])}`, href: `${D}/leave` });
  if (child.attendance === "absent" && !noReason.includes(today)) needs.push({ key: "today", mark: "no", text: "Marked absent today", href: c.attendance });
  if (att?.short.length) needs.push({ key: "short", mark: "bad", text: att.short.length === 1 ? `Attendance short in ${att.short[0]}` : `Attendance short in ${att.short.length} subjects`, href: c.attendance });
  if (!c.he && att?.pct != null && att.pct < att.minimum) needs.push({ key: "low", mark: "bad", text: `Attendance below ${att.minimum}%`, href: c.attendance });
  if (late) needs.push({ key: "late", mark: "bad", text: late === 1 ? "1 homework task overdue" : `${late} homework tasks overdue`, href: `${D}/homework${q}` });
  return { needs, att, tasks, open };
}

async function Cards({ c, child, due, by }: { c: Ctx; child: ChildHome; due: number; by: string | null }) {
  const work = c.can(`${D}/homework`), q = `?child=${c.id}`;
  const [{ needs, att, tasks, open }, notices, results] = await Promise.all([
    readNeeds(c, child, due, by),
    readNotices().catch(() => null),
    c.he ? readSgpa(c.id).then((l) => !l || l.length > 0, () => true) : readSchoolYear(c.id).then((x) => x.marks.length > 0 && x.avg != null, () => true),
  ]);

  const titles: Record<string, [string, string?]> = {
    needs: ["Needs you"], notices: ["Notices", `${D}/announcements`], todo: ["Homework", `${D}/homework${q}`], attendance: ["Attendance", c.attendance], results: c.he ? ["SGPA by semester", `${D}/results${q}`] : ["Results", `${D}/progress${q}`], calendar: ["Calendar", `${D}/calendar`],
  };
  const wide: Block[] = [], narrow: Block[] = [], lines: React.ReactNode[] = [];
  const none = (k: string, words: string) => lines.push(<NoneLine section={k} key={k} name={titles[k][0]} href={titles[k][1]} words={words} />);
  if (needs.length) wide.push({ key: "needs", row: "", node: <Needs list={needs} /> }); else none("needs", "Nothing needs you just now");
  if (notices?.length) narrow.push({ key: "notices", row: "", node: <NoticesList items={notices} alerts={[]} href={`${D}/announcements`} /> }); else none("notices", notices ? "No notices yet" : "Could not be loaded");
  if (!att || att.pct != null) wide.push({ key: "attendance", row: "row2", node: <Attendance c={c} /> }); else none("attendance", "No attendance marked yet");
  if (work) { if (!tasks || open.length) narrow.push({ key: "todo", row: "row2", node: <Todo c={c} /> }); else none("todo", "No homework to do"); }
  if (results) wide.push({ key: "results", row: "row4", node: c.he ? <Sgpa id={c.id} /> : <SchoolMarks id={c.id} /> }); else none("results", "No results published yet");
  narrow.push({ key: "calendar", row: "row3", node: <Calendar c={c} /> });
  return arrange(wide, narrow, lines, (b, size) => <Tile key={b.key} title={titles[b.key][0]} href={titles[b.key][1]} size={size}>{b.node}</Tile>);
}

export function Needs({ list }: { list: Need[] }) {
  return (
    <ul className={`${s.msgs} ${s.acts}`}>
      {list.map((n) => (
        <li key={n.key}>
          <Link prefetch={false} href={n.href} className={s.msg}>
            {n.mark === "bad" ? <UrgentMark label="Needs attention" /> : n.mark === "no" ? <Sign kind="no" label="Absent" /> : <span aria-hidden><Icon name="receipt" size={20} /></span>}
            <span className={s.hot} title={n.text}>{n.text}</span><span className="whitespace-nowrap">{n.when}</span>
            <span className={s.rd} aria-hidden><Icon name="chevron-right" size={13} /></span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

// ---------------------------------------------------------------- the child's bus, live. Nothing for a child who does not ride one.
export async function Bus({ id }: { id: number }) {
  if (!(await transportOn())) return null;
  const rides = await getRideSummaries([id]);
  if (!rides.length) return null;
  const { t } = await getDashT();
  return <div className="mt-4 grid gap-4">{rides.map((ride) => <TransportCard key={ride.studentId} serverNow={new Date().toISOString()} ride={ride} labels={busLabels(t)} />)}</div>;
}
