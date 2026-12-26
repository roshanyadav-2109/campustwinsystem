"use server";
import { actor, done, intOrNull, isDay, str } from "@/lib/act";
import { friendly } from "@/lib/format";
import { deleteOrQueue, noteUpload } from "@/lib/r2-queue";
import { discardIssued, headObject, issuedTo, presignPut, sealKey, storageReady } from "@/lib/r2";
import { RECEIPT_MAX, RECEIPT_TYPES, challanKey, challanKeyBelongs } from "@/lib/challan";
import type { ActionResult } from "@/components/action-form";

// Challans and the Form 138 details. The database functions check who may do what; the checks here only give clearer messages.
export async function saveChallan(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb, org } = await actor();
  const id = intOrNull(str(f, "id"));
  const kind = str(f, "kind");
  const paid = str(f, "paid_on");
  if (!isDay(paid)) return { error: "Enter the date of payment." };
  const data: Record<string, unknown> = { kind, paid_on: paid, ref_no: str(f, "ref_no"), note: str(f, "note") };
  if (kind === "tds") {
    Object.assign(data, {
      fy_start: str(f, "fy_start"), quarter: Number(str(f, "quarter")), bsr_code: str(f, "bsr_code"), serial_no: str(f, "serial_no"), minor_head: str(f, "minor_head") || "200",
      tax_amt: str(f, "tax_amt") || "0", interest_amt: str(f, "interest_amt") || "0", fee_amt: str(f, "fee_amt") || "0", penalty_amt: str(f, "penalty_amt") || "0",
    });
  } else {
    Object.assign(data, { period: str(f, "period") ? str(f, "period") + "-01" : "", state: str(f, "state"), amount: str(f, "amount"), trrn: str(f, "trrn"), challan_no: str(f, "challan_no") });
  }
  const { data: newId, error } = await ldb.rpc("save_challan", { p_org: org.id, p_id: id, p_data: data });
  if (error) return { error: friendly(error.message) };
  return { ...done("Challan saved."), go: `/statutory/challans/${newId}` };
}

async function call(fn: string, args: Record<string, unknown>, ok: string, go?: string): Promise<ActionResult> {
  const { ldb } = await actor();
  const { error } = await ldb.rpc(fn, args);
  return error ? { error: friendly(error.message) } : { ...done(ok), go };
}

export const voidChallan = async (_: ActionResult, f: FormData) =>
  call("void_challan", { p_challan: intOrNull(str(f, "id")), p_reason: str(f, "reason") }, "Challan cancelled.", "/statutory/challans");

export async function allocateMonth(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb } = await actor();
  const month = str(f, "month");
  if (!/^\d{4}-\d{2}$/.test(month)) return { error: "Choose the month." };
  const { data, error } = await ldb.rpc("allocate_challan_month", { p_challan: intOrNull(str(f, "id")), p_month: month + "-01" });
  if (error) return { error: friendly(error.message) };
  return done(data?.people ? `${data.people} people, Rs ${data.amount}, put on this challan.` : "Nothing left to put on a challan for that month.");
}

export async function setAllocation(_: ActionResult, f: FormData): Promise<ActionResult> {
  const month = str(f, "month");
  if (!/^\d{4}-\d{2}$/.test(month)) return { error: "Choose the month." };
  const amount = Number(str(f, "amount") || "0");
  if (!Number.isFinite(amount) || amount < 0) return { error: "Enter the amount." };
  const ded = str(f, "deducted_on");
  const { ldb, org } = await actor();
  const { data: emp } = await ldb.from("employee").select("id").eq("org_id", org.id).eq("code", str(f, "code")).maybeSingle();
  if (!emp) return { error: "No staff member has that number." };
  return call("set_challan_alloc", { p_challan: intOrNull(str(f, "id")), p_employee: emp.id, p_month: month + "-01", p_amount: amount, p_deducted_on: isDay(ded) ? ded : null }, amount > 0 ? "Saved." : "Taken off the challan.");
}
export const removeAllocation = async (_: ActionResult, f: FormData) =>
  call("set_challan_alloc", { p_challan: intOrNull(str(f, "id")), p_employee: intOrNull(str(f, "employee_id")), p_month: str(f, "month"), p_amount: 0 }, "Taken off the challan.");

export async function saveDeductor(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb, org } = await actor();
  const keys = ["deductor_type", "addr1", "addr2", "addr3", "addr4", "addr5", "state", "pincode", "email", "phone", "resp_name", "resp_designation", "resp_pan", "resp_addr1", "resp_addr2", "resp_state", "resp_pincode", "resp_email", "resp_phone", "gstin"];
  const data: Record<string, string> = {};
  for (const k of keys) data[k] = str(f, k);
  const { error } = await ldb.rpc("save_tds_deductor", { p_org: org.id, p_data: data });
  return error ? { error: friendly(error.message) } : done("Saved.");
}

export async function saveFiling(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb, org } = await actor();
  const filed = str(f, "filed_on");
  const { error } = await ldb.rpc("save_tds_filing", { p_org: org.id, p_fy: str(f, "fy"), p_quarter: Number(str(f, "q")), p_token: str(f, "token"), p_filed_on: isDay(filed) ? filed : null });
  return error ? { error: friendly(error.message) } : done("Saved.");
}

// ------------------------------------------------------------ receipts
// The browser sends the file straight to private storage with a short-lived link. Keys are sealed to the person,
// so a failed save can only ever remove a file this same person was just given a key for.
export async function prepareReceipt(challanId: number, contentType: string, size: number): Promise<{ error: string } | { url: string; key: string }> {
  const { ldb, org, userId } = await actor();
  if (!storageReady()) return { error: "File storage is not set up yet." };
  if (!RECEIPT_TYPES.includes(contentType)) return { error: "Upload a PDF or an image (JPEG, PNG, WebP)." };
  if (!Number.isFinite(size) || size <= 0 || size > RECEIPT_MAX) return { error: "A file can be up to 10 MB." };
  const { data } = await ldb.rpc("challan_get", { p_challan: challanId });   // the database decides who may see it
  if (!data || data.void_at) return { error: "You cannot add a receipt to this challan." };
  const key = await sealKey(challanKey(org.id, challanId, contentType), userId);
  await noteUpload(ldb, org.id, key);
  return { key, url: await presignPut(key, contentType, size) };
}

export async function finishReceipt(input: { challanId: number; key: string; contentType: string; name: string }): Promise<ActionResult> {
  const { ldb, org, userId } = await actor();
  if (typeof input.key !== "string" || !challanKeyBelongs(input.key, org.id, input.challanId) || !(await issuedTo(input.key, userId))) return { error: "That file does not belong here." };
  const head = await headObject(input.key);
  if (!head || head.size <= 0 || head.size > RECEIPT_MAX) return { error: "The file did not arrive. Please try again." + (await discardIssued(input.key, userId)) };
  const { data: old, error } = await ldb.rpc("set_challan_receipt", { p_challan: input.challanId, p_key: input.key, p_type: input.contentType, p_name: input.name.slice(0, 200) });
  if (error) return { error: friendly(error.message) + (await discardIssued(input.key, userId)) };
  if (typeof old === "string" && old !== input.key) await deleteOrQueue(ldb, org.id, old);
  return done("Receipt saved.");
}

export async function removeReceipt(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb, org } = await actor();
  const { data, error } = await ldb.rpc("clear_challan_receipt", { p_challan: intOrNull(str(f, "id")) });
  if (error) return { error: friendly(error.message) };
  if (typeof data === "string") await deleteOrQueue(ldb, org.id, data);
  return done("Receipt removed.");
}
