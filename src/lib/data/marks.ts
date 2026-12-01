import { createClient } from "@/lib/supabase/server";
import { exam } from "@/lib/exam-db";
import { untyped } from "@/lib/data/schedule";

// approval (0252, schools): draft -> submitted (waiting for the principal) -> released; "returned" sends it back with a note.
export type AssessmentOpt = { id: number; name: string; max_marks: number; assessed_on: string; type_code: string; is_published: boolean;
  approval: "draft" | "submitted" | "returned"; approval_note: string | null };

type AssessmentRow = { id: number; name: string; max_marks: number; assessed_on: string; is_published: boolean; approval: string | null; approval_note: string | null; assessment_type: unknown };

export async function getAssessments(sectionId: number, subjectId: number, yearId: number): Promise<AssessmentOpt[]> {
  const db = await untyped();
  const { data } = await exam(db)
    .from("assessment")
    .select("id, name, max_marks, assessed_on, is_published, approval, approval_note, assessment_type:assessment_type_id(code)")
    .eq("section_id", sectionId)
    .eq("subject_id", subjectId)
    .eq("academic_year_id", yearId)
    .order("assessed_on", { ascending: true });
  return ((data ?? []) as AssessmentRow[]).map((a) => ({
    id: a.id, name: a.name, max_marks: Number(a.max_marks), assessed_on: a.assessed_on,
    is_published: !!a.is_published,
    approval: (a.approval ?? "draft") as AssessmentOpt["approval"], approval_note: a.approval_note ?? null,
    type_code: (a.assessment_type as unknown as { code: string } | null)?.code ?? "",
  }));
}

export async function getAssessmentMarks(assessmentId: number) {
  const supabase = await createClient();
  const { data } = await exam(supabase)
    .from("mark")
    .select("student_id, marks_obtained, is_absent, is_exempt" as "student_id, marks_obtained, is_absent")
    .eq("assessment_id", assessmentId);
  const map = new Map<number, { marks: number | null; absent: boolean; exempt: boolean }>();
  for (const r of (data ?? []) as unknown as { student_id: number; marks_obtained: number | null; is_absent: boolean; is_exempt: boolean }[])
    map.set(r.student_id, { marks: r.marks_obtained == null ? null : Number(r.marks_obtained), absent: r.is_absent, exempt: !!r.is_exempt });
  return map;
}
