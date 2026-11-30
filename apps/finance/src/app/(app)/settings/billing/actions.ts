"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

export async function choosePlan(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  if (!ctx.isOwner) return { error: "Only the account owner can change the plan." };
  const { error } = await loose(ctx.db).rpc("choose_plan", { p_org: ctx.org.id, p_plan: String(f.get("plan") ?? "") });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/settings/billing");
  return { ok: "Plan changed. It applies from your next invoice." };
}
