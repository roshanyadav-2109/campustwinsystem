"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

// The database functions check the head's role again and refuse a locked or foreign session (1166).
export async function lockSession(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx(), id = Number(f.get("id")), lock = f.get("lock") === "1";
  if (!ctx.isHead || !Number.isInteger(id)) return { error: "Only an admissions head can do this." };
  const { error } = await loose(ctx.db).rpc("lock_session", { p_org: ctx.org.id, p_id: id, p_lock: lock });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/", "layout");
  return { ok: lock ? "Session locked." : "Session open again." };
}

export type CarryPick = { from: number; to: number; leave: string[]; programme_id: string; temperature: string; keep_owner: boolean };
const pick = (p: CarryPick) => ({ leave: p.leave.map(String).slice(0, 12), programme_id: String(p.programme_id ?? ""), temperature: String(p.temperature ?? ""), keep_owner: !!p.keep_owner });
export async function countCarry(p: CarryPick): Promise<{ error?: string; go?: number; all?: number; admitted?: number; elsewhere?: number }> {
  const ctx = await getCtx();
  const { data, error } = await loose(ctx.db).rpc("carry_count", { p_org: ctx.org.id, p_from: Number(p.from), p_to: Number(p.to), p: pick(p) });
  return error ? { error: friendly(error.message) } : data;
}
/** One round of up to 500 people; the form calls it again while some are left. */
export async function carryForward(p: CarryPick): Promise<{ error?: string; done?: number; left?: number }> {
  const ctx = await getCtx();
  const { data, error } = await loose(ctx.db).rpc("carry_forward", { p_org: ctx.org.id, p_from: Number(p.from), p_to: Number(p.to), p: pick(p) });
  if (error) return { error: friendly(error.message) };
  if (!data.left) revalidatePath("/", "layout");
  return data;
}
