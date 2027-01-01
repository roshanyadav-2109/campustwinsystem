"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { acad } from "@/lib/acad-db";
import { getSession, getCurrentYear } from "@/lib/session";
import { dayOffNote } from "@/app/dashboard/attendance/actions";

type R = { ok: true; message?: string } | { ok: false; error: string };
const clean = (e: { message: string }) => (e.message.length < 160 && !e.message.includes("violates") ? e.message : "Couldn't save. Check what you entered and try again; if it keeps failing, ask your office (see Who to contact).");
const PATH = "/dashboard/lectures";
// Sundays and calendar holidays (tester issue 15): no lectures on a calendar holiday; a Sunday only when confirmed as a working day.
async function dayOffRefusal(sectionId: number | null, date: string, confirmed?: boolean): Promise<string | null> {
  const off = await dayOffNote(sectionId, date);
  if (off?.holiday) return `${off.holiday} is a holiday in the calendar: no lectures to mark. Change the calendar first if it was a working day.`;
  if (off?.sunday && !confirmed) return "This is a Sunday. Press Save again if it was a working day.";
  return null;
}
type Part = "theory" | "practical" | "tutorial" | null;

// What is already saved for one lecture, so opening it again shows the real absences (tester issue 33). Reads as the
// signed-in teacher; null when nothing is marked yet.
export async function savedLecture(input: { subjectId: number; date: string; period: number; studentIds: number[] }): Promise<{ ok: true; absent: number[] | null } | { ok: false }> {
  const ids = input.studentIds.filter(Number.isInteger).slice(0, 400);
  if (!ids.length || !Number.isInteger(input.subjectId) || !/^\d{4}-\d{2}-\d{2}$/.test(input.date) || !Number.isInteger(input.period)) return { ok: true, absent: null };
  const supabase = await createClient();
  const { data, error } = await acad(supabase).from("attendance_record").select("student_id, status")
    .eq("subject_id", input.subjectId).eq("on_date", input.date).eq("period", input.period).in("student_id", ids);
  if (error) return { ok: false };
  return { ok: true, absent: data.length ? data.filter((r) => r.status !== "present").map((r) => r.student_id) : null };
}

export async function markCourseLecture(input: { subjectId: number; sectionId?: number | null; date: string; period: number; absent: number[]; component?: Part; reason?: string; confirmDayOff?: boolean }): Promise<R> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date) || !Number.isInteger(input.period) || input.period < 1 || input.period > 12) return { ok: false, error: "Choose the date and period." };
  const off = await dayOffRefusal(input.sectionId ?? null, input.date, input.confirmDayOff);
  if (off) return { ok: false, error: off };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("mark_course_lecture" as never, { p_subject: input.subjectId, p_date: input.date, p_period: input.period, p_absent: input.absent,
    p_component: input.component ?? null, p_reason: input.reason?.trim() || null } as never);
  if (error) return { ok: false, error: clean(error) };
  revalidatePath(PATH);
  return { ok: true, message: `Saved for ${Number(data ?? 0)} students; ${input.absent.length} absent.` };
}

export async function markLecture(input: { sectionId: number; subjectId: number; date: string; period: number; absent: number[]; component?: Part; batch?: string | null; reason?: string; confirmDayOff?: boolean }): Promise<R> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date) || !Number.isInteger(input.period) || input.period < 1 || input.period > 12) return { ok: false, error: "Choose the date and period." };
  const off = await dayOffRefusal(input.sectionId, input.date, input.confirmDayOff);
  if (off) return { ok: false, error: off };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("mark_lecture" as never, { p_section: input.sectionId, p_subject: input.subjectId, p_date: input.date, p_period: input.period, p_absent: input.absent,
    p_component: input.component ?? null, p_batch: input.batch || null, p_reason: input.reason?.trim() || null } as never);
  if (error) return { ok: false, error: clean(error) };
  revalidatePath(PATH);
  return { ok: true, message: `Saved for ${Number(data ?? 0)} students; ${input.absent.length} absent.` };
}

// The student (or family): "I was present at this lecture".
export async function requestCorrection(input: { studentId: number; date: string; period: number | null; subjectId: number | null; reason: string }): Promise<R> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("request_attendance_correction" as never, { p_student: input.studentId, p_date: input.date, p_period: input.period, p_subject: input.subjectId, p_reason: input.reason } as never);
  if (error) return { ok: false, error: clean(error) };
  revalidatePath(PATH); revalidatePath("/dashboard/attendance");
  return { ok: true, message: input.period == null ? "Sent to the class teacher! We'll let you know once they decide." : "Sent to the teacher! We'll let you know once they decide." };
}
export async function decideCorrection(id: number, accept: boolean, note: string): Promise<R> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("decide_attendance_correction" as never, { p_id: id, p_accept: accept, p_note: note || null } as never);
  if (error) return { ok: false, error: clean(error) };
  revalidatePath(PATH); revalidatePath("/dashboard/attendance");
  return { ok: true, message: accept ? "Corrected to present; the family is told." : "Declined; the family is told." };
}

