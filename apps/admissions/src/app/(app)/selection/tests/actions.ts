"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

// Online entrance tests (1052). The database checks who may do each thing; these check the form and pass it on.
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const idOf = (f: FormData, k = "id") => { const v = str(f, k); return /^\d{1,18}$/.test(v) ? Number(v) : null; };

export async function saveQuestion(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const kind = str(f, "kind");
  const options = String(f.get("options") ?? "").split("\n").map((x) => x.trim()).filter(Boolean).slice(0, 8);
  let answer: unknown = null;
  if (kind === "single" || kind === "multi") {
    const nums = str(f, "right").split(/[ ,]+/).filter(Boolean).map((x) => Number(x) - 1);
    if (!nums.length || nums.some((n) => !Number.isInteger(n) || n < 0 || n >= options.length)) return { error: "Right option: type its number (1 for the first option); for several, separate with commas." };
    answer = nums;
  } else if (kind === "number") {
    const v = Number(str(f, "value")), tol = Number(str(f, "tol") || "0");
    if (!Number.isFinite(v) || !Number.isFinite(tol)) return { error: "Type the right number (and how far off still counts)." };
    answer = { value: v, tol };
  }
  const p = { id: idOf(f), pool: str(f, "pool"), kind, prompt: String(f.get("prompt") ?? "").trim(), options, answer, marks: str(f, "marks"), negative: str(f, "negative"), is_active: f.get("is_active") !== "off" };
  if (!p.pool) return { error: "Name the pool (for example Maths)." };
  if (p.prompt.length < 2) return { error: "Write the question." };
  const { error } = await loose(ctx.db).rpc("save_question", { p_org: ctx.org.id, p });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/selection/tests/questions");
  return { ok: p.id ? "Question saved." : "Question added." };
}

export async function saveTest(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const names = f.getAll("sec_name").map(String), pools = f.getAll("sec_pool").map(String), counts = f.getAll("sec_count").map(String);
  const sections = names.map((n, i) => ({ name: n.trim(), pool: (pools[i] ?? "").trim(), count: Number(counts[i] || 0) })).filter((s) => s.name || s.pool);
  if (sections.some((s) => !s.name || !s.pool || !Number.isInteger(s.count) || s.count < 1)) return { error: "Each section needs a name, a pool and how many questions." };
  const p = {
    id: idOf(f), name: str(f, "name"), instructions: str(f, "instructions"), duration_min: str(f, "duration_min"), sections, shuffle: f.get("shuffle") === "on",
    late_join_min: str(f, "late_join_min"), max_tab_switches: str(f, "max_tab_switches"), show_score: f.get("show_score") === "on",
    reschedule_hours: str(f, "reschedule_hours"), max_moves: str(f, "max_moves"), status: str(f, "status") || "draft",
  };
  if (p.name.length < 2) return { error: "Name the test." };
  const { data, error } = await loose(ctx.db).rpc("save_online_test", { p_org: ctx.org.id, p });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/selection/tests");
  return p.id ? { ok: "Test saved." } : { ok: "Test added.", go: `/selection/tests/${data}` };
}

export async function linkSlot(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const slot = idOf(f, "slot"), test = idOf(f, "test");
  if (!slot) return { error: "Slot not found." };
  const on = str(f, "on") === "1";
  const { error } = await loose(ctx.db).rpc("set_slot_test", { p_org: ctx.org.id, p_slot: slot, p_test: on ? test : null });
  if (error) return { error: friendly(error.message) };
  revalidatePath(`/selection/tests/${test}`);
  return { ok: on ? "This slot now runs the test." : "Slot taken off the test." };
}

export async function assignSlots(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const test = idOf(f, "test");
  if (!test) return { error: "Test not found." };
  const { data, error } = await loose(ctx.db).rpc("assign_test_slots", { p_org: ctx.org.id, p_test: test });
  if (error) return { error: friendly(error.message) };
  revalidatePath(`/selection/tests/${test}`);
  return { ok: `${Number(data ?? 0)} applicants given a slot.` };
}

export async function markWritten(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const attempt = idOf(f, "attempt"), test = idOf(f, "test");
  if (!attempt) return { error: "Not found." };
  const marks: Record<string, string> = {};
  for (const [k, v] of f.entries()) if (k.startsWith("m_") && String(v).trim() !== "") marks[k.slice(2)] = String(v).trim();
  const { error } = await loose(ctx.db).rpc("mark_written", { p_org: ctx.org.id, p_attempt: attempt, p: marks });
  if (error) return { error: friendly(error.message) };
  revalidatePath(`/selection/tests/${test}`);
  return { ok: "Marks saved. The test score is updated." };
}

export async function voidAttempt(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const attempt = idOf(f, "attempt"), test = idOf(f, "test");
  if (!attempt) return { error: "Not found." };
  const { error } = await loose(ctx.db).rpc("void_attempt", { p_org: ctx.org.id, p_attempt: attempt, p_reason: str(f, "reason") });
  if (error) return { error: friendly(error.message) };
  revalidatePath(`/selection/tests/${test}`);
  return { ok: "Result cancelled." };
}
