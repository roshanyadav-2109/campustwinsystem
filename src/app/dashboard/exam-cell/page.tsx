import { termName } from "@/lib/terms";
import Link from "@/components/ui/hover-link";
import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { istToday, nowMs } from "@/lib/clock";
import { createClient } from "@/lib/supabase/server";
import { attachRows, exam } from "@/lib/exam-db";
import { EmptyState } from "@/components/ui/empty";
import { Btn, Card, Chip, Clear, PageHead } from "@/ui/parts";
import { Bar, Icon, OpenButton } from "@/ui/kit";
import { AbsenceRules, ExamRequests, type Incident } from "@/components/exams/exam-requests";
import { TableHead } from "@/components/exams/desk-parts";
import { count, daysTo, hm, inDays, num, shortDay, span } from "@/components/exams/fmt";
import { BlockInside } from "@/phone/block";
import { GoRow } from "@/components/teacher/go-row";
import type { AbsenceRow, AbsenceSettings } from "@/app/dashboard/exam-cell/absence-actions";
import type { LateRequest } from "@/app/dashboard/exam-timetable/registration-actions";
import s from "@/components/dashboards/student/home.module.css";
import tb from "@/components/teacher/teacher.module.css";

const D = "/dashboard";
type ExamSession = { id: number; name: string; kind: string; published: boolean; papers: number; tickets: number; candidates: number; marks_missing: number; seated: number };
type Overview = {
  sessions: ExamSession[];
  semesters: { id: number; kind: string; starts_on: string; registered: number; published: number }[];
  reval_waiting: number; reval_fee_pending: number; scripts_unmarked: number; scripts_to_decode: number; duties_today: number; can_publish: boolean;
};
type Paper = { id: number; session_id: number; exam_date: string; starts_at: string | null; ends_at: string | null; subject: { name: string } | null; cls: { name: string } | null };

const stageOf = (x: ExamSession) => !x.papers ? "Setting papers" : !x.published ? "Draft" : !x.tickets ? "Hall tickets not issued" : !x.seated ? "Seating not planned"
  : x.kind !== "regular" && x.marks_missing ? "Marks being entered" : "Ready";
const openExam = (x: ExamSession) => (x.kind === "regular" ? `${D}/exam-timetable?exam=${x.id}` : `${D}/supplementary?session=${x.id}`);
const semesterName = (m: { kind: string; starts_on: string }) => `${termName(m.kind)} ${m.starts_on.slice(0, 4)}`;

