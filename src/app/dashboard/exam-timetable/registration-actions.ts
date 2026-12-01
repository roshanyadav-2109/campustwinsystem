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
