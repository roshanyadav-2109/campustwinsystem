"use server";
import { actor, done, intOrNull, isDay, numOrNull, str } from "@/lib/act";
import { friendly } from "@/lib/format";
import { deleteObject, discardIssued, documentKey, headObject, issuedTo, keyBelongsTo, presignPut, sealKey, storageReady } from "@/lib/r2";
import { DOC_MAX_BYTES, DOC_TYPES } from "@/lib/people";
import type { ActionResult } from "@/components/action-form";

// Receipts go from the browser straight to private storage with a short-lived link. The key is sealed to
// the signed-in person (30 minutes), and checked again here before the claim keeps it.
export async function prepareReceipt(contentType: string, size: number): Promise<{ error: string } | { url: string; key: string }> {
  const { org, employeeId, userId } = await actor();
  if (!storageReady()) return { error: "File storage is not set up yet." };
  if (!employeeId) return { error: "You do not have an employee record here." };
  if (!DOC_TYPES.includes(contentType)) return { error: "Upload a PDF, Word file or image (JPEG, PNG, WebP)." };
  if (!Number.isFinite(size) || size <= 0 || size > DOC_MAX_BYTES) return { error: "A file can be up to 10 MB." };
  const key = await sealKey(documentKey(org.id, employeeId, contentType), userId);
  return { key, url: await presignPut(key) };
}

type Line = { type_id: number; spent_on: string; description: string; amount: number; receipt_key: string | null; receipt_type: string | null };

export async function saveClaim(input: { claimId: number | null; purpose: string; lines: Line[]; submit: boolean }): Promise<ActionResult> {
  const { ldb, org, employeeId, userId } = await actor();
  if (!employeeId) return { error: "You do not have an employee record here." };
  const lines = (input.lines ?? []).slice(0, 50);
  if (!input.purpose.trim()) return { error: "Say what the claim is for." };
  if (!lines.length) return { error: "Add at least one expense." };
  for (const l of lines) {
    if (!l.type_id || !isDay(l.spent_on) || !(Number(l.amount) > 0) || !l.description.trim()) return { error: "Each expense needs a kind, a date, a description and an amount." };
  }
  let before: string[] = [];
  if (input.claimId) {
    const { data } = await ldb.rpc("claim_keys", { p_claim: input.claimId });
    before = (data ?? []) as string[];
  }
  const keys = lines.map((l) => l.receipt_key).filter((k): k is string => !!k);
  const fresh = keys.filter((k) => !before.includes(k));
  for (const k of fresh) {
    if (!keyBelongsTo(k, org.id, employeeId) || !(await issuedTo(k, userId))) return { error: "A receipt does not belong here. Attach it again." };
    const head = await headObject(k);
    if (!head || head.size <= 0 || head.size > DOC_MAX_BYTES) {
      for (const f of fresh) await discardIssued(f, userId);
      return { error: "A receipt did not arrive. Attach it again." };
    }
  }
  const { data: id, error } = await ldb.rpc("save_claim", {
    p_org: org.id, p_claim: input.claimId, p_purpose: input.purpose.trim(),
    p_lines: lines.map((l) => ({ type_id: l.type_id, spent_on: l.spent_on, description: l.description.trim(), amount: Number(l.amount), receipt_key: l.receipt_key || null, receipt_type: l.receipt_type || null })),
  });
  if (error) {
    for (const f of fresh) await discardIssued(f, userId);
    return { error: friendly(error.message) };
  }
  for (const k of before) if (!keys.includes(k)) await deleteObject(k);
  if (input.submit) {
    const sub = await ldb.rpc("submit_claim", { p_claim: id });
    if (sub.error) return { error: "Saved as a draft, but it cannot be submitted yet: " + friendly(sub.error.message), go: `/claims/${id}` };
  }
  return { ...done(input.submit ? "Claim submitted." : "Draft saved."), go: `/claims/${id}` };
}

async function call(fn: string, args: Record<string, unknown>, ok: string, go?: string): Promise<ActionResult> {
  const { ldb } = await actor();
  const { error } = await ldb.rpc(fn, args);
  return error ? { error: friendly(error.message) } : { ...done(ok), go };
}
export const cancelClaim = async (_: ActionResult, f: FormData) => call("cancel_claim", { p_claim: intOrNull(str(f, "id")) }, "Claim cancelled.", "/claims");
export const decideClaim = async (_: ActionResult, f: FormData) =>
  call("decide_claim", { p_claim: intOrNull(str(f, "id")), p_approve: str(f, "approve") === "1", p_note: str(f, "note") || null }, str(f, "approve") === "1" ? "Approved." : "Declined.", "/claims");
export const unqueueClaim = async (_: ActionResult, f: FormData) => call("unqueue_claim", { p_claim: intOrNull(str(f, "id")) }, "Taken out of payroll.");

export async function queueClaims(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { org } = await actor();
  const ids = f.getAll("id").map((v) => intOrNull(String(v))).filter((v): v is number => v !== null);
  const month = str(f, "month");
  if (!ids.length) return { error: "Tick the claims to add." };
  if (!/^\d{4}-\d{2}$/.test(month)) return { error: "Choose the month." };
  return call("queue_claims", { p_org: org.id, p_ids: ids, p_month: month + "-01" }, `${ids.length} claim(s) added to payroll.`);
}

export async function saveClaimType(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { org } = await actor();
  const lim = (k: string) => numOrNull(str(f, k));
  const id = intOrNull(str(f, "id"));
  const data = {
    id, code: str(f, "code"), name: str(f, "name"), limit_per_claim: lim("limit_per_claim"), limit_per_month: lim("limit_per_month"), limit_per_year: lim("limit_per_year"),
    needs_receipt: f.get("needs_receipt") === "on", receipt_above: lim("receipt_above") ?? 0, taxable: f.get("taxable") === "on", active: id ? f.get("active") === "on" : true,
  };
  if (!data.name) return { error: "Give the claim type a name." };
  if (!id && !/^[A-Za-z][A-Za-z0-9_]{0,19}$/.test(data.code)) return { error: "The code is letters and digits, up to 20, starting with a letter." };
  return call("save_claim_type", { p_org: org.id, p_data: data }, "Saved.");
}
export async function seedClaimTypes(): Promise<ActionResult> {
  const { org } = await actor();
  return call("seed_claim_defaults", { p_org: org.id }, "Standard claim types added.");
}
export async function saveFlowSettings(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { org } = await actor();
  const n = (k: string) => numOrNull(str(f, k));
  return call("save_flow_setting", { p_org: org.id, p_data: {
    claim_review_above: str(f, "claim_review_above") === "" ? null : n("claim_review_above"), claim_max_age_days: n("claim_max_age_days") ?? 90,
    loan_max_emi_pct: n("loan_max_emi_pct") ?? 50, loan_benchmark_rate: str(f, "loan_benchmark_rate") === "" ? null : n("loan_benchmark_rate"),
    default_notice_days: n("default_notice_days") ?? 30, notice_recovery_on: str(f, "notice_recovery_on") === "basic_da" ? "basic_da" : "gross",
  } }, "Settings saved.");
}
