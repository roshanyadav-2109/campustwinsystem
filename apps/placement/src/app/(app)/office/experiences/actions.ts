"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { str } from "@/lib/drive";
import type { ActionResult } from "@/components/action-form";

// TPO head or a coordinator for that company; the database decides (1100).
export async function decideExperience(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const approve = str(f, "decision") === "approve";
  const { error } = await loose(db).rpc("experience_decide", { p_org: org.id, p_id: Number(f.get("id")), p_approve: approve, p_reason: str(f, "reason") || null });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/office/experiences");
  return { ok: approve ? "Published." : "Sent back to the student." };
}
