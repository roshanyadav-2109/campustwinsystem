import "server-only";
// What a student's own Attendance page shows, for the student and for a parent: the same reads as before this page was composed
// again. Row security and the functions themselves keep every read to the student, or to a parent's own child.
import { acad, attach } from "@/lib/acad-db";
import { createClient } from "@/lib/supabase/server";
import type { AttRow } from "@/components/courses/lectures";
import type { Absence, Correction, PartRow } from "@/components/courses/attendance-parts";
import type { CourseSessionsData } from "@/components/attendance/course-sessions";

export type AttSubject = {
  id: number; name: string; held: number; attended: number; pct: number;
  /** The least this subject asks for. Schools have none per subject. */
  minimum: number | null; short: boolean; relaxed: boolean; waiting: boolean; why: string | null;
  classPct: number | null; classN: number | null; parts: { name: string; held: number; attended: number; pct: number; short: boolean; minimum: number }[];
};
export type AttClass = { date: string; period: number | null; subjectId: number | null; subject: string; part: string | null; status: string; start: string | null; end: string | null; topic: string | null; summary: string | null };
export type Punch = { at: string; direction: string | null; machine: string; outcome: string | null };
export type OwnAttendance = {
  studentId: number; minimum: number; subjects: AttSubject[]; classes: AttClass[]; /** older classes are left out of the list */ cut: boolean;
  days: { date: string; status: string }[]; sent: Correction[]; punches: Punch[]; /** corrections can be asked from this day on */ since: string;
  /** a college or university that has not set its current semester: nothing can be counted */ noSemester: boolean;
};

const PART: Record<string, string> = { theory: "Theory", practical: "Practical", tutorial: "Tutorial" };
const partName = (c: string | null) => (c ? PART[c] ?? c : null);
type Named = { subject: { name: string } | null };

