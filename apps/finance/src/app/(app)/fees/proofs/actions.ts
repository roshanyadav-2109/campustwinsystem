"use server";
import { revalidatePath } from "next/cache";
import { feeCtx } from "@/lib/fees";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

// Payment proofs sent from CampusTwin (1085). The database checks the fee role, the campus, the amount and the dues again,
// and records the money through the same receipt functions as the counter.
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

export async function approveProof(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await feeCtx("collect");
  if (ctx.readOnly) return { error: "Your plan has ended, so nothing can be changed. The owner or finance head chooses a plan under Settings." };
  const amount = Number(str(f, "amount").replace(/,/g, ""));
  if (!(amount > 0)) return { error: "Enter the amount you see on the proof." };
  const { data, error } = await loose(ctx.db).rpc("proof_approve", { p_org: ctx.org.id, p_id: Number(str(f, "id")), p_amount: amount });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/", "layout");
  return { ok: `Approved. Receipt ${(data as { receipt_no: string }).receipt_no}.` };
}

export async function refuseProof(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await feeCtx("collect");
  if (!str(f, "reason")) return { error: "Write why it is refused." };
  const { error } = await loose(ctx.db).rpc("proof_refuse", { p_org: ctx.org.id, p_id: Number(str(f, "id")), p_reason: str(f, "reason") });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/fees/proofs");
  return { ok: "Refused. The student sees the reason." };
}
