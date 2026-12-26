"use server";
import { revalidatePath } from "next/cache";
import { feeCtx, isDay, type FeeCaps } from "@/lib/fees";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

// Payer edit, transfer, leaving and reminders (0341d). The database checks the fee role and the approval rules again.
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const idOf = (s: string) => (/^\d{1,15}$/.test(s) ? Number(s) : null);
const done = (ok: string, go?: string): ActionResult => { revalidatePath("/", "layout"); return { ok, go }; };
const waiting = (id: number): ActionResult => done(`Sent for approval (request ${id}). Another person approves it under Approvals; then do this again to complete it.`);
const rs = "Your plan has ended, so nothing can be changed. The owner or finance head chooses a plan under Settings.";

async function call(need: keyof FeeCaps, fn: string, args: Record<string, unknown>) {
  const ctx = await feeCtx(need);
  if (ctx.readOnly) return { error: rs as string, data: null as unknown, ctx };
  const { data, error } = await loose(ctx.db).rpc(fn, { p_org: ctx.org.id, ...args });
  return { error: error ? friendly(error.message) : null, data: data as unknown, ctx };
}

export async function updatePayer(_: ActionResult, f: FormData): Promise<ActionResult> {
  const id = idOf(str(f, "payer_id"));
  if (!id) return { error: "Unknown student." };
  const doc: Record<string, string> = {};
  for (const k of ["name", "admission_no", "class_key", "section", "category", "guardian_name", "phone", "email"]) doc[k] = str(f, k);
  const r = await call("setup", "payer_update", { p_payer: id, p_doc: doc });
  return r.error ? { error: r.error } : done("Saved.");
}

export async function transferPayer(_: ActionResult, f: FormData): Promise<ActionResult> {
  const id = idOf(str(f, "payer_id")), st = idOf(str(f, "structure_id")), on = str(f, "effective");
  if (!id || !st) return { error: "Choose the new fee structure." };
  if (!isDay(on)) return { error: "Choose the date the move takes effect." };
  const r = await call("setup", "payer_transfer", { p_payer: id, p_structure: st, p_effective: on, p_prorate: f.get("prorate") === "on", p_reason: str(f, "reason") });
  if (r.error) return { error: r.error };
  const j = r.data as { pending?: number; cancelled?: number; cancelled_amount?: number; billed?: number; credit_not_paid?: number };
  if (j.pending) return waiting(j.pending);
  const extra = Number(j.credit_not_paid) > 0 ? ` The new structure is cheaper by ${j.credit_not_paid} for the rest of the term; nothing was paid back automatically, use Refund or Waive if it is due.` : "";
  return done(`Moved. ${j.cancelled} old bill(s) cancelled (${j.cancelled_amount}), ${j.billed} billed under the new structure.${extra}`);
}

export async function markLeft(_: ActionResult, f: FormData): Promise<ActionResult> {
  const id = idOf(str(f, "payer_id")), on = str(f, "left_on");
  if (!id) return { error: "Unknown student." };
  if (!isDay(on)) return { error: "Choose the last day." };
  const r = await call("setup", "payer_mark_left", { p_payer: id, p_date: on, p_reason: str(f, "reason") });
  if (r.error) return { error: r.error };
  const j = r.data as { cancelled: number; cancelled_amount: number };
  return done(`Marked as left. ${j.cancelled} future bill(s) cancelled (${j.cancelled_amount}). Settle the balance below.`);
}

export async function reactivatePayer(_: ActionResult, f: FormData): Promise<ActionResult> {
  const id = idOf(str(f, "payer_id"));
  if (!id) return { error: "Unknown student." };
  const r = await call("setup", "payer_reactivate", { p_payer: id });
  return r.error ? { error: r.error } : done("The student is active again.");
}

export async function settleLeft(_: ActionResult, f: FormData): Promise<ActionResult> {
  const id = idOf(str(f, "payer_id")), action = str(f, "action");
  if (!id || !["apply_advance", "waive_dues", "refund"].includes(action)) return { error: "Choose a step." };
  const books = (await feeCtx("setup")).books;
  if (action === "refund" && books && !idOf(str(f, "account_id"))) return { error: "Choose the account the refund is paid from." };
  const r = await call("setup", "payer_left_settle", { p_payer: id, p_action: action, p_account: books ? idOf(str(f, "account_id")) : null, p_reason: str(f, "reason") });
  if (r.error) return { error: r.error };
  const j = r.data as { done?: number; waiting?: number; applied?: number };
  if (action === "apply_advance") return done(`Advance applied: ${j.applied ?? 0}.`);
  return done(`${j.done ?? 0} done${j.waiting ? `, ${j.waiting} waiting for approval (approve, then press this again)` : ""}.`);
}

export async function recordReminders(payers: number[], asOf: string, ahead: number): Promise<ActionResult> {
  if (!payers.length || payers.length > 200 || !isDay(asOf)) return { error: "Nothing to record." };
  const r = await call("collect", "fee_reminder_log", { p_payers: payers, p_as_of: asOf, p_ahead: ahead });
  return r.error ? { error: r.error } : done(`Recorded ${r.data} letters as printed.`);
}
