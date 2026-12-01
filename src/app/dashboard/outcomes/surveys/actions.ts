"use server";
import { createClient } from "@/lib/supabase/server";
import { getSession } from "@/lib/session";

// A student's course-exit and programme-exit surveys (0491). Anonymous: the database keeps who answered apart
// from what was answered, and staff see only counts and averages.
export type StudentSurvey = { id: number; title: string; scale_max: number; open: boolean; done: boolean; items: { id: number; prompt: string }[] };
const clean = (e: { message?: string; code?: string } | null) =>
  e?.message && e.code === "P0001" && e.message.length < 300 ? e.message : "Could not do that just now. Try again in a little while.";

export async function openSurvey(id: number): Promise<{ ok: true; data: StudentSurvey } | { ok: false; error: string }> {
  const s = await getSession();
  if (!s || !s.school.higherEd || !s.studentId) return { ok: false, error: "Surveys are for college and university students." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("obe_student_survey" as never, { p_id: id } as never);
  return error ? { ok: false, error: clean(error) } : { ok: true, data: data as unknown as StudentSurvey };
}

export async function submitSurvey(id: number, ratings: Record<string, number>): Promise<{ ok: true } | { ok: false; error: string }> {
  const s = await getSession();
  if (!s || !s.school.higherEd || !s.studentId) return { ok: false, error: "Surveys are for college and university students." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("obe_submit_student_survey" as never, { p_id: id, p_ratings: ratings } as never);
  return error ? { ok: false, error: clean(error) } : { ok: true };
}
