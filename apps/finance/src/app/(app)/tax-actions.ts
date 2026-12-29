"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { friendly } from "@/lib/format";
import { loose } from "@/lib/loose";
import type { ActionResult } from "@/components/action-form";

// Package E actions. Every action runs as the signed-in person; the database checks roles and does the real validation.
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const all = (f: FormData, k: string) => f.getAll(k).map((v) => String(v).trim());
const num = (s: string) => { const n = Number(s.replace(/,/g, "")); return Number.isFinite(n) ? n : NaN; };
const done = (ok: string, go?: string): ActionResult => { revalidatePath("/", "layout"); return { ok, go }; };
const PENDING = "Sent for approval. It posts by itself once a second person approves it.";

export async function saveTaxDoc(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org, canWrite } = await getCtx();
  if (!canWrite) return { error: "You can look at this but not change it." };
  const kind = str(f, "kind");
  const desc = all(f, "item_description"), acc = all(f, "item_account"), qty = all(f, "item_qty"), rate = all(f, "item_rate"), tax = all(f, "item_tax");
  const hsn = all(f, "item_hsn"), cat = all(f, "item_category"), rcm = all(f, "item_rcm");
  const items = [];
  for (let i = 0; i < desc.length; i++) {
    if (!desc[i] && !rate[i]) continue;
    const r = num(rate[i] || "0"), q = num(qty[i] || "1"), t = num(tax[i] || "0"), c = num(rcm[i] || "0");
    if (!desc[i]) return { error: `Line ${i + 1}: add a description.` };
    if (!acc[i]) return { error: `Line ${i + 1}: choose an account.` };
    if (![r, q, t, c].every(Number.isFinite) || r < 0 || q <= 0) return { error: `Line ${i + 1}: check the quantity, rate and tax.` };
    items.push({ description: desc[i], account_id: Number(acc[i]), qty: q, rate: r, tax_rate: t, hsn_sac: hsn[i] || null, category: cat[i] || "taxable", rcm_rate: c });
  }
  if (!items.length) return { error: "Add at least one line." };
  const doc = {
    id: str(f, "id") || null, kind, date: str(f, "date"), due_date: str(f, "due_date") || null, party_id: str(f, "party_id") || null,
    reference: str(f, "reference") || null, narration: str(f, "narration") || null, place_of_supply: str(f, "place_of_supply") || null,
    reverse_charge: f.get("reverse_charge") === "on", itc: str(f, "itc") || null, invoice_type: str(f, "invoice_type") || "regular",
    tds_apply: f.get("tds_apply") === "on", tds_section: str(f, "tds_section") || null, original_id: str(f, "original_id") || null, items,
  };
  if (!doc.date) return { error: "Choose the date." };
  const { data: id, error } = await loose(db).rpc("tax_save_document", { p_org: org.id, p_doc: doc });
  if (error) return { error: friendly(error.message) };
  if (str(f, "intent") === "post") {
    const { data: n, error: e2 } = await loose(db).rpc("post_voucher", { p_voucher: id });
    if (e2) return { error: friendly(e2.message) + " The draft is saved." };
    if (typeof n === "string" && n.startsWith("pending:")) return done(PENDING, `/v/${id}`);
    return done(`Posted as ${n}.`, `/v/${id}`);
  }
  return done("Draft saved.", `/v/${id}`);
}

export async function tdsPreview(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const base = num(str(f, "base"));
  if (!str(f, "party_id") || !str(f, "section") || !(base > 0)) return { error: "Choose the person, the section and the amount." };
  const { data, error } = await loose(db).rpc("tds_preview", { p_org: org.id, p_party: Number(str(f, "party_id")), p_code: str(f, "section"), p_date: str(f, "date"), p_base: base });
  if (error) return { error: friendly(error.message) };
  return { ok: `${data.why}. Tax Rs ${data.tds}.` };
}

