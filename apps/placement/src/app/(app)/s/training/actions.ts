"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

export async function joinTraining(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const join = f.get("join") === "1";
  const { data, error } = await loose(db).rpc("training_join", { p_org: org.id, p_training: Number(f.get("id")), p_join: join });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/s/training");
  return { ok: data === "waitlisted" ? "The training is full: you are on the waiting list." : join ? "You are enrolled." : "You have left the training." };
}

export async function checkIn(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const { data, error } = await loose(db).rpc("training_checkin", { p_org: org.id, p_code: String(f.get("code") ?? "") });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/s/training");
  const d = data as { training: string; session: string };
  return { ok: `Marked present: ${d.training} (${d.session}).` };
}
