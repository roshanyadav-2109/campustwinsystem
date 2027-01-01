"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

// Absent on an exam day (0961): the student (or a parent, in schools) sends the proof; the exam cell decides.
// Every check is in the database functions (who may ask, the window, the outcomes allowed); these only pass values on.
type R = { ok: true; message?: string } | { ok: false; error: string };
const clean = (e: { message: string; code?: string } | null, f: string) => (e && (e.code === "P0001" || (e.message.length < 160 && !/violates|function|relation|column/.test(e.message))) ? e.message : `${f} Try again; if it keeps failing, ask your office (see Who to contact).`);

export type MyAbsence = { session_id: number; session_name: string; exam_date: string; starts_at: string; papers: string | null; last_day: string; can_ask: boolean;
  request_id: number | null; kind: "medical" | "duty" | null; status: "pending" | "approved" | "rejected" | null; outcome: "re_exam" | "free_supp" | null;
  re_exam_on: string | null; re_exam_at: string | null; re_exam_place: string | null; decision_note: string | null };
export type AbsenceRow = { id: number; session_name: string; exam_date: string; starts_at: string; papers: string | null; student_id: number; student_name: string;
  admission_no: string | null; class_label: string | null; kind: "medical" | "duty"; reason: string; asked_at: string; status: "pending" | "approved" | "rejected";
  outcome: "re_exam" | "free_supp" | null; re_exam_on: string | null; re_exam_at: string | null; re_exam_place: string | null; decision_note: string | null;
  free_supp_ok: boolean; reexam_ok: boolean };
export type AbsenceSettings = { enabled: boolean; proof_days: number; allow_reexam: boolean; allow_free_supp: boolean; allow_duty: boolean; max_per_term: number | null;
  higher_ed: boolean; exam_mode: string; can_edit: boolean };

const PROOF: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png" };

// the proof goes to the student's own private folder, as the leave proofs do (no new storage)
export async function signAbsenceProof(studentId: number, contentType: string, size: number): Promise<{ ok: true; key: string; uploadUrl: string } | { ok: false; error: string }> {
  const ext = PROOF[contentType];
  if (!ext) return { ok: false, error: "Upload a PDF, JPG or PNG." };
  if (size > 10 * 1024 * 1024) return { ok: false, error: "The file is over 10 MB." };
  const supabase = await createClient();
  const { data: school } = await supabase.rpc("exam_absence_upload_ok" as never, { p_student: studentId } as never);
  if (!school) return { ok: false, error: "You can't send this. Ask the exam cell." };
  const { presignPrivatePut, tenantPrefixForSchool } = await import("@/lib/r2");
  const key = `${await tenantPrefixForSchool(Number(school))}/students/${studentId}/exam-absence/${crypto.randomUUID()}.${ext}`;
  return { ok: true, key, uploadUrl: await presignPrivatePut(key) };
}

export async function askExamAbsence(input: { studentId: number; sessionId: number; examDate: string; startsAt: string; kind: "medical" | "duty"; reason: string; fileKey: string }): Promise<R> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("ask_exam_absence" as never, { p_student: input.studentId, p_session: input.sessionId, p_date: input.examDate, p_start: input.startsAt,
    p_kind: input.kind, p_reason: input.reason.trim().slice(0, 500), p_file_key: input.fileKey } as never);
  if (error) return { ok: false, error: clean(error, "Couldn't send.") };
  revalidatePath("/dashboard/exam-timetable"); revalidatePath("/dashboard/exam-cell");
  return { ok: true, message: "Sent! We'll let you know once the exam cell decides." };
}

export async function absenceProofLink(id: number): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("exam_absence_file_key" as never, { p_id: id } as never);
  if (!data) return { ok: false, error: "Not available." };
  const { presignGet } = await import("@/lib/r2");
  return { ok: true, url: await presignGet(String(data)) };
}

export async function decideExamAbsence(id: number, decision: "re_exam" | "free_supp" | "reject", note: string, on?: string, at?: string, place?: string): Promise<R> {
  if (decision === "reject" && note.trim().length < 2) return { ok: false, error: "Give the reason (the family sees it)." };
  if (decision === "re_exam" && !on) return { ok: false, error: "Give the date of the special exam." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("decide_exam_absence" as never, { p_id: id, p_decision: decision, p_note: note.trim() || null,
    p_on: on || null, p_at: at || null, p_place: place?.trim() || null } as never);
  if (error) return { ok: false, error: clean(error, "Couldn't save.") };
  revalidatePath("/dashboard/exam-cell");
  return { ok: true, message: decision === "reject" ? "Declined. The family is told." : "Accepted. The family is told." };
}

export async function saveAbsenceSettings(v: { enabled: boolean; proofDays: number; reexam: boolean; freeSupp: boolean; duty: boolean; max: number | null }): Promise<R> {
  if (!Number.isInteger(v.proofDays) || v.proofDays < 1 || v.proofDays > 60) return { ok: false, error: "Days to send the proof: 1 to 60." };
  if (v.max != null && (!Number.isInteger(v.max) || v.max < 1 || v.max > 20)) return { ok: false, error: "Requests a semester: 1 to 20, or leave it empty." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_exam_absence_settings" as never, { p_enabled: v.enabled, p_proof_days: v.proofDays, p_reexam: v.reexam,
    p_free_supp: v.freeSupp, p_duty: v.duty, p_max: v.max } as never);
  if (error) return { ok: false, error: clean(error, "Couldn't save.") };
  revalidatePath("/dashboard/exam-cell");
  return { ok: true, message: "Saved." };
}
