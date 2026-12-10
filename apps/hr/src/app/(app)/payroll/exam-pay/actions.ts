"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fr } from "@/lib/time";
import { DUTIES } from "@/lib/exam-pay";
import type { ActionResult } from "@/components/action-form";

// Exam duty pay (0934). Duties arrive from CampusTwin's exam cell; the database functions check every role
// (Payroll or the HR Head, never one's own pay) and do the work.
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const ids = (f: FormData) => f.getAll("item").map(String).filter((x) => /^\d+$/.test(x)).map(Number);
const done = (ok: string): ActionResult => { revalidatePath("/", "layout"); return { ok }; };

export async function saveExamPay(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const rates: Record<string, string> = {};
  for (const d of DUTIES) {
    const v = str(f, `rate_${d}`);
    if (v && !/^\d{1,6}(\.\d{1,2})?$/.test(v)) return { error: "Rates are amounts in rupees." };
    rates[d] = v;
  }
  const mode = str(f, "mode");
  const { error } = await loose(db).rpc("exam_pay_save", { p_org: org.id, p_mode: mode, p_rates: rates });
  return error ? { error: fr(error.message) } : done("Saved.");
}

export async function approveExamPay(_: ActionResult, f: FormData): Promise<ActionResult> {
  const items = ids(f);
  if (!items.length) return { error: "Tick the lines to approve." };
  const { db, org } = await getCtx();
  const { data, error } = await loose(db).rpc("exam_pay_approve", { p_org: org.id, p_items: items });
  return error ? { error: fr(error.message) } : done(`${Number(data ?? 0)} lines approved.`);
}

export async function unapproveExamPay(_: ActionResult, f: FormData): Promise<ActionResult> {
  const items = ids(f);
  if (!items.length) return { error: "Nothing to undo." };
  const { db, org } = await getCtx();
  const { data, error } = await loose(db).rpc("exam_pay_unapprove", { p_org: org.id, p_items: items });
  return error ? { error: fr(error.message) } : done(Number(data ?? 0) ? "Approval undone." : "Nothing to undo: it is paid or in a payout.");
}

export async function markExamPayPaid(_: ActionResult, f: FormData): Promise<ActionResult> {
  const batch = Number(str(f, "batch"));
  const on = str(f, "paid_on");
  if (!batch) return { error: "Open an exam first." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(on)) return { error: "Choose the date of payment." };
  const { db, org } = await getCtx();
  const { error } = await loose(db).rpc("exam_pay_mark_paid", { p_org: org.id, p_batch: batch, p_paid_on: on, p_ref: str(f, "ref") || null });
  return error ? { error: fr(error.message) } : done("Payout recorded.");
}
