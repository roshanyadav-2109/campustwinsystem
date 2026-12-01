// Package E: training and mock test labels and helpers.
export const TRAINING_KIND: Record<string, string> = {
  aptitude: "Aptitude", soft_skills: "Soft skills", coding: "Coding", interview_prep: "Interview preparation", company_specific: "Company specific", other: "Other",
};
export const TRAINING_STATUS: Record<string, string> = { planned: "Planned", open: "Open for enrolment", ongoing: "Running", completed: "Completed", cancelled: "Cancelled" };
export const TRAINING_MODE: Record<string, string> = { in_person: "In person", online: "Online", hybrid: "Hybrid" };
export const ENROL_STATUS: Record<string, string> = { enrolled: "Enrolled", waitlisted: "Waiting list", withdrawn: "Withdrawn", completed: "Completed" };
export const TEST_KIND: Record<string, string> = { aptitude: "Aptitude", technical: "Technical", verbal: "Verbal", coding_mcq: "Coding (multiple choice)", company_specific: "Company specific", mixed: "Mixed" };
export const TEST_STATUS: Record<string, string> = { draft: "Draft", published: "Open", closed: "Closed" };
export const Q_KIND: Record<string, string> = { single: "One right option", multi: "Several right options", numeric: "Number", true_false: "True or false" };
export const ATTEMPT_STATUS: Record<string, string> = { in_progress: "Running", submitted: "Submitted", timed_out: "Time ran out" };

export type PaperQuestion = { id: number; topic: string; kind: "single" | "multi" | "numeric" | "true_false"; body: string; marks: number; options: { i: number; text: string }[] };
export type Paper = { attempt: number; test: string; deadline_at: string; seconds_left: number; negative_marking: number; answers: Record<string, unknown>; questions: PaperQuestion[] };
export type Audience = { programmes?: string[]; branches?: string[]; campuses?: string[]; batch_years?: number[] } | null;

// "BTech, MBA" -> ["BTech", "MBA"]
export const listOf = (v: FormDataEntryValue | null) => String(v ?? "").split(/[,\n]/).map((x) => x.trim()).filter(Boolean).slice(0, 50);
export function audienceFrom(f: FormData) {
  return { programmes: listOf(f.get("programmes")), branches: listOf(f.get("branches")), campuses: listOf(f.get("campuses")), batch_years: listOf(f.get("batch_years")) };
}
export function audienceText(a: Audience): string {
  if (!a) return "All students";
  const parts = [a.programmes?.join(", "), a.branches?.join(", "), a.campuses?.join(", "), a.batch_years?.join(", ")].filter(Boolean);
  return parts.length ? parts.join(" · ") : "All students";
}
