"use server";
import { actor, done, intOrNull, isDay, numOrNull, str } from "@/lib/act";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

async function call(fn: string, args: Record<string, unknown>, ok: string, go?: string): Promise<ActionResult> {
  const { ldb } = await actor();
  const { error } = await ldb.rpc(fn, args);
  return error ? { error: friendly(error.message) } : { ...done(ok), go };
}

// ------------------------------------------------------------ the employee
export async function submitResignation(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { org } = await actor();
  const day = str(f, "last_day");
  if (day && !isDay(day)) return { error: "Check the date." };
  return call("submit_resignation", { p_org: org.id, p_last_day: day || null, p_reason: str(f, "reason") }, "Your resignation has been sent to HR.");
}
export const withdrawSeparation = async (_: ActionResult, f: FormData) => call("withdraw_separation", { p_sep: intOrNull(str(f, "id")) }, "Withdrawn.");

// ------------------------------------------------------------ HR
export async function startSeparation(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb } = await actor();
  const emp = intOrNull(str(f, "employee"));
  const notice = str(f, "notice_date");
  const last = str(f, "last_day");
  if (!emp) return { error: "Choose the person." };
  if (!isDay(notice) || !isDay(last)) return { error: "Choose the notice date and the last working day." };
  const { data, error } = await ldb.rpc("start_separation", {
    p_employee: emp, p_kind: str(f, "kind"), p_notice_date: notice, p_last_day: last, p_reason: str(f, "reason") || null,
    p_notice_action: str(f, "notice_action") || null, p_waiver_reason: str(f, "waiver_reason") || null,
  });
  return error ? { error: friendly(error.message) } : { ...done("Separation recorded."), go: `/exits/${data}` };
}
export async function acceptSeparation(_: ActionResult, f: FormData): Promise<ActionResult> {
  const last = str(f, "last_day");
  if (!isDay(last)) return { error: "Choose the last working day." };
  return call("accept_separation", { p_sep: intOrNull(str(f, "id")), p_lwd: last, p_action: str(f, "notice_action") || null, p_waiver_reason: str(f, "waiver_reason") || null, p_note: str(f, "note") || null }, "Accepted. The person is on notice.");
}
export async function changeLastDay(_: ActionResult, f: FormData): Promise<ActionResult> {
  const last = str(f, "last_day");
  if (!isDay(last)) return { error: "Choose the last working day." };
  return call("change_last_day", { p_sep: intOrNull(str(f, "id")), p_lwd: last, p_action: str(f, "notice_action") || null, p_waiver_reason: str(f, "waiver_reason") || null }, "Last working day changed.");
}
export const rejectSeparation = async (_: ActionResult, f: FormData) => call("reject_separation", { p_sep: intOrNull(str(f, "id")), p_note: str(f, "note") }, "Not accepted.");
export const completeSeparation = async (_: ActionResult, f: FormData) => call("complete_separation", { p_sep: intOrNull(str(f, "id")) }, "The person has left. The service book is updated and payroll stops after the last day.");
export const issueLetters = async (_: ActionResult, f: FormData) => call("issue_exit_letters", { p_sep: intOrNull(str(f, "id")) }, "Letters issued.");

export async function clearItem(_: ActionResult, f: FormData): Promise<ActionResult> {
  const status = str(f, "status");
  return call("clear_item", { p_item: intOrNull(str(f, "item")), p_status: status, p_recovery: numOrNull(str(f, "recovery")) ?? 0, p_note: str(f, "note") || null }, status === "pending" ? "Reopened." : "Signed off.");
}
export const addClearanceItem = async (_: ActionResult, f: FormData) =>
  call("add_clearance_item", { p_sep: intOrNull(str(f, "id")), p_department: str(f, "department"), p_item: str(f, "item"), p_owner: intOrNull(str(f, "owner")) }, "Added.");

export async function saveInterview(_: ActionResult, f: FormData): Promise<ActionResult> {
  const answers: Record<string, string> = {};
  for (const [k, v] of f.entries()) if (k.startsWith("q_") && String(v).trim()) answers[k.slice(2).slice(0, 200)] = String(v).trim().slice(0, 1500);
  const yn = (k: string) => (str(f, k) === "yes" ? true : str(f, k) === "no" ? false : null);
  return call("save_exit_interview", { p_sep: intOrNull(str(f, "id")), p_data: {
    reason_category: str(f, "reason_category") || null, would_rehire: yn("would_rehire"), would_recommend: yn("would_recommend"), notes: str(f, "notes") || null, answers,
  } }, "Exit interview saved.");
}

// ------------------------------------------------------------ clearance list
export async function seedClearance(): Promise<ActionResult> {
  const { org } = await actor();
  return call("seed_exit_defaults", { p_org: org.id }, "Standard clearance list added.");
}
export async function saveTemplate(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { org } = await actor();
  const kind = str(f, "owner_kind");
  return call("save_clearance_template", {
    p_org: org.id, p_id: intOrNull(str(f, "id")), p_department: str(f, "department"), p_item: str(f, "item"), p_owner_kind: kind,
    p_owner_employee: intOrNull(str(f, "owner")), p_active: str(f, "id") ? f.get("active") === "on" : true,
  }, "Saved.");
}