export async function saveTaxProfile(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org, isAdmin } = await getCtx();
  if (!isAdmin) return { error: "Only a finance head can change tax settings." };
  const { data, error } = await loose(db).rpc("tax_profile_save", {
    p_org: org.id, p_gst_type: str(f, "gst_type") || "regular", p_itc_default: str(f, "itc_default") || "ineligible",
    p_highest: str(f, "highest_turnover") ? num(str(f, "highest_turnover")) : null, p_prev: str(f, "prev_fy_turnover") ? num(str(f, "prev_fy_turnover")) : null,
  });
  if (error) return { error: friendly(error.message) };
  if (typeof data === "string" && data.startsWith("pending:")) return done(`Sent for approval (request #${data.slice(8)}). After a second person approves it, save it again.`);
  return done("Saved.");
}

export async function runTaxSetup(): Promise<{ error?: string; ok?: string } | null> {
  const { db, org, isAdmin } = await getCtx();
  if (!isAdmin) return { error: "Only a finance head can set up tax." };
  const { error } = await loose(db).rpc("tax_setup", { p_org: org.id });
  revalidatePath("/", "layout");
  return error ? { error: friendly(error.message) } : { ok: "Tax accounts and the starter item list are ready." };
}
export async function setupAction(_: ActionResult): Promise<ActionResult> {
  const r = await runTaxSetup();
  return r?.error ? { error: r.error } : { ok: r?.ok };
}

export async function saveTdsProfile(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org, isAdmin } = await getCtx();
  if (!isAdmin) return { error: "Only a finance head can change tax settings." };
  const keys = ["tan", "pan", "deductor_type", "deductor_name", "d_addr1", "d_addr2", "d_addr3", "d_district", "d_state", "d_pin", "d_email", "d_phone",
    "r_name", "r_designation", "r_pan", "r_addr1", "r_addr2", "r_addr3", "r_district", "r_state", "r_pin", "r_email", "r_phone", "ain"];
  const p: Record<string, string> = {};
  for (const k of keys) p[k] = str(f, k);
  const { data, error } = await loose(db).rpc("tds_profile_save", { p_org: org.id, p_p: p });
  if (error) return { error: friendly(error.message) };
  if (typeof data === "string" && data.startsWith("pending:")) return done(`Sent for approval (request #${data.slice(8)}). After a second person approves it, save it again.`);
  return done("Saved.");
}

export async function saveTaxItem(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org, canWrite } = await getCtx();
  if (!canWrite) return { error: "You can look at this but not change it." };
  const rate = num(str(f, "default_rate") || "0");
  const { error } = await loose(db).from("tax_item").insert({
    org_id: org.id, name: str(f, "name"), hsn_sac: str(f, "hsn_sac"), is_service: str(f, "is_service") !== "goods", uqc: str(f, "uqc").toUpperCase() || "NOS",
    category: str(f, "category") || "taxable", default_rate: Number.isFinite(rate) ? rate : 0, account_id: str(f, "account_id") ? Number(str(f, "account_id")) : null,
  });
  return error ? { error: friendly(error.message) } : done("Item added.", "/gst/items");
}

export async function saveGstAdjustment(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org, canWrite } = await getCtx();
  if (!canWrite) return { error: "You can look at this but not change it." };
  const n = (k: string) => { const v = num(str(f, k) || "0"); return Number.isFinite(v) && v >= 0 ? v : NaN; };
  const v = { igst: n("igst"), cgst: n("cgst"), sgst: n("sgst"), cess: n("cess") };
  if (Object.values(v).some(Number.isNaN)) return { error: "Amounts must be zero or more." };
  const { error } = await loose(db).from("gst_adjustment").insert({ org_id: org.id, period: str(f, "period"), kind: str(f, "kind"), ...v, note: str(f, "note") || null });
  return error ? { error: friendly(error.message) } : done("Added.");
}

export async function deleteGstAdjustment(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org, canWrite } = await getCtx();
  if (!canWrite) return { error: "You can look at this but not change it." };
  const { error } = await loose(db).from("gst_adjustment").delete().eq("org_id", org.id).eq("id", Number(str(f, "id")));
  return error ? { error: friendly(error.message) } : done("Removed.");
}

export async function saveEinvoice(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, canWrite } = await getCtx();
  if (!canWrite) return { error: "You can look at this but not change it." };
  const { error } = await loose(db).rpc("tax_set_einvoice", { p_voucher: Number(str(f, "id")), p_irn: str(f, "irn"), p_ack_no: str(f, "ack_no") || null, p_ack_date: str(f, "ack_date") || null, p_qr: str(f, "qr") || null });
  return error ? { error: friendly(error.message) } : done("Saved.");
}

