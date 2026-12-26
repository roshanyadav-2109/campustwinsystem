"use server";
import { actor, done, intOrNull, isDay, numOrNull, str } from "@/lib/act";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

async function call(fn: string, args: Record<string, unknown>, ok: string, go?: string): Promise<ActionResult> {
  const { ldb } = await actor();
  const { error } = await ldb.rpc(fn, args);
  return error ? { error: friendly(error.message) } : { ...done(ok), go };
}

export async function requestLoan(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { org, ldb } = await actor();
  const principal = numOrNull(str(f, "principal"));
  const tenure = intOrNull(str(f, "tenure"));
  const kind = str(f, "kind");
  if (!principal || !tenure) return { error: "Enter the amount and the number of instalments." };
  const { data, error } = await ldb.rpc("request_loan", {
    p_org: org.id, p_employee: intOrNull(str(f, "employee")), p_kind: kind, p_principal: principal, p_tenure: tenure, p_reason: str(f, "reason") || null,
  });
  return error ? { error: friendly(error.message) } : { ...done("Request made."), go: `/loans/${data}` };
}

export async function sanctionLoan(_: ActionResult, f: FormData): Promise<ActionResult> {
  const start = str(f, "start");
  if (!/^\d{4}-\d{2}$/.test(start)) return { error: "Choose the first deduction month." };
  const disbursed = str(f, "disbursed");
  if (disbursed && !isDay(disbursed)) return { error: "Check the date of payment." };
  return call("sanction_loan", {
    p_loan: intOrNull(str(f, "id")), p_rate: numOrNull(str(f, "rate")) ?? 0, p_tenure: intOrNull(str(f, "tenure")), p_method: str(f, "method") || "reducing",
    p_start: start + "-01", p_disbursed: disbursed || null, p_note: str(f, "note") || null,
  }, "Loan approved. Instalments will be cut from salary.");
}
export const rejectLoan = async (_: ActionResult, f: FormData) => call("reject_loan", { p_loan: intOrNull(str(f, "id")), p_note: str(f, "note") }, "Refused.", "/loans");
export const cancelLoan = async (_: ActionResult, f: FormData) => call("cancel_loan", { p_loan: intOrNull(str(f, "id")) }, "Request cancelled.", "/loans");
export async function forecloseLoan(_: ActionResult, f: FormData): Promise<ActionResult> {
  const on = str(f, "on");
  if (!isDay(on)) return { error: "Choose the date of payment." };
  return call("foreclose_loan", { p_loan: intOrNull(str(f, "id")), p_on: on, p_ref: str(f, "ref") || null, p_note: str(f, "note") || null }, "Loan closed.");
}
export async function rescheduleLoan(_: ActionResult, f: FormData): Promise<ActionResult> {
  const start = str(f, "start");
  if (!/^\d{4}-\d{2}$/.test(start)) return { error: "Choose the first deduction month." };
  return call("reschedule_loan", { p_loan: intOrNull(str(f, "id")), p_tenure: intOrNull(str(f, "tenure")), p_start: start + "-01", p_note: str(f, "note") || null }, "Instalments changed.");
}
