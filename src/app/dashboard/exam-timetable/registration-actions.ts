"use server";
import { revalidatePath } from "next/cache";
import { exam } from "@/lib/exam-db";
import { createClient } from "@/lib/supabase/server";
import { getSession } from "@/lib/session";
import { isExams } from "@/lib/roles";

// Registering for an exam: the exam cell's settings and summary; a student's (or parent's) registration and backlog applications.
type R = { ok: true; message?: string } | { ok: false; error: string };
const clean = (e: { message: string; code?: string } | null, f: string) => (e && (e.code === "P0001" || (e.message.length < 160 && !/violates|function|relation|column/.test(e.message))) ? e.message : `${f} Try again; if it keeps failing, ask your office (see Who to contact).`);

export type RegSummary = { class_id: number; class_name: string; eligible: number; registered: number; fee_unpaid: number };
export type Offer = { session_id: number; session_name: string; kind: string; closes: string | null; fee: number | null; needs_registration: boolean; registered: boolean;
  course_id: number | null; course_code: string; course_name: string; exam_date: string; starts_at: string; ends_at: string; mine: string | null };

export async function saveExamRegistration(sessionId: number, on: boolean, fee: string, closes: string): Promise<R> {
  if (!isExams(await getSession())) return { ok: false, error: "Only the exam department can change this." };
  if (fee.trim() && !/^\d{1,6}(\.\d{1,2})?$/.test(fee.trim())) return { ok: false, error: "The exam fee is an amount in rupees." };
  if (closes && !/^\d{4}-\d{2}-\d{2}$/.test(closes)) return { ok: false, error: "Check the closing date." };
  const supabase = await createClient();
  const { error } = await exam(supabase).from("exam_session" as never).update({ needs_registration: on, exam_fee: fee.trim() ? Number(fee) : null, registration_closes: closes || null } as never)
    .eq("id", sessionId).eq("kind", "regular");
  if (error) return { ok: false, error: clean(error, "Could not save. Check what you entered and try again; if it keeps failing, ask your office (see Who to contact).") };
  revalidatePath("/dashboard/exam-timetable");
  return { ok: true, message: on ? "Saved. Students register for this exam; only registered students get hall tickets and seats." : "Saved. Everyone in the classes sits this exam." };
}

export async function examRegistrationSummary(sessionId: number): Promise<{ ok: true; rows: RegSummary[] } | { ok: false; error: string }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("exam_registration_summary" as never, { p_session: sessionId } as never);
  if (error) return { ok: false, error: clean(error, "Could not load.") };
  return { ok: true, rows: (data ?? []) as unknown as RegSummary[] };
}

export async function registerEveryone(sessionId: number): Promise<R> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("register_for_exam" as never, { p_session: sessionId, p_student: null } as never);
  if (error) return { ok: false, error: clean(error, "Could not register.") };
  revalidatePath("/dashboard/exam-timetable");
  return { ok: true, message: `${Number(data ?? 0)} students registered.` };
}

export async function registerMe(sessionId: number, studentId: number): Promise<R> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("register_for_exam" as never, { p_session: sessionId, p_student: studentId } as never);
  if (error) return { ok: false, error: clean(error, "Could not register.") };
  revalidatePath("/dashboard/exam-timetable");
  return { ok: true, message: Number(data ?? 0) ? "Registered. Any exam fee is under Fees; the hall ticket comes once it is paid." : "Already registered." };
}

export async function applyBacklog(sessionId: number, studentId: number, courseId: number): Promise<R> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("register_backlogs" as never, { p_session: sessionId, p_student: studentId, p_course: courseId } as never);
  if (error) return { ok: false, error: clean(error, "Could not apply.") };
  revalidatePath("/dashboard/exam-timetable"); revalidatePath("/dashboard/results");
  return { ok: true, message: Number(data ?? 0) ? "Applied. Any exam fee is under Fees." : "Already applied." };
}

export async function examOffers(studentId: number): Promise<Offer[]> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("my_exam_offers" as never, { p_student: studentId } as never);
  return (data ?? []) as unknown as Offer[];
}

