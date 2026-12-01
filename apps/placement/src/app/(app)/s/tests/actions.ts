"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

// Mock tests: the database keeps the clock and the answer key. These only pass answers through.

export async function startTest(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const { data, error } = await loose(db).rpc("test_start", { p_org: org.id, p_test: Number(f.get("test")) });
  if (error) return { error: friendly(error.message) };
  return { go: `/s/tests/take/${(data as { attempt: number }).attempt}` };
}

// Called by the test page (client) every time an answer changes. Returns the seconds left according to the server.
export async function saveAnswers(attempt: number, answers: Record<string, unknown>): Promise<{ ok: boolean; seconds_left?: number; finished?: boolean; error?: string }> {
  const { db, org } = await getCtx();
  const { data, error } = await loose(db).rpc("test_answer", { p_org: org.id, p_attempt: attempt, p_answers: answers });
  if (error) return { ok: false, error: friendly(error.message) };
  const d = data as { seconds_left: number; finished?: boolean };
  return { ok: true, seconds_left: d.seconds_left, finished: !!d.finished };
}

export async function submitTest(attempt: number, answers: Record<string, unknown>): Promise<{ ok: boolean; error?: string }> {
  const { db, org } = await getCtx();
  const { error } = await loose(db).rpc("test_submit", { p_org: org.id, p_attempt: attempt, p_answers: answers });
  revalidatePath("/s/tests");
  return error ? { ok: false, error: friendly(error.message) } : { ok: true };
}

export async function boardOpt(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const on = f.get("on") === "1";
  const { error } = await loose(db).rpc("test_board_opt", { p_org: org.id, p_attempt: Number(f.get("attempt")), p_on: on });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/s/tests", "layout");
  return { ok: on ? "You appear on the leaderboard." : "You are off the leaderboard." };
}
