"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

export async function saveRetention(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const months = Number(String(f.get("months") ?? ""));
  if (!Number.isInteger(months) || months < 1 || months > 120) return { error: "Keep candidates for 1 to 120 months." };
  const { error } = await loose(ctx.db).rpc("set_candidate_retention", { p_org: ctx.org.id, p_months: months });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/settings/data-protection");
  return { ok: "Retention saved." };
}
