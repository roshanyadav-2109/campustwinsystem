"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { sweepAll } from "@/lib/r2-queue";
import type { ActionResult } from "@/components/action-form";

// Eternity's own team only. The database refuses anyone else; the check here
// just gives a clear message.
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const UUID = /^[0-9a-f-]{36}$/;
const monthOrNull = (s: string) => (/^\d{4}-\d{2}$/.test(s) ? s + "-01" : null);

const done = (ok: string): ActionResult => {
  revalidatePath("/console", "layout");
  return { ok };
};

async function call(fn: string, args: Record<string, unknown>, ok: string): Promise<ActionResult> {
  const ctx = await getCtx();
  if (!ctx.billing.platformOwner) return { error: "Only the Eternity team can do this." };
  const { error } = await loose(ctx.db).rpc(fn, args);
  return error ? { error: friendly(error.message) } : done(ok);
}

const org = (f: FormData) => str(f, "org");
const noOrg: ActionResult = { error: "Organisation not found." };

export async function extendTrial(_: ActionResult, f: FormData): Promise<ActionResult> {
  if (!UUID.test(org(f))) return noOrg;
  return call("console_extend_trial", { p_org: org(f), p_days: Number(str(f, "days")) }, "Trial extended.");
}
export async function setPlan(_: ActionResult, f: FormData): Promise<ActionResult> {
  if (!UUID.test(org(f))) return noOrg;
  return call("console_set_plan", { p_org: org(f), p_plan: str(f, "plan") }, "Plan changed.");
}
export async function suspendOrg(_: ActionResult, f: FormData): Promise<ActionResult> {
  if (!UUID.test(org(f))) return noOrg;
  return call("console_suspend", { p_org: org(f), p_reason: str(f, "reason") || null }, "Suspended.");
}
export async function reactivateOrg(_: ActionResult, f: FormData): Promise<ActionResult> {
  if (!UUID.test(org(f))) return noOrg;
  return call("console_reactivate", { p_org: org(f) }, "Reactivated.");
}
export async function raiseInvoice(_: ActionResult, f: FormData): Promise<ActionResult> {
  if (!UUID.test(org(f))) return noOrg;
  return call("console_raise_invoice", { p_org: org(f), p_month: monthOrNull(str(f, "month")) }, "Invoice raised.");
}
export async function raiseAll(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  if (!ctx.billing.platformOwner) return { error: "Only the Eternity team can do this." };
  const { data, error } = await loose(ctx.db).rpc("console_raise_all", { p_month: monthOrNull(str(f, "month")) });
  return error ? { error: friendly(error.message) } : done(`${data ?? 0} invoice(s) raised.`);
}
export async function recordPayment(_: ActionResult, f: FormData): Promise<ActionResult> {
  const id = Number(str(f, "invoice"));
  if (!Number.isInteger(id)) return { error: "Invoice not found." };
  const paid = str(f, "paid_on");
  return call("console_record_payment", { p_invoice: id, p_method: str(f, "method"), p_ref: str(f, "ref"), p_paid_on: /^\d{4}-\d{2}-\d{2}$/.test(paid) ? paid : null }, "Payment recorded. The account is active.");
}
export async function voidInvoice(_: ActionResult, f: FormData): Promise<ActionResult> {
  const id = Number(str(f, "invoice"));
  if (!Number.isInteger(id)) return { error: "Invoice not found." };
  return call("console_void_invoice", { p_invoice: id, p_note: str(f, "note") || null }, "Invoice voided.");
}

// Clears a batch of queued stored files (failed deletes and unfinished uploads older than a day) across all customers.
export async function sweepFiles(): Promise<ActionResult> {
  const ctx = await getCtx();
  if (!ctx.billing.platformOwner) return { error: "Only the Eternity team can do this." };
  try {
    const r = await sweepAll(ctx.db, 40);
    return done(`${r.removed} file(s) removed${r.failed ? `, ${r.failed} could not be removed and will be retried` : ""}.`);
  } catch (e) {
    return { error: friendly(e instanceof Error ? e.message : "Could not clear files.") };
  }
}
