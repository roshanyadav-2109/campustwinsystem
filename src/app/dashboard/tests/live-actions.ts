"use server";
// The live quiz in class (1136). The database decides who may run it and who may answer.
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import type { HostView, LiveView } from "@/components/tests/live-types";

type R = { ok: true; message?: string; id?: number } | { ok: false; error: string };
const clean = (e: { message?: string; code?: string }, fallback: string) => (e.code === "P0001" && e.message && e.message.length < 200 ? `${e.message}.` : fallback);

export async function makeQuiz(p: { subjectId: number; sections: number[]; title: string; seconds: number; questions: number[] }): Promise<R> {
  if (!p.sections.length) return { ok: false, error: "Choose a class." };
  if (p.sections.length > 20) return { ok: false, error: "Choose up to 20 classes." };
  const { data, error } = await (await createClient()).rpc("live_quiz_make" as never, { p_subject: p.subjectId, p_sections: p.sections, p_title: p.title, p_seconds: p.seconds, p_questions: p.questions } as never);
  if (error) return { ok: false, error: clean(error, "Could not make the quiz. Try again.") };
  revalidatePath("/dashboard/tests");
  return { ok: true, id: Number(data) };
}
export async function removeQuiz(id: number): Promise<R> {
  const { error } = await (await createClient()).rpc("live_quiz_remove" as never, { p_id: id } as never);
  if (error) return { ok: false, error: clean(error, "Could not remove the quiz. Try again.") };
  revalidatePath("/dashboard/tests");
  return { ok: true, message: "Quiz removed." };
}
export async function moveQuiz(id: number, to: "next" | "show" | "end"): Promise<R> {
  const { error } = await (await createClient()).rpc("live_quiz_move" as never, { p_id: id, p_to: to } as never);
  return error ? { ok: false, error: clean(error, "Could not move on. Try again.") } : { ok: true };
}
/** The teacher's screen; null when they may not run it. undefined: could not be read just now. */
export async function hostView(id: number): Promise<HostView | null | undefined> {
  const { data, error } = await (await createClient()).rpc("live_quiz_host" as never, { p_id: id } as never);
  return error ? undefined : ((data ?? null) as unknown as HostView | null);
}
/** The quiz running in the student's class now, or null. */
export async function liveNow(): Promise<LiveView | null | undefined> {
  const { data, error } = await (await createClient()).rpc("live_quiz_now" as never);
  return error ? undefined : ((data ?? null) as unknown as LiveView | null);
}
export async function answerQuiz(id: number, seq: number, picked: number[]): Promise<R> {
  const { error } = await (await createClient()).rpc("live_quiz_answer" as never, { p_id: id, p_seq: seq, p_picked: picked } as never);
  return error ? { ok: false, error: clean(error, "Your answer was not saved. Try again.") } : { ok: true };
}
