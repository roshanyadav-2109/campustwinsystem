"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

export async function saveScoreRule(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  if (!ctx.isHead) return { error: "Only an admissions head changes scoring rules." };
  const p = { id: str(f, "id") || null, label: str(f, "label"), field: str(f, "field"), op: str(f, "op"), value: str(f, "value"), points: str(f, "points"), is_active: f.get("is_active") === "on" };
  if (p.label.length < 2) return { error: "Give the rule a name." };
  if (!/^-?\d{1,2}$/.test(p.points) || Math.abs(Number(p.points)) > 50) return { error: "Points are a whole number from -50 to 50." };
  if (p.op !== "yes" && !p.value) return { error: "Enter the value to compare with." };
  const { error } = await loose(ctx.db).rpc("save_score_rule", { p_org: ctx.org.id, p });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/setup/scoring");
  return { ok: p.id ? "Rule saved." : "Rule added." };
}

export async function deleteScoreRule(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const id = str(f, "id");
  if (!/^\d{1,18}$/.test(id)) return { error: "Rule not found." };
  const { error } = await loose(ctx.db).rpc("delete_score_rule", { p_org: ctx.org.id, p_id: Number(id) });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/setup/scoring");
  return { ok: "Rule deleted." };
}

export async function rescoreAll(_: ActionResult): Promise<ActionResult> {
  const ctx = await getCtx();
  if (!ctx.isHead) return { error: "Only an admissions head rescores enquiries." };
  const { data, error } = await loose(ctx.db).rpc("rescore", { p_org: ctx.org.id });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/", "layout");
  return { ok: `${data ?? 0} enquiries scored again.` };
}
