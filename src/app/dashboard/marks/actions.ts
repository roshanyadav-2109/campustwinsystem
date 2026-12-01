"use server";
import { revalidatePath } from "next/cache";
import { exam } from "@/lib/exam-db";
import { createClient } from "@/lib/supabase/server";
import { getSession } from "@/lib/session";

// Save marks for one assessment. RLS (mark_write) permits only the subject
// teacher of that section×subject, the class teacher, or admin.
export async function saveMarks(input: {
  assessmentId: number;
  entries: { studentId: number; marks: number | null; absent: boolean; exempt?: boolean }[];
}) {
  const supabase = await createClient();
  const session = await getSession();
  const rows = input.entries.map((e) => ({
    assessment_id: input.assessmentId,
    student_id: e.studentId,
    marks_obtained: e.absent || e.exempt ? null : e.marks,
    is_absent: e.absent && !e.exempt,
    is_exempt: !!e.exempt,
    entered_by: session?.staffId ?? null,
  }));
  const { error } = await exam(supabase).from("mark").upsert(rows as never, { onConflict: "assessment_id,student_id" });
  if (error) return { ok: false, error: error.message.includes("locked") ? "These marks are locked for report cards. Ask the office to unlock the term." : error.message };
  revalidatePath("/dashboard/marks");
  revalidatePath("/dashboard/progress");
  return { ok: true };
}

// Create a NEW exam column for a subject across ALL sections of a class.
// RLS-safe via the create_class_exam RPC (office, or a teacher of the class).
export async function createClassExam(input: {
  classId: number; subjectId: number; name: string; term: number; max: number; date: string; yearId: number;
}) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_class_exam", {
    p_class: input.classId, p_subject: input.subjectId, p_name: input.name,
    p_term: input.term, p_max: input.max, p_date: input.date, p_year: input.yearId,
  });
  if (error) return { ok: false as const, error: error.message };
  revalidatePath("/dashboard/marks");
  return { ok: true as const, created: Number(data ?? 0) };
}

// Release (or unpublish) an assessment's results. Once released, students and
// parents can see the marks; until then they stay a staff-only draft.
export async function releaseAssessment(assessmentId: number, publish: boolean) {
  const supabase = await createClient();
  const { error } = await exam(supabase)
    .from("assessment")
    .update({ is_published: publish, published_at: publish ? new Date().toISOString() : null })
    .eq("id", assessmentId);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/dashboard/marks");
  revalidatePath("/dashboard/progress");
  revalidatePath("/dashboard/reports");
  return { ok: true };
}

// Schools (0252): a teacher sends an exam's marks to the principal, or takes them back.
export async function submitMarks(assessmentId: number, submit: boolean) {
  const supabase = await createClient();
  const { error } = await supabase.rpc("submit_marks_for_approval" as never, { p_assessment: assessmentId, p_submit: submit } as never);
  if (error) return { ok: false as const, error: error.code === "P0001" ? error.message : "Could not send the marks. Try again." };
  revalidatePath("/dashboard/marks");
  return { ok: true as const };
}

// Schools (0252): the principal releases marks to students and parents, or returns them with a note.
export async function decideMarks(assessmentId: number, release: boolean, note?: string) {
  const supabase = await createClient();
  const { error } = await supabase.rpc("decide_marks" as never, { p_assessment: assessmentId, p_release: release, p_note: note ?? null } as never);
  if (error) return { ok: false as const, error: error.code === "P0001" ? error.message : "Could not save. Try again; if it keeps failing, ask your office (see Who to contact)." };
  revalidatePath("/dashboard/marks");
  revalidatePath("/dashboard/progress");
  revalidatePath("/dashboard/reports");
  return { ok: true as const };
}
