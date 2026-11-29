"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

// Backlogs: how each course clears them (with juniors, a backlog class of its own, or exam only); backlog classes,
// their lectures (any day and time) and marks; the clash warning before marking a lecture.
type R = { ok: true; message?: string; id?: number } | { ok: false; error: string };
const clean = (e: { message: string; code?: string } | null, f: string) => (e && (e.code === "P0001" || (e.message.length < 180 && !/violates|function|relation|column/.test(e.message))) ? e.message : `${f} Try again; if it keeps failing, ask your office (see Who to contact).`);
const PATH = "/dashboard/lectures/backlog";

export type BacklogMode = "with_juniors" | "separate" | "exam_only";
export type ModeRow = { course_id: number; code: string; name: string; backlog_mode: BacklogMode; can_change: boolean };
export type Batch = { id: number; course_id: number; course_code: string; course_name: string; subject_id: number; name: string; teacher_ids: number[]; teachers: string | null;
  note: string | null; members: number; lectures: number; mine: boolean; can_manage: boolean };
export type Waiting = { student_id: number; student_name: string; admission_no: string; section_label: string | null; course_id: number; course_code: string; course_name: string; batch_id: number | null };
export type RosterRow = { student_id: number; student_name: string; admission_no: string; section_label: string | null; held: number; attended: number; percent: number | null };
export type LectureRow = { on_date: string; hour: number; present: number; absent: number; absent_ids: number[] };
export type MarkRow = { test_name: string; type_id: number; max_marks: number; assessed_on: string; student_id: number; marks: number | null; absent: boolean };

export async function setBacklogMode(courseId: number, mode: BacklogMode): Promise<R> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_course_backlog_mode" as never, { p_course: courseId, p_mode: mode } as never);
  if (error) return { ok: false, error: clean(error, "Could not save. Check what you entered and try again; if it keeps failing, ask your office (see Who to contact).") };
  revalidatePath("/dashboard/settings/programmes");
  return { ok: true, message: "Saved." };
}

export async function saveBatch(input: { id: number | null; semesterId: number; courseId: number; name: string; teachers: number[]; note: string }): Promise<R> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_backlog_batch" as never, { p_id: input.id, p_semester: input.semesterId, p_course: input.courseId, p_name: input.name.trim(),
    p_teachers: input.teachers, p_note: input.note.trim() || null } as never);
  if (error) return { ok: false, error: clean(error, "Could not save the class.") };
  revalidatePath(PATH);
  return { ok: true, id: Number(data), message: "Saved." };
}

export async function setMembers(batchId: number, students: number[]): Promise<R> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("set_backlog_batch_members" as never, { p_batch: batchId, p_students: students } as never);
  if (error) return { ok: false, error: clean(error, "Could not save the students.") };
  revalidatePath(PATH);
  return { ok: true, message: `${Number(data ?? 0)} students in the class.` };
}

export async function deleteBatch(batchId: number): Promise<R> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("delete_backlog_batch" as never, { p_batch: batchId } as never);
  if (error) return { ok: false, error: clean(error, "Could not remove it.") };
  revalidatePath(PATH);
  return { ok: true, message: "Removed." };
}

export async function batchDetail(batchId: number): Promise<{ roster: RosterRow[]; lectures: LectureRow[]; marks: MarkRow[] }> {
  const supabase = await createClient();
  const [r, l, m] = await Promise.all([
    supabase.rpc("backlog_batch_roster" as never, { p_batch: batchId } as never),
    supabase.rpc("backlog_lectures" as never, { p_batch: batchId } as never),
    supabase.rpc("backlog_marks" as never, { p_batch: batchId } as never),
  ]);
  return { roster: (r.data ?? []) as unknown as RosterRow[], lectures: (l.data ?? []) as unknown as LectureRow[], marks: (m.data ?? []) as unknown as MarkRow[] };
}

export async function markBacklogLecture(batchId: number, date: string, start: string, absent: number[], reason: string): Promise<R> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(start)) return { ok: false, error: "Give the date and the time." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("mark_backlog_lecture" as never, { p_batch: batchId, p_date: date, p_start: start, p_absent: absent, p_reason: reason.trim() || null } as never);
  if (error) return { ok: false, error: clean(error, "Could not save. Check what you entered and try again; if it keeps failing, ask your office (see Who to contact).") };
  revalidatePath(PATH);
  return { ok: true, message: `Saved for ${Number(data ?? 0)} students; ${absent.length} absent.` };
}

export async function saveBacklogMarks(batchId: number, name: string, typeId: number, max: string, date: string, rows: { id: number; marks: string; absent: boolean }[]): Promise<R> {
  if (!/^\d{1,4}(\.\d{1,2})?$/.test(max.trim())) return { ok: false, error: "The maximum is a number of marks." };
  for (const r of rows) if (!r.absent && r.marks.trim() && !/^\d{1,4}(\.\d{1,2})?$/.test(r.marks.trim())) return { ok: false, error: "Marks are numbers." };
  const keep = rows.filter((r) => r.absent || r.marks.trim());
  if (!keep.length) return { ok: false, error: "Enter some marks first." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_backlog_marks" as never, { p_batch: batchId, p_name: name.trim(), p_type: typeId, p_max: Number(max), p_date: date || null,
    p_students: keep.map((r) => r.id), p_marks: keep.map((r) => (r.absent ? null : Number(r.marks))), p_absent: keep.map((r) => r.absent) } as never);
  if (error) return { ok: false, error: clean(error, "Could not save the marks.") };
  revalidatePath(PATH);
  return { ok: true, message: `Saved ${Number(data ?? 0)} marks.` };
}

// a warning before marking a lecture: the teacher already marked another class then, or the timetable has another subject
export async function lectureClash(sectionId: number, subjectId: number, date: string, period: number): Promise<string | null> {
  if (!sectionId || !subjectId || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const supabase = await createClient();
  const { data } = await supabase.rpc("lecture_clash" as never, { p_section: sectionId, p_subject: subjectId, p_date: date, p_period: period } as never);
  return (data as unknown as string | null) ?? null;
}
