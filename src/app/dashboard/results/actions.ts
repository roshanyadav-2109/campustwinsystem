"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getSession } from "@/lib/session";
import { isExams } from "@/lib/roles";

type R = { ok: true; message?: string } | { ok: false; error: string };

export async function publishResults(semesterId: number, sectionId: number, reviseReason?: string): Promise<R> {
  const s = await getSession();
  if (!s?.staffRole) return { ok: false, error: "You don't have permission for this. Open Who to contact to see who handles it." }; // the database decides who publishes
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("publish_semester_results" as never, { p_semester: semesterId, p_section: sectionId, p_revise_reason: reviseReason?.trim().slice(0, 200) || null } as never);
  if (error) return { ok: false, error: error.message.length < 140 ? error.message : "Couldn't publish." };
  revalidatePath("/dashboard/results");
  const n = Number(data ?? 0);
  return { ok: true, message: n ? (reviseReason ? `Results revised for ${n} students.` : `Results published for ${n} students.`) : "Nothing new to publish: published results stay as they are, and students with missing marks wait." };
}

// Hold back a published result (fees, malpractice...), or release it with an empty reason.
export async function holdResult(semesterId: number, studentId: number, reason: string): Promise<R> {
  const s = await getSession();
  if (!isExams(s)) return { ok: false, error: "Only the office or the exam cell can hold back results." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("withhold_result" as never, { p_semester: semesterId, p_student: studentId, p_reason: reason.trim().slice(0, 200) } as never);
  if (error) return { ok: false, error: "Couldn't change it." };
  revalidatePath("/dashboard/results");
  return { ok: true, message: reason.trim() ? "On hold. The student and parents can't see it." : "Released." };
}

import { loadCards } from "@/lib/data/results";
export type { GradeCard } from "@/lib/data/results";
type GradeCard_ = import("@/lib/data/results").GradeCard;


// Grade cards of a section (office) for one semester, for the PDF.
export async function sectionGradeCards(semesterId: number, sectionId: number): Promise<{ ok: true; cards: GradeCard_[] } | { ok: false; error: string }> {
  const s = await getSession();
  if (!s || !s.staffRole) return { ok: false, error: "You don't have permission for this. Open Who to contact to see who handles it." };
  const supabase = await createClient();
  const { data: kids } = await supabase.from("student_enrollment").select("student_id").eq("section_id", sectionId).limit(1000);
  const ids = (kids ?? []).map((k) => k.student_id);
  return { ok: true, cards: await loadCards(supabase, semesterId, ids, s.school.name) };
}

// register numbers (else admission numbers) for the tabulation register; the row rules decide which students can be read
export async function studentNumbers(ids: number[]): Promise<Record<number, string>> {
  const s = await getSession();
  if (!s?.staffRole || !ids.length || ids.length > 1000) return {};
  const { data } = await (await createClient()).from("student").select("id, admission_no, university_reg_no" as "id").in("id", ids);
  return Object.fromEntries(((data ?? []) as unknown as { id: number; admission_no: string; university_reg_no: string | null }[]).map((r) => [r.id, r.university_reg_no || r.admission_no]));
}

// relative grading (1083): the database lets only the exam cell read these and only the Controller of Examinations fix them
export type CutCourse = { course_id: number; scheme_id: number; code: string; name: string; scheme: string; students: number; fixed_at: string | null; cuts: { grade: string; min: number }[] | null; published: number };
export type CutMarks = { percents: number[]; missing: number; failed: number; pass: number; grades: { grade: string; point: number; min: number }[] };
const said = (m: string, other: string) => (m.length < 140 ? m : other);
export async function cutCourses(semesterId: number): Promise<{ ok: true; rows: CutCourse[] } | { ok: false; error: string }> {
  const { data, error } = await (await createClient()).rpc("relative_courses" as never, { p_semester: semesterId } as never);
  return error ? { ok: false, error: said(error.message, "Couldn't open the cut-offs.") } : { ok: true, rows: (data ?? []) as unknown as CutCourse[] };
}
export async function cutMarks(semesterId: number, courseId: number, schemeId: number): Promise<{ ok: true; marks: CutMarks } | { ok: false; error: string }> {
  const { data, error } = await (await createClient()).rpc("relative_marks" as never, { p_semester: semesterId, p_course: courseId, p_scheme: schemeId } as never);
  return error ? { ok: false, error: said(error.message, "Couldn't read the marks.") } : { ok: true, marks: data as unknown as CutMarks };
}
export async function fixCuts(semesterId: number, courseId: number, schemeId: number, mins: number[], reason: string): Promise<R> {
  if (!mins.length || mins.length > 20 || mins.some((m) => !Number.isFinite(m) || m < 0 || m > 100)) return { ok: false, error: "Each limit is a percentage from 0 to 100." };
  const { error } = await (await createClient()).rpc("relative_fix" as never, { p_semester: semesterId, p_course: courseId, p_scheme: schemeId, p_mins: mins, p_reason: reason.trim() || null } as never);
  if (error) return { ok: false, error: said(error.message, "Couldn't fix the cut-offs.") };
  revalidatePath("/dashboard/results");
  return { ok: true, message: "Cut-offs fixed." };
}

export async function requestRevaluation(resultId: number, kind: "revaluation" | "retotalling" | "photocopy"): Promise<R> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("request_revaluation" as never, { p_result: resultId, p_kind: kind } as never);
  if (error) return { ok: false, error: error.message.length < 140 ? error.message : "Couldn't send the request." };
  revalidatePath("/dashboard/results"); revalidatePath("/dashboard/revaluation");
  return { ok: true, message: "Request sent! If there's a fee, pay it under Fees and the exam cell will take it from there." };
}