// ---- late windows (0960): late (fine) and very late (bigger fine, approval), then closed ----
export type ExamWindow = { session_id: number; tier: "normal" | "late" | "super_late" | "closed"; fine: number; until_day: string | null; exam_fee: number | null;
  registered: boolean; reg_tier: string | null; reg_fine: number | null; request_status: "pending" | "approved" | "rejected" | null; request_note: string | null };

const money = /^\d{1,6}(\.\d{1,2})?$/;
const day = /^\d{4}-\d{2}-\d{2}$/;

export async function saveLateWindows(sessionId: number, lateUntil: string, lateFine: string, superUntil: string, superFine: string): Promise<R> {
  if (!isExams(await getSession())) return { ok: false, error: "Only the exam department can change this." };
  if ((lateUntil && !day.test(lateUntil)) || (superUntil && !day.test(superUntil))) return { ok: false, error: "Check the dates." };
  if ((lateFine.trim() && !money.test(lateFine.trim())) || (superFine.trim() && !money.test(superFine.trim()))) return { ok: false, error: "A fine is an amount in rupees." };
  if ((lateUntil && !lateFine.trim()) || (superUntil && !superFine.trim())) return { ok: false, error: "Give the fine for each window you set." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_exam_late_windows" as never, { p_session: sessionId, p_late_until: lateUntil || null, p_late_fine: lateFine.trim() ? Number(lateFine) : null,
    p_super_until: superUntil || null, p_super_fine: superFine.trim() ? Number(superFine) : null } as never);
  if (error) return { ok: false, error: clean(error, "Could not save.") };
  revalidatePath("/dashboard/exam-timetable");
  return { ok: true, message: "Late windows saved." };
}

export async function examWindows(studentId: number): Promise<ExamWindow[]> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("my_exam_windows" as never, { p_student: studentId } as never);
  return (data ?? []) as unknown as ExamWindow[];
}

export async function askLateRegistration(sessionId: number, studentId: number, reason: string): Promise<R> {
  if (reason.trim().length < 2) return { ok: false, error: "Give the reason." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("request_late_exam" as never, { p_session: sessionId, p_student: studentId, p_reason: reason.trim().slice(0, 500) } as never);
  if (error) return { ok: false, error: clean(error, "Could not send.") };
  revalidatePath("/dashboard/exam-timetable");
  return { ok: true, message: "Sent. The principal or the Controller of Examinations decides; you will be told." };
}

// The office's override after the last date: one student by admission number, with a reason (logged).
export async function registerLateByOffice(sessionId: number, admissionNo: string, reason: string): Promise<R> {
  if (!isExams(await getSession())) return { ok: false, error: "Only the exam department or the office can do this." };
  if (!admissionNo.trim()) return { ok: false, error: "Give the admission number." };
  const supabase = await createClient();
  const { data: st } = await supabase.from("student").select("id, full_name").eq("admission_no", admissionNo.trim()).maybeSingle();
  if (!st) return { ok: false, error: "No student with that admission number." };
  const { data, error } = await supabase.rpc("register_for_exam" as never, { p_session: sessionId, p_student: (st as { id: number }).id, p_reason: reason.trim() || null } as never);
  if (error) return { ok: false, error: clean(error, "Could not register.") };
  revalidatePath("/dashboard/exam-timetable");
  return { ok: true, message: Number(data ?? 0) ? `${(st as { full_name: string }).full_name} registered. Any fee and fine are under Fees.` : "Already registered." };
}

export type LateRequest = { id: number; session_id: number; session_name: string; student_id: number; student_name: string; admission_no: string | null; class_label: string | null;
  reason: string; fine: number; status: "pending" | "approved" | "rejected"; asked_at: string; decided_at: string | null; decision_note: string | null; can_decide: boolean };

export async function decideLateRequest(id: number, approve: boolean, note: string): Promise<R> {
  if (!approve && note.trim().length < 2) return { ok: false, error: "Give the reason (the family sees it)." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("decide_late_exam" as never, { p_id: id, p_approve: approve, p_note: note.trim() || null } as never);
  if (error) return { ok: false, error: clean(error, "Could not save.") };
  revalidatePath("/dashboard/exam-cell");
  return { ok: true, message: approve ? "Approved. The student is registered; the fee and fine are billed." : "Declined. The family is told." };
}
