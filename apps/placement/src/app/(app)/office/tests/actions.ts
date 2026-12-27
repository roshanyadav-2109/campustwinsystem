"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { str, istInput } from "@/lib/drive";
import { audienceFrom } from "@/lib/tests";
import type { ActionResult } from "@/components/action-form";

type Prev = ActionResult;
const num = (f: FormData, k: string) => { const n = Number(f.get(k)); return Number.isInteger(n) && n > 0 ? n : null; };
const done = (ok: string): ActionResult => { revalidatePath("/office/tests", "layout"); return { ok }; };

export async function saveTest(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const id = num(f, "id");
  const p = { title: str(f, "title"), kind: str(f, "kind"), description: str(f, "description"), training_id: str(f, "training_id"),
    duration_min: str(f, "duration_min"), negative_marking: str(f, "negative_marking"), pass_mark: str(f, "pass_mark"),
    opens_at: istInput(f.get("opens_at")) ?? "", closes_at: istInput(f.get("closes_at")) ?? "", max_attempts: str(f, "max_attempts"),
    shuffle: f.get("shuffle") === "1", leaderboard: f.get("leaderboard") === "1", show_key_after_close: f.get("show_key") === "1", audience: audienceFrom(f) };
  if (!p.title) return { error: "Give the test a title." };
  const { data, error } = await loose(db).rpc("test_save", { p_org: org.id, p_id: id, p });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/office/tests", "layout");
  return id ? { ok: "Saved." } : { ok: "Test added. Now choose its questions.", go: `/office/tests/${data}` };
}

export async function setQuestions(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const qs = f.getAll("q").map(Number).filter((n) => Number.isInteger(n) && n > 0);
  const { data, error } = await loose(db).rpc("test_set_questions", { p_org: org.id, p_test: num(f, "test"), p_questions: qs });
  return error ? { error: friendly(error.message) } : done(`${data} questions in the test.`);
}

export async function pickRandom(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const { data, error } = await loose(db).rpc("test_pick_random", { p_org: org.id, p_test: num(f, "test"), p_topic: str(f, "topic") || null, p_n: num(f, "n") ?? 10,
    p_difficulty: str(f, "difficulty") || null });
  return error ? { error: friendly(error.message) } : done(`${data} questions added.`);
}

export async function setTestStatus(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const s = str(f, "status");
  const { error } = await loose(db).rpc("test_set_status", { p_org: org.id, p_test: num(f, "test"), p_status: s });
  return error ? { error: friendly(error.message) } : done(s === "published" ? "The test is open to students." : s === "closed" ? "The test is closed." : "Back to draft.");
}

function questionFrom(f: FormData) {
  const kind = str(f, "kind") || "single";
  const options = [1, 2, 3, 4, 5, 6].map((i) => str(f, `opt${i}`)).filter(Boolean);
  let answer: unknown;
  if (kind === "numeric") answer = { value: Number(str(f, "value")), tolerance: Number(str(f, "tolerance")) || 0 };
  else if (kind === "true_false") answer = [str(f, "tf") === "false" ? 1 : 0];
  else answer = f.getAll("right").map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n < options.length);
  return { topic: str(f, "topic"), kind, body: str(f, "body"), options, answer, explanation: str(f, "explanation"), marks: str(f, "marks") || "1",
    difficulty: str(f, "difficulty") || "medium", active: f.has("id") ? f.get("active") === "1" : true };
}

export async function saveQuestion(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const q = questionFrom(f);
  if (q.kind !== "numeric" && q.kind !== "true_false" && !(q.answer as number[]).length) return { error: "Tick the right option." };
  const { error } = await loose(db).rpc("qb_save", { p_org: org.id, p_id: num(f, "id"), p: q });
  return error ? { error: friendly(error.message) } : done(num(f, "id") ? "Question saved." : "Question added.");
}

