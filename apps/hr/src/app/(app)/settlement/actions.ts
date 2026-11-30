"use server";
import { actor, done, intOrNull, numOrNull, str } from "@/lib/act";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

async function call(fn: string, args: Record<string, unknown>, ok: string, go?: string): Promise<ActionResult> {
  const { ldb } = await actor();
  const { error } = await ldb.rpc(fn, args);
  return error ? { error: friendly(error.message) } : { ...done(ok), go };
}

export async function calculateFf(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb } = await actor();
  const sep = intOrNull(str(f, "sep"));
  const { error } = await ldb.rpc("calculate_ff", { p_sep: sep, p_last_wage: numOrNull(str(f, "last_wage")), p_bonus_pct: numOrNull(str(f, "bonus_pct")) });
  return error ? { error: friendly(error.message) } : done("Settlement calculated.");
}
export async function addFfLine(_: ActionResult, f: FormData): Promise<ActionResult> {
  const amount = numOrNull(str(f, "amount"));
  if (!amount) return { error: "Enter the amount." };
  return call("add_ff_line", { p_ff: intOrNull(str(f, "ff")), p_kind: str(f, "kind"), p_label: str(f, "label"), p_amount: amount, p_taxable: f.get("taxable") === "on", p_reason: str(f, "reason") }, "Line added.");
}
export const removeFfLine = async (_: ActionResult, f: FormData) => call("remove_ff_line", { p_line: intOrNull(str(f, "line")) }, "Line removed.");
export const submitFf = async (_: ActionResult, f: FormData) => call("submit_ff", { p_ff: intOrNull(str(f, "ff")) }, "Submitted for approval.");
export const sendBackFf = async (_: ActionResult, f: FormData) => call("send_back_ff", { p_ff: intOrNull(str(f, "ff")), p_note: str(f, "note") || null }, "Sent back.");
export const approveFf = async (_: ActionResult, f: FormData) => call("approve_ff", { p_ff: intOrNull(str(f, "ff")) }, "Approved. Claims and loans in it are settled.");
export const markFfPaid = async (_: ActionResult, f: FormData) => call("mark_ff_paid", { p_ff: intOrNull(str(f, "ff")), p_ref: str(f, "ref") || null }, "Marked paid.");
