import { getSession } from "@/lib/session";
import "server-only";
// Reads for the student's own Overview (desktop). One small read per subject, each shared by every card that needs it
// (React cache), and none waits for another. Row security keeps every read to the signed-in student. A read that fails
// returns null, so its card says so instead of looking empty.
import { cache } from "react";
import { acad } from "@/lib/acad-db";
import { attachRows, exam } from "@/lib/exam-db";
import { getReference } from "@/lib/data/reference";
import { getAnnouncements } from "@/lib/data/announcements";
import { getFamilySummary } from "@/lib/data/fees-family";
import { getCurrentYear } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { getFamilyExtras, noticeFiles } from "@/components/dashboards/family-data";
import type { NoticeItem } from "@/components/dashboards/family-data";
import type { NoticeExtra } from "@/lib/notice-types";
import type { Period } from "@/components/dashboards/student-home-views";
import type { Sign } from "./signs";

const DAY = 86_400_000;
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const istNow = () => new Date(Date.now() + 5.5 * 3600_000); // read its UTC parts as India time
export const todayIST = () => istNow().toISOString().slice(0, 10);
/** Minutes since midnight in India. */
export const minutesIST = () => { const d = istNow(); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
export const shortDate = (iso: string) => { const [, m, d] = iso.slice(0, 10).split("-").map(Number); return `${d} ${MON[m - 1]}`; };
// a moment saved with its time zone, as the day it was in India
const dayOf = (at: string) => new Date(Date.parse(at) + 5.5 * 3600_000).toISOString().slice(0, 10);
const plus = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const mondayOf = (iso: string) => plus(iso, -((new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7));
const monthStart = (iso: string, add: number) => { const [y, m] = iso.split("-").map(Number); return new Date(Date.UTC(y, m - 1 + add, 1)).toISOString().slice(0, 10); };

// ---------------------------------------------------------------- today: classes and online tests
type Today = { periods: Period[]; tests: { id: number; title: string; opens: string }[] };
export const readToday = cache(async (): Promise<{ failed: boolean; today: Today | null }> => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("student_today" as never);
  return { failed: !!error, today: (data as Today | null) ?? null }; // null: not in a class section this year
});

// ---------------------------------------------------------------- work set and handed in
export type Work = { id: number; title: string; subject: string; due: string; submittedAt: string | null; checkedAt: string | null };
/** This year's homework or assignments for the student's section, latest due first, with their own submission. */
export const readWork = cache(async (studentId: number): Promise<Work[] | null> => {
  const year = await getCurrentYear();
  if (!year) return [];
  const supabase = await createClient();
  const [{ data, error }, ref] = await Promise.all([
    acad(supabase).from("homework" as never)
      .select("id, title, due_date, subject_id, homework_submission(submitted_at, checked_at)")
      .eq("academic_year_id", year.id).eq("homework_submission.student_id", studentId)
      .order("due_date", { ascending: false }).limit(150),
    getReference(),
  ]);
  if (error) return null;
  const subject = new Map(ref.subjects.map((x) => [x.id, x.name]));
  type Row = { id: number; title: string; due_date: string; subject_id: number; homework_submission: { submitted_at: string; checked_at: string | null }[] | null };
  return ((data ?? []) as unknown as Row[]).map((h) => {
    const sub = h.homework_submission?.[0];
    return { id: h.id, title: h.title, subject: subject.get(h.subject_id) ?? "", due: h.due_date, submittedAt: sub?.submitted_at ?? null, checkedAt: sub?.checked_at ?? null };
  });
});

// ---------------------------------------------------------------- calendar
type EventRow = { title: string; type: string; from: string; to: string };
export const MONTHS_BACK = 6, MONTHS_AHEAD = 12;
export const readEvents = cache(async (): Promise<EventRow[] | null> => {
  const supabase = await createClient();
  const today = todayIST(), from = monthStart(today, -MONTHS_BACK), to = plus(monthStart(today, MONTHS_AHEAD + 1), -1);
  const { data, error } = await supabase.from("event").select("title, event_type, start_date, end_date")
    .lte("start_date", to).or(`start_date.gte.${from},end_date.gte.${from}`).order("start_date").limit(500);
  if (error) return null;
  return (data ?? []).map((e) => ({ title: e.title, type: String(e.event_type), from: e.start_date, to: e.end_date && e.end_date > e.start_date ? e.end_date : e.start_date }));
});
export async function holidayToday(): Promise<string | null> {
  const today = todayIST();
  return (await readEvents())?.find((e) => e.type === "holiday" && e.from <= today && e.to >= today)?.title ?? null;
}
/** What is on each day: events, work still to hand in, online tests. */
export async function calendarDays(studentId: number, work: string | null, tests: boolean): Promise<{ failed: boolean; days: Record<string, string[]> }> {
  const [events, set, { today: now }] = await Promise.all([readEvents(), work ? readWork(studentId) : [], readToday()]);
  const days: Record<string, string[]> = {};
  const add = (d: string, t: string) => { (days[d] ??= []).push(t); };
  for (const e of events ?? []) for (let d = e.from, n = 0; d <= e.to && n < 120; d = plus(d, 1), n++) add(d, e.title); // capped: a mistyped year can't flood the page
  const due = new Map<string, Work[]>();
  for (const w of set ?? []) if (!w.submittedAt) due.set(w.due, [...(due.get(w.due) ?? []), w]);
  for (const [d, l] of due) add(d, l.length === 1 ? `${l[0].title} due` : `${l.length} ${work} due`);
  if (tests) for (const t of now?.tests ?? []) add(dayOf(t.opens), t.title);
  return { failed: events == null, days };
}

// ---------------------------------------------------------------- attendance
export type Week = { start: string; ok: number; n: number; pct: number };
export type Att = { pct: number | null; present: number; total: number; minimum: number; weeks: Week[]; short: string[] };
const WEEKS = 7;
function byWeek(rows: { date: string; status: string }[]): Week[] {
  const m = new Map<string, { ok: number; n: number }>();
  for (const r of rows) {
    if (r.status === "holiday") continue;
    const k = mondayOf(r.date.slice(0, 10)), w = m.get(k) ?? { ok: 0, n: 0 };
    w.n += 1; if (r.status === "present" || r.status === "late") w.ok += 1;
    m.set(k, w);
  }
  return [...m].sort(([a], [b]) => a.localeCompare(b)).slice(-WEEKS).map(([start, w]) => ({ start, ...w, pct: Math.round((w.ok / w.n) * 100) }));
}
// Schools count days and the latest exam's marks; one read serves the attendance and marks cards.
export const readSchoolYear = cache(async (studentId: number) => getFamilyExtras(studentId, (await getCurrentYear())?.id ?? null));

export const readAttendance = cache(async (studentId: number, schoolId: number, he: boolean): Promise<Att | null> => {
  const supabase = await createClient();
  const minimumP = supabase.from("school").select("attendance_minimum" as "id").eq("id", schoolId).maybeSingle()
    .then(({ data }) => Number((data as unknown as { attendance_minimum?: number } | null)?.attendance_minimum ?? 75) || 75);
  if (!he) {
    const [x, minimum] = await Promise.all([readSchoolYear(studentId), minimumP]);
    // the read keeps the last 30 days marked, so its first week is usually cut short: leave that one out
    const weeks = byWeek(x.days);
    return { pct: x.attPct, present: x.attPresent, total: x.attTotal, minimum, weeks: x.days.length >= 30 ? weeks.slice(1) : weeks, short: [] };
  }
  // Colleges and universities count classes, per course, this semester (the same figures as Attendance and topics).
  const year = await getCurrentYear();
  if (!year) return { pct: null, present: 0, total: 0, minimum: await minimumP, weeks: [], short: [] };
  const from = plus(mondayOf(todayIST()), -7 * (WEEKS - 1));
  const [{ data, error }, { data: recent }, minimum] = await Promise.all([
    supabase.rpc("course_attendance" as never, { p_section: null, p_student: studentId } as never),
    acad(supabase).from("attendance_record").select("on_date, status, subject_id").eq("student_id", studentId).eq("academic_year_id", year.id)
      .not("period", "is", null).not("subject_id", "is", null).gte("on_date", from).order("on_date", { ascending: false }).limit(900),
    minimumP,
  ]);
  if (error) return null;
  const courses = (data ?? []) as unknown as { subject_id: number; subject: string; held: number; attended: number; short: boolean; condoned: boolean }[];
  const mine = new Set(courses.map((c) => c.subject_id)); // this semester's courses only: the last semester's weeks stay out
  const total = courses.reduce((a, c) => a + c.held, 0), present = courses.reduce((a, c) => a + c.attended, 0);
  return {
    pct: total ? (present / total) * 100 : null, present, total, minimum,
    weeks: byWeek(((recent ?? []) as unknown as { on_date: string; status: string; subject_id: number }[]).filter((r) => mine.has(r.subject_id)).map((r) => ({ date: r.on_date, status: r.status }))),
    short: courses.filter((c) => c.short && !c.condoned).map((c) => c.subject),
  };
});

// ---------------------------------------------------------------- notices
export type HomeNotice = NoticeItem & { urgent: boolean; unread: boolean };
/** The latest notices; ones the sender marked urgent in the last two weeks come first. */
export async function readNotices(): Promise<HomeNotice[]> {
  const rows = await getAnnouncements(8);
  if (!rows.length) return [];
  const supabase = await createClient();
  const { data } = await supabase.rpc("announcement_extras" as never, { p_ids: rows.map((r) => r.id) } as never);
  const extra = (data ?? {}) as Record<string, NoticeExtra>;
  const recent = plus(todayIST(), -14), me = (await getSession())?.staffId;
  return rows.map((a) => ({
    id: a.id, title: a.title, body: a.body, date: dayOf(a.published_at), imageUrl: a.image_url ?? null, files: noticeFiles(a.files),
    by: a.staff ? { id: a.staff.id, name: a.staff.full_name, gender: a.staff.gender } : null,
    urgent: extra[String(a.id)]?.label === "urgent" && dayOf(a.published_at) >= recent,
    unread: extra[String(a.id)]?.read === false && !(me && a.staff?.id === me),
  })).sort((a, b) => Number(b.urgent) - Number(a.urgent)); // stable: newest first within each
}

// ---------------------------------------------------------------- SGPA
export type Sem = { name: string; sgpa: number };
export async function readSgpa(studentId: number): Promise<Sem[] | null> {
  const supabase = await createClient();
  const { data, error } = await exam(supabase).from("semester_result" as never).select("semester_no, sgpa, published_at")
    .eq("student_id", studentId).not("sgpa", "is", null).order("semester_no").order("published_at").limit(20);
  if (error) return null;
  return ((data ?? []) as unknown as { semester_no: number | null; sgpa: number }[]).map((r, i) => ({ name: `Semester ${r.semester_no ?? i + 1}`, sgpa: Number(r.sgpa) }));
}

// ---------------------------------------------------------------- fees
/** What the student owes now and the latest receipt (the same read as the phone home). Null when it could not be read. */
export const readFees = cache(async (studentId: number) => getFamilySummary([studentId]).then((m) => m[studentId] ?? null).catch(() => null));

// ---------------------------------------------------------------- recent activity
export type Act = { key: string; date: string; sign: Sign; word: string; text: string; href: string };
/** What happened lately, put together from the student's own rows: work handed in and checked, decisions on leave and
 *  attendance corrections, the latest payment, revaluation outcomes. */
export async function readActivity(studentId: number, has: { work: string | null; workName: string; leave: string | null; attendance: string; fees: string | null; results: string | null }): Promise<Act[]> {
  const supabase = await createClient();
  const none = Promise.resolve({ data: [] as unknown[] });
  const [work, { data: leave }, { data: fixes }, fee, { data: reval }, ref] = await Promise.all([
    has.work ? readWork(studentId) : null,
    has.leave ? acad(supabase).from("leave_application" as never).select("id, kind, from_date, status, decided_at").eq("student_id", studentId)
      .in("status", ["approved", "rejected"]).not("decided_at", "is", null).order("decided_at", { ascending: false }).limit(4) : none,
    acad(supabase).from("attendance_correction" as never).select("id, on_date, subject_id, status, decided_at").eq("student_id", studentId)
      .in("status", ["accepted", "declined"]).not("decided_at", "is", null).order("decided_at", { ascending: false }).limit(4),
    has.fees ? readFees(studentId).then((f) => f?.latestReceipt ?? null) : null,
    has.results ? exam(supabase).from("reval_request" as never).select("id, course_id, kind, status, new_grade, decided_at").eq("student_id", studentId)
      .in("status", ["revised", "no_change", "rejected"]).not("decided_at", "is", null).order("decided_at", { ascending: false }).limit(4) : none,
    getReference(),
  ]);
  const subject = new Map(ref.subjects.map((x) => [x.id, x.name]));
  const out: Act[] = [];

  // handed in: one line a day
  const days = new Map<string, Work[]>();
  for (const w of work ?? []) {
    if (w.submittedAt) { const d = dayOf(w.submittedAt); days.set(d, [...(days.get(d) ?? []), w]); }
    if (w.checkedAt) out.push({ key: `c${w.id}`, date: w.checkedAt, sign: "ok", word: "Checked", text: `${w.title} checked`, href: has.work! });
  }
  for (const [d, l] of days) out.push({ key: `s${d}`, date: l.map((w) => w.submittedAt!).sort().at(-1)!, sign: "ok", word: "Submitted", text: l.length === 1 ? `${l[0].title} submitted` : `${l.length} ${has.workName} submitted`, href: has.work! });

  const KIND: Record<string, string> = { medical: "Medical leave", on_duty: "Event or sports leave" };
  for (const l of (leave ?? []) as { id: number; kind: string; from_date: string; status: string; decided_at: string }[])
    out.push({ key: `l${l.id}`, date: l.decided_at, sign: l.status === "approved" ? "ok" : "no", word: l.status === "approved" ? "Approved" : "Declined", text: `${KIND[l.kind] ?? "Leave"}, ${shortDate(l.from_date)}`, href: has.leave! });
  for (const c of (fixes ?? []) as { id: number; on_date: string; subject_id: number | null; status: string; decided_at: string }[])
    out.push({ key: `a${c.id}`, date: c.decided_at, sign: c.status === "accepted" ? "ok" : "no", word: c.status === "accepted" ? "Accepted" : "Declined",
      text: `Attendance correction, ${(c.subject_id != null && subject.get(c.subject_id)) || shortDate(c.on_date)}`, href: has.attendance });
  if (fee && fee.status === "valid" && !fee.isRefund)
    out.push({ key: `p${fee.id}`, date: `${fee.paidOn.slice(0, 10)}T06:00:00Z`, sign: "ok", word: "Paid", text: `${fee.invoiceTitle}, ₹${Math.round(fee.amount).toLocaleString("en-IN")}`, href: has.fees! });
  const rv = (reval ?? []) as { id: number; course_id: number | null; kind: string; status: string; new_grade: string | null; decided_at: string; course?: { name: string } | null }[];
  if (rv.length) await attachRows(acad(supabase), rv, "course_id", "course", "course", "name");
  for (const r of rv) {
    const course = r.course?.name ?? "Course", what = r.kind === "retotalling" ? "retotalling" : r.kind === "photocopy" ? "copy of the script" : "revaluation";
    out.push({ key: `r${r.id}`, date: r.decided_at, sign: r.status === "rejected" ? "no" : "ok", word: r.status === "revised" ? "Revised" : r.status === "rejected" ? "Declined" : "Checked",
      text: r.status === "revised" ? `${course} revised${r.new_grade ? ` to ${r.new_grade}` : ""}` : r.status === "rejected" ? `${course}, ${what}` : `${course}, ${what}: no change`, href: has.results! });
  }
  return out.sort((a, b) => Date.parse(b.date) - Date.parse(a.date)).slice(0, 6).map((a) => ({ ...a, date: dayOf(a.date) }));
}
