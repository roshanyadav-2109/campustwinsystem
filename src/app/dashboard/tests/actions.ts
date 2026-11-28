"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getSession } from "@/lib/session";

type R<T = undefined> = ({ ok: true; message?: string } & (T extends undefined ? object : { data: T })) | { ok: false; error: string };
const clean = (e: { message: string; code?: string } | null, f: string) => (e && (e.code === "P0001" || (e.message.length < 160 && !/violates|function|relation|column/.test(e.message))) ? e.message : f);
const PATH = "/dashboard/tests";

export type Kind = "single" | "multi" | "dropdown" | "truefalse" | "number" | "text" | "short";
export type QuestionIn = { kind: Kind; prompt: string; options: string[]; answer: unknown; marks: number; negative: number; hint?: string | null; feedback?: string | null; required?: boolean; section_title?: string | null; section_note?: string | null; image_url?: string | null };
export type TestIn = { subject_id: number; section_ids: number[]; title: string; instructions: string; opens_at: string; closes_at: string; minutes: number; attempts: number; shuffle: boolean; show_answers: string; questions: QuestionIn[];
  shuffle_options?: boolean; one_per_page?: boolean; no_back?: boolean; access_code?: string | null; max_leaves?: number | null; pass_marks?: number | null; pick_count?: number | null; done_message?: string | null };

export async function saveTest(id: number | null, t: TestIn): Promise<R<number>> {
  if (!t.title.trim()) return { ok: false, error: "Give the test a title." };
  if (!t.section_ids.length) return { ok: false, error: "Choose at least one section." };
  if (!(t.minutes >= 1 && t.minutes <= 600)) return { ok: false, error: "The time limit is 1 to 600 minutes." };
  const imgs = t.questions.map((q) => q.image_url).filter(Boolean) as string[];
  if (imgs.length) {
    const session = await getSession();
    const { tenantPrefixForSchool, urlUnderPrefix } = await import("@/lib/r2");
    const prefix = await tenantPrefixForSchool(session?.schoolId ?? 0);
    if (imgs.some((u) => !urlUnderPrefix(u, prefix) || !u.includes("/tests/"))) return { ok: false, error: "A picture did not upload; add it again." };
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_test" as never, { p_id: id, p: t } as never);
  if (error) return { ok: false, error: clean(error, "Could not save the test.") };
  revalidatePath(PATH);
  return { ok: true, message: "Test saved.", data: Number(data) };
}
export async function publishTest(id: number, publish: boolean): Promise<R> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("publish_test" as never, { p_id: id, p_publish: publish } as never);
  if (error) return { ok: false, error: clean(error, "Could not change it.") };
  revalidatePath(PATH);
  return { ok: true, message: publish ? "Published: students can see it." : "Hidden from students." };
}
export type TakeQ = { id: number; kind: Kind; prompt: string; options: string[]; order: number[] | null; marks: number; negative: number; hint: string | null; required: boolean; section_title: string | null; section_note: string | null; image_url: string | null };
export type Started = { attempt: number; deadline: string; now?: string; title: string; instructions: string | null; answers: Record<string, unknown>; one_per_page: boolean; no_back: boolean;
  max_leaves: number | null; leaves: number; pos: number; count?: number; done_message: string | null; total: number; questions: TakeQ[] };
export async function startTest(id: number, code?: string): Promise<R<Started>> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("start_test" as never, { p_test: id, p_code: code ?? null } as never);
  if (error) return { ok: false, error: clean(error, "Could not start the test.") };
  const e = (data as { error?: string } | null)?.error;
  if (e) return { ok: false, error: e };
  return { ok: true, data: data as never };
}
export async function saveAnswer(attempt: number, question: number, value: unknown): Promise<R> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_test_answer" as never, { p_attempt: attempt, p_question: question, p_value: value ?? null } as never);
  if (error) return { ok: false, error: clean(error, "The answer was not saved.") };
  return { ok: true };
}
export async function submitTest(attempt: number): Promise<R<{ score: number; to_mark: number }>> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("submit_test" as never, { p_attempt: attempt } as never);
  if (error) return { ok: false, error: clean(error, "Could not submit.") };
  revalidatePath(PATH);
  return { ok: true, data: data as never };
}
export async function markShort(attempt: number, question: number, marks: number): Promise<R> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("mark_short_answer" as never, { p_attempt: attempt, p_question: question, p_marks: marks } as never);
  if (error) return { ok: false, error: clean(error, "Could not save the marks.") };
  revalidatePath(PATH);
  return { ok: true, message: "Marked." };
}
export async function reviewAttempt(attempt: number) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("review_attempt" as never, { p_attempt: attempt } as never);
  if (error) return null;
  return data as unknown as { score: number | null; to_mark: number; total: number | null; pass_marks: number | null; leaves: number; answers_shown: boolean; questions?: { id: number; kind: string; prompt: string; options: string[]; answer: unknown; marks: number; feedback: string | null; image_url: string | null; given: unknown; got: number | null }[] };
}

export async function testAdvance(attempt: number, pos: number): Promise<R> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("test_advance" as never, { p_attempt: attempt, p_pos: pos } as never);
  if (error) return { ok: false, error: clean(error, "Could not move on.") };
  return { ok: true };
}
export async function reportLeave(attempt: number): Promise<R<{ leaves: number; submitted: boolean; max?: number | null }>> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("report_test_leave" as never, { p_attempt: attempt } as never);
  if (error) return { ok: false, error: clean(error, "") };
  return { ok: true, data: data as never };
}
export type Summary = { responses: number; average: number | null; highest: number | null; lowest: number | null; passed: number | null; pass_marks: number | null; scores: [number, number][];
  questions: { id: number; kind: string; prompt: string; options: string[]; answer: unknown; marks: number; seen: number; answered: number; full: number; average: number | null; choices: number[] | null; common: [string, number][] | null }[] };
export async function testSummary(id: number): Promise<Summary | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("test_summary" as never, { p_test: id } as never);
  if (error) return null;
  return data as unknown as Summary;
}
export async function copyTest(id: number): Promise<R<number>> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("copy_test" as never, { p_id: id } as never);
  if (error) return { ok: false, error: clean(error, "Could not copy the test.") };
  revalidatePath(PATH);
  return { ok: true, message: "Copied: change the dates and publish when ready.", data: Number(data) };
}
// a picture for a question (public, unguessable name, under the institution's folder)
export async function signTestImage(contentType: string, size: number): Promise<{ ok: true; uploadUrl: string; url: string } | { ok: false; error: string }> {
  const session = await getSession();
  if (!session?.staffId) return { ok: false, error: "Only teachers can add pictures." };
  if (!["image/png", "image/jpeg", "image/webp", "image/gif"].includes(contentType)) return { ok: false, error: "Add a PNG, JPG, WebP or GIF picture." };
  if (size > 5 * 1024 * 1024) return { ok: false, error: "The picture is over 5 MB." };
  const { tenantPrefixForSchool, presignPut, publicUrl, extFromType } = await import("@/lib/r2");
  const key = `${await tenantPrefixForSchool(session.schoolId)}/tests/${crypto.randomUUID()}.${extFromType(contentType)}`;
  return { ok: true, uploadUrl: await presignPut(key), url: publicUrl(key) };
}