// Set-up (colleges): a subject's parts, a section's lab batches, and who takes which part or batch.
export async function setSubjectParts(subjectId: number, parts: string[]): Promise<R> {
  if (!parts.length) return { ok: false, error: "Choose at least one part." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_subject_components" as never, { p_subject: subjectId, p_components: parts } as never);
  if (error) return { ok: false, error: clean(error) };
  revalidatePath(PATH);
  return { ok: true, message: "Saved." };
}
// A subject's attendance rule: together or separately, the minimum, and per-part minimums.
export async function setSubjectAttendance(subjectId: number, count: string, minimum: number | null, parts: Record<string, number>, lock?: boolean): Promise<R> {
  if (minimum != null && !(minimum >= 0 && minimum <= 100)) return { ok: false, error: "The minimum is 0 to 100%." };
  if (Object.values(parts).some((v) => !(v >= 0 && v <= 100))) return { ok: false, error: "Each part's minimum is 0 to 100%." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_subject_attendance" as never, { p_subject: subjectId, p_count: count, p_minimum: minimum, p_parts: parts, p_lock: lock ?? null } as never);
  if (error) return { ok: false, error: clean(error) };
  revalidatePath(PATH);
  revalidatePath("/dashboard/settings/attendance-rules");
  return { ok: true, message: "saved." };
}
export async function saveBatches(sectionId: number, batches: { label: string; students: number[] }[]): Promise<R> {
  if (batches.some((b) => !/^[A-Za-z0-9 -]{1,20}$/.test(b.label.trim()))) return { ok: false, error: "Batch names are short, like B1 or Lab A." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_section_batches" as never, { p_section: sectionId, p_batches: batches.map((b) => ({ label: b.label.trim(), students: b.students })) } as never);
  if (error) return { ok: false, error: clean(error) };
  revalidatePath(PATH);
  return { ok: true, message: `Batches saved (${Number(data ?? 0)} students placed).` };
}
export async function addPartAllotment(input: { staffId: number; sectionId: number; subjectId: number; component: string; batch: string }): Promise<R> {
  const s = await getSession();
  if (!s?.isAdminScope && !s?.erpCoordinator) return { ok: false, error: "Only the office or the IT coordinator can assign teachers." };
  const year = await getCurrentYear();
  if (!year) return { ok: false, error: "No current year." };
  if (!["theory", "practical", "tutorial"].includes(input.component)) return { ok: false, error: "Choose the part." };
  const supabase = await createClient();
  const { error } = await supabase.from("teacher_allotment").insert({ staff_id: input.staffId, section_id: input.sectionId, subject_id: input.subjectId, academic_year_id: year.id,
    is_class_teacher: false, component: input.component, batch: input.batch.trim() || null } as never);
  if (error) return { ok: false, error: error.message.includes("duplicate") ? "This teacher already has this part (and batch) here." : "Couldn't assign. Where there is an IT coordinator, they allot teachers (see Who to contact)." };
  revalidatePath(PATH);
  return { ok: true, message: "Assigned." };
}
export async function removePartAllotment(id: number): Promise<R> {
  const s = await getSession();
  if (!s?.isAdminScope && !s?.erpCoordinator) return { ok: false, error: "Only the office or the IT coordinator can change this." };
  const supabase = await createClient();
  const { error } = await supabase.from("teacher_allotment").delete().eq("id", id).not("component", "is", null);
  if (error) return { ok: false, error: "Couldn't remove." };
  revalidatePath(PATH);
  return { ok: true, message: "Removed." };
}

/** Who the classroom's attendance machine saw in that period (1137); null when there is no machine or nobody was seen. */
export async function machineSeen(sectionId: number, subjectId: number, date: string, period: number): Promise<{ seen: number[]; at: string } | null> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const { data, error } = await (await createClient()).rpc("lecture_machine_seen" as never, { p_section: sectionId, p_subject: subjectId, p_date: date, p_period: period } as never);
  return error ? null : ((data ?? null) as unknown as { seen: number[]; at: string } | null);
}
