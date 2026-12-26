"use server";
import { termNo } from "@/lib/terms";
import { revalidatePath } from "next/cache";
import { exam } from "@/lib/exam-db";
import { createClient } from "@/lib/supabase/server";
import { getSession, getCurrentYear } from "@/lib/session";
import { isExams } from "@/lib/roles";

type R = { ok: true; message?: string; id?: number } | { ok: false; error: string };
const PATH = "/dashboard/supplementary";
const clean = (e: { message: string }, f: string) => (e.message.length < 160 && !e.message.includes("violates") ? e.message : `${f} Try again; if it keeps failing, ask your office (see Who to contact).`);

export async function createSupplementary(input: { semesterId: number; name: string; fee: string; closes: string; paperMax?: string; kind?: "supplementary" | "improvement" }): Promise<R> {
  const s = await getSession();
  if (!isExams(s)) return { ok: false, error: "Only the exam cell can set up supplementary exams." };
  const name = input.name.trim();
  if (name.length < 3 || name.length > 80) return { ok: false, error: "Give the exam a name." };
  if (input.fee.trim() && !/^\d{1,6}(\.\d{1,2})?$/.test(input.fee.trim())) return { ok: false, error: "The fee per course is an amount in rupees." };
  if (input.closes && !/^\d{4}-\d{2}-\d{2}$/.test(input.closes)) return { ok: false, error: "Check the closing date." };
  if (input.paperMax && !/^\d{1,3}(\.\d{1,2})?$/.test(input.paperMax.trim())) return { ok: false, error: "The paper maximum is a number of marks." };
  // the exam is held now: it belongs to the current year (fees, hall tickets follow the student's current section)
  const year = await getCurrentYear();
  if (!year) return { ok: false, error: "No current year is set." };
  const supabase = await createClient();
  // semester 0: a supplementary exam for every semester (the papers listed in the exam timetable decide who can sit)
  const allSems = !input.semesterId && input.kind !== "improvement";
  const { data: sem } = allSems
    ? await supabase.from("semester" as never).select("academic_year_id, kind").eq("is_current", true).maybeSingle()
    : await supabase.from("semester" as never).select("academic_year_id, kind").eq("id", input.semesterId).maybeSingle();
  const semRow = sem as unknown as { academic_year_id: number; kind: string } | null;
  if (!semRow) return { ok: false, error: allSems ? "No current semester is set." : "Choose the semester." };
  const { data: t } = await exam(supabase).from("assessment_type").select("id").eq("code", "annual").maybeSingle();
  if (!t) return { ok: false, error: "The end-semester exam type is missing (Settings, Exams)." };
  const { data, error } = await exam(supabase).from("exam_session" as never).insert({
    academic_year_id: year.id, paper_max: input.paperMax?.trim() ? Number(input.paperMax) : 100, name, term: semRow.kind === "summer" ? 1 : termNo(semRow.kind), assessment_type_id: t.id, kind: input.kind === "improvement" ? "improvement" : "supplementary",
    for_semester_id: allSems ? null : input.semesterId, fee_per_course: input.fee.trim() ? Number(input.fee) : null, registration_closes: input.closes || null,
  } as never).select("id").single();
  if (error) return { ok: false, error: error.message.includes("duplicate") ? "An exam with this name already exists this year." : clean(error, "Could not create it.") };
  revalidatePath(PATH);
  return { ok: true, id: (data as unknown as { id: number }).id, message: allSems ? "Created. List its course papers (Exam timetable, or copy them from a regular exam), then register the backlogs." : "Created. Register the backlogs next." };
}

// the papers of a regular exam, for the courses with backlogs, at the same date and time
export async function copyBacklogPapers(suppId: number, regularId: number): Promise<R> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("copy_backlog_papers" as never, { p_supp: suppId, p_regular: regularId } as never);
  if (error) return { ok: false, error: clean(error, "Could not copy the papers.") };
  revalidatePath(PATH); revalidatePath("/dashboard/exam-timetable");
  const n = Number(data ?? 0);
  return { ok: true, message: n ? `${n} papers added at the regular exam's dates and times.` : "No new papers: every course with a backlog already has one." };
}

export async function registerBacklogs(sessionId: number): Promise<R> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("register_backlogs" as never, { p_session: sessionId, p_student: null, p_course: null } as never);
  if (error) return { ok: false, error: clean(error, "Could not register.") };
  revalidatePath(PATH);
  const n = Number(data ?? 0);
  return { ok: true, message: n ? `${n} backlog courses registered.` : "No new backlogs to register." };
}

// a student or parent applies for one backlog course
export async function applySupplementary(sessionId: number, studentId: number, courseId: number): Promise<R> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("register_backlogs" as never, { p_session: sessionId, p_student: studentId, p_course: courseId } as never);
  if (error) return { ok: false, error: clean(error, "Could not apply.") };
  revalidatePath("/dashboard/results");
  return { ok: true, message: Number(data ?? 0) ? "Applied. Any exam fee appears under Fees." : "Already applied." };
}

export async function withdrawSupp(id: number): Promise<R> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("withdraw_supp" as never, { p_id: id } as never);
  if (error) return { ok: false, error: clean(error, "Could not withdraw.") };
  revalidatePath(PATH); revalidatePath("/dashboard/results");
  return { ok: true, message: "Withdrawn. The fee is reduced." };
}

export async function closeSupplementary(sessionId: number): Promise<R> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("close_supplementary" as never, { p_session: sessionId } as never);
  if (error) return { ok: false, error: clean(error, "Could not close.") };
  revalidatePath(PATH); revalidatePath("/dashboard/results");
  return { ok: true, message: `Closed: ${Number(data ?? 0)} results published (anyone without marks is absent).` };
}

export async function saveSuppMarks(rows: { id: number; marks: string; absent: boolean }[]): Promise<R> {
  for (const r of rows) if (!r.absent && r.marks.trim() && !/^\d{1,3}(\.\d{1,2})?$/.test(r.marks.trim())) return { ok: false, error: "Marks are numbers." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_supp_marks" as never, {
    p_ids: rows.map((r) => r.id), p_marks: rows.map((r) => (r.absent || !r.marks.trim() ? null : Number(r.marks))), p_absent: rows.map((r) => r.absent),
  } as never);
  if (error) return { ok: false, error: clean(error, "Could not save the marks.") };
  revalidatePath(PATH);
  const saved = Number(data ?? 0), skipped = rows.length - saved;
  return skipped > 0 ? { ok: false, error: `Saved ${saved}; ${skipped} not saved (marks above the paper maximum, or already published).` } : { ok: true, message: `Saved ${saved}.` };
}

export async function publishSupplementary(sessionId: number): Promise<R> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("publish_supplementary" as never, { p_session: sessionId } as never);
  if (error) return { ok: false, error: clean(error, "Could not publish.") };
  revalidatePath(PATH); revalidatePath("/dashboard/results");
  const n = Number(data ?? 0);
  return { ok: true, message: n ? `Published ${n} results.` : "Nothing to publish: enter marks (or mark absent) first." };
}

export async function correctSupp(id: number, marks: string, absent: boolean, reason: string): Promise<R> {
  if (!absent && !/^\d{1,3}(\.\d{1,2})?$/.test(marks.trim())) return { ok: false, error: "Marks are a number." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("correct_supp_result" as never, { p_reg: id, p_marks: absent ? null : Number(marks), p_absent: absent, p_reason: reason.trim() } as never);
  if (error) return { ok: false, error: clean(error, "Could not correct.") };
  revalidatePath(PATH); revalidatePath("/dashboard/results");
  return { ok: true, message: "Corrected. The earlier result is kept on record." };
}