export async function savePartyTax(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org, canWrite } = await getCtx();
  if (!canWrite) return { error: "You can look at this but not change it." };
  const nz = (k: string) => str(f, k) || null;
  const rate = str(f, "lower_rate");
  const row = {
    org_id: org.id, party_id: Number(str(f, "party_id")), pan: nz("pan")?.toUpperCase() ?? null, pan_status: nz("pan_status"), gst_registration: nz("gst_registration"),
    tds_section: nz("tds_section"), lower_cert_no: nz("lower_cert_no"), lower_rate: rate ? num(rate) : null, lower_from: nz("lower_from"), lower_to: nz("lower_to"),
    lower_limit: str(f, "lower_limit") ? num(str(f, "lower_limit")) : null, no_deduction_until: nz("no_deduction_until"), updated_at: new Date().toISOString(),
  };
  const { error } = await loose(db).from("party_tax").upsert(row, { onConflict: "party_id" });
  return error ? { error: friendly(error.message) } : done("Saved.");
}

export async function deductOnPayment(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org, canWrite } = await getCtx();
  if (!canWrite) return { error: "You can look at this but not change it." };
  const gross = num(str(f, "gross"));
  if (!(gross > 0)) return { error: "Enter the amount paid." };
  const { data, error } = await loose(db).rpc("tds_deduct_payment", { p_org: org.id, p_party: Number(str(f, "party_id")), p_date: str(f, "date"), p_code: str(f, "section"), p_gross: gross, p_note: str(f, "note") || null });
  return error ? { error: friendly(error.message) } : done(`Tax Rs ${data.tds} deducted and moved to TDS payable.`, "/tds");
}

export async function recordChallan(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org, canWrite } = await getCtx();
  if (!canWrite) return { error: "You can look at this but not change it." };
  const ids = all(f, "deduction").map(Number).filter((n) => Number.isInteger(n) && n > 0);
  const w = (k: string) => num(str(f, k) || "0");
  const { data, error } = await loose(db).rpc("tds_record_challan", {
    p_org: org.id, p_bsr: str(f, "bsr_code"), p_serial: str(f, "serial_no"), p_date: str(f, "date"), p_bank: Number(str(f, "bank")),
    p_tax: w("tax"), p_interest: w("interest"), p_fee: w("fee"), p_other: w("other"), p_deductions: ids,
  });
  if (error) return { error: friendly(error.message) };
  if (data?.approval_id) return done("The challan waits for a second person to approve it. After that, record it again.", "/tds/challans");
  return done("Challan recorded and the bank entry recorded.", "/tds/challans");
}

export async function cancelChallan(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, canWrite } = await getCtx();
  if (!canWrite) return { error: "You can look at this but not change it." };
  const { error } = await loose(db).rpc("tds_cancel_challan", { p_challan: Number(str(f, "id")) });
  return error ? { error: friendly(error.message) } : done("Challan cancelled.");
}

export async function addReceivable(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org, canWrite } = await getCtx();
  if (!canWrite) return { error: "You can look at this but not change it." };
  const amount = num(str(f, "amount"));
  if (!(amount > 0)) return { error: "Enter the tax deducted." };
  const { error } = await loose(db).rpc("tds_receivable_record", {
    p_org: org.id, p_party: Number(str(f, "party_id")), p_invoice: str(f, "invoice") ? Number(str(f, "invoice")) : null, p_amount: amount, p_date: str(f, "date"),
    p_section: str(f, "section") || null, p_tan: str(f, "tan").toUpperCase() || null, p_cert: str(f, "cert") || null, p_note: str(f, "note") || null,
  });
  return error ? { error: friendly(error.message) } : done("Recorded.", "/tds/receivable");
}

export async function receivableAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, canWrite } = await getCtx();
  if (!canWrite) return { error: "You can look at this but not change it." };
  const id = Number(str(f, "id"));
  const l = loose(db);
  const op = str(f, "op");
  const { error } = op === "cancel" ? await l.rpc("tds_receivable_cancel", { p_id: id }) : await l.rpc("tds_receivable_match", { p_id: id, p_matched: op === "match" });
  return error ? { error: friendly(error.message) } : done("Done.");
}
