"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

// The alumni office only; the database decides (1103).
export async function askToConfirm(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const { data, error } = await loose(db).rpc("details_ask", { p_org: org.id, p_months: Number(f.get("months")) || 12 });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/office/current");
  return { ok: `Asked ${data} alumni.` };
}