/** wholeDays: the day register too. A college or university student's page counts classes only. */
export async function readOwnAttendance(studentId: number, p: { schoolId: number; yearId: number; higherEd: boolean; wholeDays: boolean }): Promise<OwnAttendance> {
  const supabase = await createClient();
  const since = new Date(Date.now() + 5.5 * 3600_000 - 15 * 86_400_000).toISOString().slice(0, 10);
  const none = Promise.resolve({ data: null });
  const semester = p.higherEd ? (await supabase.from("semester" as never).select("id").eq("is_current", true).maybeSingle()).data as unknown as { id: number } | null : null;
  const absent = acad(supabase).from("attendance_record").select("on_date, period, subject_id, component" as "on_date").eq("student_id", studentId).eq("status", "absent")
    .not("period", "is", null).not("subject_id", "is", null).gte("on_date", since).order("on_date", { ascending: false }).limit(60);
  const [{ data: school }, { data: own }, { data: parts }, { data: sess }, { data: abs }, { data: days }, { data: sent }, { data: punches }, { data: waits }] = await Promise.all([
    supabase.from("school").select("attendance_minimum" as "id").eq("id", p.schoolId).maybeSingle(),
    p.higherEd ? supabase.rpc("course_attendance" as never, { p_section: null, p_student: studentId } as never) : none,
    p.higherEd ? supabase.rpc("course_attendance_parts" as never, { p_section: null, p_student: studentId } as never) : none,
    // every class with the topic taught, and the class average of each subject (0995)
    supabase.rpc("my_course_sessions" as never, { p_student: studentId } as never),
    absent,
    p.wholeDays ? acad(supabase).from("attendance_record").select("on_date, status").eq("student_id", studentId).eq("academic_year_id", p.yearId).is("period", null).order("on_date", { ascending: false }) : none,
    acad(supabase).from("attendance_correction" as never).select("id, student_id, subject_id, on_date, period, reason, status, decision_note").eq("student_id", studentId).order("created_at", { ascending: false }).limit(30),
    // 0910: punches on the campus's attendance machines; the function gives a college parent none
    supabase.rpc("my_machine_punches" as never, { p_student: studentId, p_days: 15 } as never),
    semester ? supabase.schema("acad" as never).from("relaxation_request" as never).select("subject_id").eq("kind", "attendance").eq("status", "pending").eq("semester_id", semester.id).eq("student_id", studentId) : none,
  ]);
  await Promise.all([attach(supabase, abs ?? [], "subject_id", "subject", "subject", "name"), attach(supabase, sent ?? [], "subject_id", "subject", "subject", "name")]);

  const minimum = Number((school as unknown as { attendance_minimum?: number } | null)?.attendance_minimum ?? 75) || 75;
  const s = (sess ?? null) as unknown as CourseSessionsData | null;
  const rows = (own ?? []) as unknown as AttRow[], partRows = (parts ?? []) as unknown as PartRow[];
  const waiting = new Set(((waits ?? []) as unknown as { subject_id: number }[]).map((w) => w.subject_id));
  const average = new Map((s?.courses ?? []).map((c) => [c.subject_id, c]));
  const subjects: AttSubject[] = rows.length
    ? rows.map((r) => {
        const mine = partRows.filter((x) => x.subject_id === r.subject_id), split = mine.length > 1 || mine.some((x) => x.component !== "theory");
        return {
          id: r.subject_id, name: r.subject, held: r.held, attended: r.attended, pct: Number(r.percent), minimum: Number(r.needs ?? minimum), short: r.short && !r.condoned, relaxed: r.short && r.condoned,
          waiting: waiting.has(r.subject_id), why: r.why ?? null, classPct: average.get(r.subject_id)?.class_pct ?? null, classN: average.get(r.subject_id)?.class_n ?? null,
          parts: split ? mine.map((x) => ({ name: partName(x.component) ?? "", held: x.held, attended: x.attended, pct: Number(x.percent), short: x.short, minimum: Number(x.needs ?? minimum) })) : [],
        };
      })
    : (s?.courses ?? []).map((c) => ({ id: c.subject_id, name: c.subject, held: c.held, attended: c.attended, pct: Number(c.pct ?? 0), minimum: null, short: false, relaxed: false, waiting: false, why: null, classPct: c.class_pct, classN: c.class_n, parts: [] }));

  const names = new Map((s?.courses ?? []).map((c) => [c.subject_id, c.subject]));
  const classes: AttClass[] = (s?.sessions ?? []).map((x) => ({ date: x.on_date, period: x.period, subjectId: x.subject_id, subject: names.get(x.subject_id) ?? "", part: partName(x.part), status: x.status, start: x.start, end: x.end, topic: x.topic, summary: x.summary }));
  // an absence just before this semester or year can still be corrected, so it is listed too
  const listed = new Set(classes.map((c) => `${c.date}|${c.period}|${c.subjectId}`));
  for (const a of (abs ?? []) as unknown as (Omit<Absence, "subject"> & Named)[])
    if (!listed.has(`${a.on_date}|${a.period}|${a.subject_id}`)) classes.push({ date: a.on_date, period: a.period, subjectId: a.subject_id, subject: a.subject?.name ?? "", part: partName(a.component), status: "absent", start: null, end: null, topic: null, summary: null });
  classes.sort((a, b) => b.date.localeCompare(a.date) || (b.period ?? 0) - (a.period ?? 0));

  return {
    studentId, minimum, subjects, classes, noSemester: p.higherEd && !semester, cut: (s?.sessions.length ?? 0) >= 400, since,
    days: ((days ?? []) as unknown as { on_date: string; status: string }[]).map((d) => ({ date: d.on_date, status: d.status })),
    sent: ((sent ?? []) as unknown as (Omit<Correction, "subject"> & Named)[]).map((c) => ({ ...c, subject: c.subject?.name ?? null })),
    punches: ((punches ?? []) as unknown as Punch[]).slice(0, 40).map((x) => ({ at: x.at, direction: x.direction, machine: x.machine, outcome: x.outcome })),
  };
}
