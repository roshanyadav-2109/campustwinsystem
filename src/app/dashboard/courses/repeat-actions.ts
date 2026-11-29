"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

// Withdrawing from a course ("W") and taking a failed course again; the institution's rules for both.
type R = { ok: true; message?: string } | { ok: false; error: string };
const PATH = "/dashboard/courses";
const clean = (e: { message: string; code?: string } | null, f: string) => (e && (e.code === "P0001" || (e.message.length < 180 && !/violates|function|relation|column/.test(e.message))) ? e.message : `${f} Try again; if it keeps failing, ask your office (see Who to contact).`);

export type ChangeRow = { student_id: number; student_name: string; admission_no: string; section_label: string | null; course_code: string; course_name: string;
  kind: string; status: string; reason: string | null; attend_section: string | null; at: string };

export async function withdrawCourse(semesterId: number, studentId: number, pcId: number, reason: string): Promise<R> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("withdraw_course" as never, { p_semester: semesterId, p_student: studentId, p_pc: pcId, p_reason: reason.trim().slice(0, 200) } as never);
  if (error) return { ok: false, error: clean(error, "Could not withdraw.") };
  revalidatePath(PATH);
  return { ok: true, message: "Withdrawn. The course will show W on the grade card, with no credit." };
}
export async function repeatCourse(semesterId: number, studentId: number, pcId: number): Promise<R> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("register_repeat_course" as never, { p_semester: semesterId, p_student: studentId, p_pc: pcId, p_section: null } as never);
  if (error) return { ok: false, error: clean(error, "Could not register the course again.") };
  revalidatePath(PATH);
  const res = String(data ?? "");
  if (res === "registered:separate") return { ok: true, message: "Registered again. This course has a backlog class of its own; the office puts you in it and its times are given by the teacher. Any fee is under Fees." };
  if (res.startsWith("registered:clash:")) return { ok: true, message: `Registered again, but its lectures clash with your timetable: ${res.slice(17)}. Speak to the office about another section. Any fee is under Fees.` };
  return { ok: true, message: "Registered again. Attend its lectures with the section shown; any fee is under Fees." };
}
export async function cancelRepeat(semesterId: number, studentId: number, pcId: number): Promise<R> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("cancel_repeat_course" as never, { p_semester: semesterId, p_student: studentId, p_pc: pcId } as never);
  if (error) return { ok: false, error: clean(error, "Could not cancel.") };
  revalidatePath(PATH);
  return { ok: true, message: "Cancelled." };
}
export async function saveChangeRules(redo: boolean, withdrawCore: boolean, fee: string, attempts: string, semesterId: number | null, withdrawUntil: string): Promise<R> {
  if (fee.trim() && !/^\d{1,6}(\.\d{1,2})?$/.test(fee.trim())) return { ok: false, error: "The fee is an amount in rupees." };
  if (attempts.trim() && !/^\d{1,2}$/.test(attempts.trim())) return { ok: false, error: "Attempts allowed is a number." };
  if (withdrawUntil && !/^\d{4}-\d{2}-\d{2}$/.test(withdrawUntil)) return { ok: false, error: "Check the date." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_course_change_rules" as never, { p_redo: redo, p_withdraw_core: withdrawCore, p_repeat_fee: fee.trim() ? Number(fee) : null, p_max_attempts: attempts.trim() ? Number(attempts) : null } as never);
  if (error) return { ok: false, error: clean(error, "Could not save. Check what you entered and try again; if it keeps failing, ask your office (see Who to contact).") };
  if (semesterId) {
    const { error: e2 } = await supabase.rpc("set_withdraw_until" as never, { p_semester: semesterId, p_date: withdrawUntil || null } as never);
    if (e2) return { ok: false, error: clean(e2, "Could not save the date.") };
  }
  revalidatePath(PATH);
  return { ok: true, message: "Saved." };
}