export async function decideRevaluation(id: number, newEse: string, note: string): Promise<R> {
  if (newEse.trim() && !/^\d{1,3}(\.\d{1,2})?$/.test(newEse.trim())) return { ok: false, error: "Marks are a number." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("decide_revaluation" as never, { p_id: id, p_new_ese: newEse.trim() ? Number(newEse) : null, p_note: note.trim() || null } as never);
  if (error) return { ok: false, error: error.message.length < 160 ? error.message : "Couldn't save. Check what you entered and try again; if it keeps failing, ask your office (see Who to contact)." };
  revalidatePath("/dashboard/revaluation"); revalidatePath("/dashboard/results");
  return { ok: true, message: data === "revised" ? "Revised. The grade card now shows the new result." : "No change recorded." };
}

export async function consolidatedData(studentId: number) {
  const supabase = await createClient();
  const [{ data: rows }, { data: st }, { data: me }, { data: ext }, { data: spec }] = await Promise.all([
    supabase.rpc("student_consolidated" as never, { p_student: studentId } as never),
    supabase.rpc("student_standing" as never, { p_student: studentId } as never),
    supabase.from("student").select("full_name, admission_no").eq("id", studentId).maybeSingle(),
    supabase.rpc("student_external_credits" as never, { p_student: studentId } as never),   // 0470: approved MOOC credits
    supabase.rpc("my_specialisation" as never, { p_student: studentId } as never),   // 1120
  ]);
  const standing = ((st ?? []) as unknown as { cgpa: number | null; credits_earned: number; backlogs: number }[])[0] ?? null;
  const { data: pct } = standing?.cgpa != null ? await supabase.rpc("cgpa_percent" as never, { p_cgpa: standing.cgpa } as never) : { data: null };
  const { data: prog } = await supabase.from("student_enrollment").select("section:section_id(class:class_id(programme:programme_id(name)))" as "student_id").eq("student_id", studentId).eq("status", "active").limit(1).maybeSingle();
  const session = await getSession();
  return {
    student: { name: me?.full_name ?? "", admission_no: me?.admission_no ?? "", programme: (prog as unknown as { section: { class: { programme: { name: string } | null } } } | null)?.section?.class?.programme?.name ?? null, specialisation: (spec as unknown as { name: string | null } | null)?.name ?? null, school: session?.school.name ?? "" },
    rows: (rows ?? []) as unknown as import("@/components/courses/grade-card-pdf").ConsolidatedRow[], standing, percent: pct == null ? null : Number(pct),
    external: (ext ?? []) as unknown as import("@/components/courses/grade-card-pdf").ExternalCreditRow[],
  };
}

export async function suppMemoData(studentId: number) {
  const supabase = await createClient();
  const { data } = await supabase.rpc("student_supp_results" as never, { p_student: studentId } as never);
  return (data ?? []) as unknown as import("@/components/courses/grade-card-pdf").SuppResultRow[];
}

export async function rankList(semesterId: number) {
  const supabase = await createClient();
  const { data } = await supabase.rpc("rank_list" as never, { p_semester: semesterId, p_programme: null } as never);
  return (data ?? []) as unknown as { rank: number; student_name: string; admission_no: string; programme: string; sgpa: number; semester_no: number | null }[];
}

export async function withdrawRevaluation(id: number): Promise<R> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("withdraw_revaluation" as never, { p_id: id } as never);
  if (error) return { ok: false, error: error.message.length < 140 ? error.message : "Couldn't withdraw." };
  revalidatePath("/dashboard/results"); revalidatePath("/dashboard/revaluation");
  return { ok: true, message: "Withdrawn. An unpaid fee is cancelled." };
}

// Where the university runs the exams (0942): requests are sent on to it, then closed with its answer
// (its revised result comes in through the university result import).
export async function forwardRevaluation(id: number): Promise<R> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("forward_revaluations" as never, { p_ids: [id] } as never);
  if (error) return { ok: false, error: error.message.length < 160 ? error.message : "Couldn't save. Try again." };
  revalidatePath("/dashboard/revaluation"); revalidatePath("/dashboard/results");
  return { ok: true, message: "Marked as sent to the university." };
}
export async function closeForwardedRevaluation(id: number, changed: boolean, note: string): Promise<R> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("close_forwarded_revaluation" as never, { p_id: id, p_changed: changed, p_note: note.trim() || null } as never);
  if (error) return { ok: false, error: error.message.length < 160 ? error.message : "Couldn't save. Try again." };
  revalidatePath("/dashboard/revaluation"); revalidatePath("/dashboard/results");
  return { ok: true, message: changed ? "Closed: revised by the university." : "Closed: no change." };
}