// The exam cell's home: what is on today, what is late or waiting, then the requests to decide, the year's exams and its results.
export default async function ExamCellPage() {
  const denied = await guardTab("/dashboard/exam-cell");
  if (denied) return denied;
  const session = await getSession();
  const supabase = await createClient();
  const today = istToday();
  const [{ data }, { data: inc }, { data: lateQ }, { data: absQ }, { data: absSet }, { data: next }] = await Promise.all([
    supabase.rpc("exam_cell_overview" as never),
    exam(supabase).from("exam_incident" as never).select("id, exam_date, description, status, penalty, student_id, session:exam_session!session_id(name)").order("created_at", { ascending: false }).limit(50),
    // very late registrations (0960) and absences on an exam day (0961)
    supabase.rpc("late_exam_requests" as never), supabase.rpc("exam_absence_queue" as never), supabase.rpc("exam_absence_settings" as never),
    // the papers from today on: today's (or the next exam day's) are listed, and each exam's first one says how soon it starts
    exam(supabase).from("exam_paper" as never).select("id, session_id, class_id, subject_id, exam_date, starts_at, ends_at").gte("exam_date", today).order("exam_date").order("starts_at").limit(1000),
  ]);
  const o = data as unknown as Overview | null;
  if (!session || !o) return (<div><PageHead title="Exam cell" /><EmptyState art="no-access" title="For the exam cell" /></div>);
  const upcoming = (next ?? []) as unknown as Paper[];
  const onDay = upcoming.filter((p) => p.exam_date === upcoming[0].exam_date);
  await Promise.all([attachRows(supabase, inc ?? [], "student_id", "student", "student", "full_name, admission_no, photo_path, gender"),
    attachRows(supabase, onDay, "subject_id", "subject", "subject", "name"), attachRows(supabase, onDay, "class_id", "cls", "class", "name")]);
  const absenceRules = absSet as unknown as AbsenceSettings | null;
  const incidents = (inc ?? []) as unknown as Incident[], late = (lateQ ?? []) as unknown as LateRequest[], absences = (absQ ?? []) as unknown as AbsenceRow[];
  const requests = <ExamRequests incidents={incidents} late={late} absences={absences} canDecide={!!o.can_publish} />;
  const undecided = incidents.some((r) => r.status === "open") || late.some((r) => r.status === "pending") || absences.some((r) => r.status === "pending");

  const starts = new Map<number, string>();
  for (const p of upcoming) if (!starts.has(p.session_id)) starts.set(p.session_id, p.exam_date);
  type Item = { key: string; label: string; word: string; href: string; late?: boolean };
  const items: Item[] = [];
  // late: an exam within a week that is not ready for its first paper
  for (const x of o.sessions) {
    const on = starts.get(x.id), left = on ? daysTo(today, on) : null, soon = left != null && left <= 7;
    if (x.published && !x.papers) items.push({ key: `p${x.id}`, label: `${x.name}: published without papers`, word: "", href: `${D}/exam-timetable?exam=${x.id}`, late: true });
    if (soon && x.papers && !x.published) items.push({ key: `d${x.id}`, label: `${x.name}: timetable not published`, word: inDays(left), href: openExam(x), late: true });
    else if (soon && x.published && !x.tickets) items.push({ key: `t${x.id}`, label: `${x.name}: hall tickets not issued`, word: inDays(left), href: openExam(x), late: true });
    if (soon && x.published && !x.seated) items.push({ key: `s${x.id}`, label: `${x.name}: seating not planned`, word: inDays(left), href: `${D}/seating?session=${x.id}`, late: true });
  }
  const add = (key: string, label: string, n: number, href: string) => { if (n) items.push({ key, label, word: num(n), href }); };
  add("inc", "Malpractice reports to decide", incidents.filter((r) => r.status === "open").length, "#requests");
  add("abs", "Missed exams to decide", absences.filter((r) => r.status === "pending").length, "#requests");
  add("lr", "Late registrations to decide", late.filter((r) => r.status === "pending").length, "#requests");
  add("rev", "Revaluations to decide", o.reval_waiting - o.reval_fee_pending, `${D}/revaluation`);
  add("revf", "Revaluations with the fee unpaid", o.reval_fee_pending, `${D}/revaluation`);
  add("dec", "Marked scripts to decode", o.scripts_to_decode, `${D}/scripts`);
  add("mark", "Scripts with evaluators", o.scripts_unmarked, `${D}/scripts`);
  for (const x of o.sessions) if (x.kind !== "regular") add(`m${x.id}`, `${x.name}: marks to enter`, x.marks_missing, `${D}/supplementary?session=${x.id}`);

  const isToday = upcoming[0]?.exam_date === today;
  const clock = new Date(nowMs() + 5.5 * 3600_000).toISOString().slice(11, 16);
  const names = new Map(o.sessions.map((x) => [x.id, x.name]));
  return (
    <div>
      <PageHead title="Exam cell">
        {absenceRules && <AbsenceRules s={absenceRules} />}
        <Btn href={`${D}/exam-cell/online`}>Online exams</Btn>
        <Btn kind="primary" icon="exams" href={`${D}/exam-timetable`}>Exam timetable</Btn>
      </PageHead>
      {items.length > 0 && <section className="mb-7 lg:hidden"><h2 className="t-h2 mb-3">Needs you</h2><ul className="ph-list">{items.map((i) => {
        const [title, line] = i.label.includes(": ") ? i.label.split(": ") : [i.label, null];
        return <li key={i.key}><Link prefetch={false} href={i.href}><BlockInside title={title} act={VERB[i.key.replace(/\d+$/, "")] ?? "Open"} chips={[i.word && { text: line ? `${i.word} ${line}` : `${i.word} waiting` }, !i.word && line && { text: line, tone: "bad" }, i.late && !!i.word && { text: "Late", tone: "bad" }]} /></Link></li>;
      })}</ul></section>}
      <div className={s.home}>
        <div className={`${s.grid} items-start`}>
          <Card title={!onDay.length || isToday ? "Exams today" : `Next exams, ${shortDay(upcoming[0].exam_date)}`} className={`${s.tile} ${s.c7}`}
            right={o.duties_today > 0 ? <Btn size={28} href={`${D}/seating`}>{`${num(o.duties_today)} ${o.duties_today === 1 ? "duty" : "duties"} today`}</Btn> : undefined}>
            {!onDay.length ? <p className={s.none}>No exams coming up</p> : (
              <ul className={s.list}>
                {onDay.slice(0, 8).map((p) => {
                  const live = isToday && !!p.starts_at && hm(p.starts_at) <= clock && (!p.ends_at || clock < hm(p.ends_at));
                  return (
                    <li key={p.id} className={`flex min-h-[52px] items-center gap-4 rounded-[5px] px-3 py-1.5 ${live ? "bg-[var(--k-on)]" : ""}`}>
                      <span className="w-[116px] flex-none whitespace-nowrap tabular-nums">{span(p.starts_at, p.ends_at)}</span>
                      <span className="min-w-0 flex-1"><span className="font-semibold">{p.subject?.name ?? "Paper"}</span><span className="block">{[p.cls?.name, names.get(p.session_id)].filter(Boolean).join(", ")}</span></span>
                      {live && <span className="font-semibold">Now</span>}
                    </li>
                  );
                })}
                {onDay.length > 8 && <li><Link href={`${D}/exam-timetable?exam=${onDay[0].session_id}`} className={s.row}><span>{count(onDay.length - 8, "more paper")}</span><em /><Go /></Link></li>}
              </ul>
            )}
          </Card>
          <Card title="Waiting" className={`${s.tile} ${s.c5}${items.length ? " max-lg:hidden!" : ""}`}>
            {!items.length ? <Clear title="Nothing waiting" /> : (
              <ul className={s.list}>{items.map((i) => (
                <li key={i.key}><Link prefetch={false} href={i.href} className={s.row}>
                  <span title={i.label} className="flex items-center gap-2">{i.late && <Icon name="warning-circle" size={18} className="text-[var(--k-alert)]" />}<span className="truncate">{i.label}</span></span>
                  <em className="font-semibold">{i.word}</em><Go /></Link></li>))}
              </ul>
            )}
          </Card>
        </div>
      </div>

      {undecided && requests}

      <TableHead title="Exams this year" />
      {o.sessions.length > 0 && <ul className="ph-list lg:hidden">{o.sessions.map((x) => { const stage = stageOf(x), on = starts.get(x.id); return (
        <li key={x.id}><Link prefetch={false} href={openExam(x)}><BlockInside title={x.name} act="Open" chips={[{ text: stage, tone: stage === "Ready" ? "good" : undefined }, x.papers > 0 && { text: count(x.papers, "paper") }, on && { text: `From ${shortDay(on)}` }]} /></Link></li>); })}</ul>}
      {!o.sessions.length ? <p>No exams yet</p> : (
        <table className={`w-full text-left max-lg:hidden ${tb.table}`}>
          <thead><tr><th>Exam</th><th className="max-lg:hidden">Kind</th><th className="max-lg:hidden">Next paper</th><th className="text-center max-lg:hidden">Papers</th><th className="text-center max-lg:hidden">Hall tickets</th><th className="text-center max-lg:hidden">Seated</th><th>Stage</th><th className="kc-go"><span className="sr-only">Open</span></th></tr></thead>
          <tbody>{o.sessions.map((x) => {
            const stage = stageOf(x);
            return (
              <GoRow key={x.id} href={openExam(x)}>
                <th scope="row">{x.name}</th>
                <td className="capitalize max-lg:hidden">{x.kind}</td>
                <td className="whitespace-nowrap max-lg:hidden">{shortDay(starts.get(x.id))}</td>
                <td className="text-center tabular-nums max-lg:hidden">{num(x.papers)}</td>
                <td className="text-center tabular-nums max-lg:hidden">{num(x.tickets)}</td>
                <td className="text-center tabular-nums max-lg:hidden">{num(x.seated)}</td>
                <td>{stage === "Ready" ? <Chip tone="ok">Ready</Chip> : <Chip>{stage}</Chip>}</td>
                <td className="kc-go"><OpenButton href={openExam(x)} label={`Open ${x.name}`} /></td>
              </GoRow>
            );
          })}</tbody>
        </table>
      )}

      {o.semesters.length > 0 && <>
        <TableHead title="Results published" />
        <ul className="ph-list lg:hidden">{o.semesters.map((m) => <li key={m.id}><Link prefetch={false} href={`${D}/results?semester=${m.id}`}><BlockInside title={semesterName(m)} act="Open" chips={[{ text: `${num(m.published)}/${num(m.registered)} students` }]} /></Link></li>)}</ul>
        <table className={`w-full text-left max-lg:hidden ${tb.table}`}>
          <thead><tr><th>Semester</th><th>Students</th><th>Published</th><th className="kc-go"><span className="sr-only">Open</span></th></tr></thead>
          <tbody>{o.semesters.map((m) => (
            <GoRow key={m.id} href={`${D}/results?semester=${m.id}`}>
              <th scope="row">{semesterName(m)}</th>
              <td className="tabular-nums">{num(m.registered)}</td>
              <td className="tabular-nums"><span className="inline-flex items-center gap-3"><span className="max-lg:hidden"><Bar width={160} pct={m.registered ? (m.published / m.registered) * 100 : 0} label={`${m.published} of ${m.registered} published`} /></span>{num(m.published)}/{num(m.registered)}</span></td>
              <td className="kc-go"><OpenButton href={`${D}/results?semester=${m.id}`} label={`Results, ${semesterName(m)}`} /></td>
            </GoRow>))}
          </tbody>
        </table>
        {!o.can_publish && <p className="mt-3">The Controller of Examinations publishes results.</p>}
      </>}

      {!undecided && requests}
    </div>
  );
}

/** what the button of a waiting thing says on a phone */
const VERB: Record<string, string> = { inc: "Decide", abs: "Decide", lr: "Decide", rev: "Decide", revf: "View", dec: "Decode", mark: "Track", m: "Enter" };
const Go = () => <span className={s.rd} aria-hidden><Icon name="chevron-right" size={13} /></span>;
