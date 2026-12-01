"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

export async function issueCard(): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const { error } = await loose(db).rpc("issue_card", { p_org: org.id });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/card");
  return { ok: "Your card is ready." };
}
