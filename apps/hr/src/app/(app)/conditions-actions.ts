"use server";
// Actions for the conditions-check fixes (0662, 0663): shortening approved leave, service continuity of a rehired
// person, gratuity forfeiture on a termination, back pay after a suspension.
import { actor, done, intOrNull, isDay, str } from "@/lib/act";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

async function call(fn: string, args: Record<string, unknown>, ok: string): Promise<ActionResult> {
  const { ldb } = await actor();
  const { error } = await ldb.rpc(fn, args);
  return error ? { error: friendly(error.message) } : done(ok);
}

export async function shortenLeave(_: ActionResult, f: FormData): Promise<ActionResult> {
  const id = intOrNull(str(f, "id"));
  const last = str(f, "last_day");
  if (!id) return { error: "Request not found." };
  if (!isDay(last)) return { error: "Choose the last day of leave." };
  return call("shorten_leave", { p_request: id, p_last_day: last, p_reason: str(f, "reason") }, "Leave shortened. The days not taken are back in the balance.");
}

export async function setServiceContinuity(_: ActionResult, f: FormData): Promise<ActionResult> {
  const id = intOrNull(str(f, "employee_id"));
  if (!id) return { error: "Staff member not found." };
  return call("set_service_continuity", { p_employee: id, p_continuous: str(f, "continuous") === "yes", p_reason: str(f, "reason") }, "Saved.");
}

export async function setGratuityForfeit(_: ActionResult, f: FormData): Promise<ActionResult> {
  const id = intOrNull(str(f, "id"));
  if (!id) return { error: "Separation not found." };
  return call("set_gratuity_forfeit", { p_sep: id, p_forfeit: str(f, "forfeit") === "yes", p_order_ref: str(f, "order_ref") || null }, "Saved.");
}

export async function setSuspensionBackPay(_: ActionResult, f: FormData): Promise<ActionResult> {
  const id = intOrNull(str(f, "id"));
  if (!id) return { error: "Suspension not found." };
  return call("set_suspension_back_pay", { p_suspension: id, p_full: str(f, "full") === "yes", p_order_ref: str(f, "order_ref") || null }, "Saved. The next salary run follows it.");
}
