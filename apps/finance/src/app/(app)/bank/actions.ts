"use server";
import { revalidatePath } from "next/cache";
import { bankCtx, READ_ONLY, type BankNeed } from "@/lib/bank/ctx";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { finService } from "@/lib/bank/service";
import { bankArgs } from "@/lib/bank/names";
import { createPaymentLink, fetchPaymentLink, cancelPaymentLink, pingGateway, type Creds } from "@/lib/bank/razorpay";
import type { ActionResult } from "@/components/action-form";

// Every action runs as the signed-in person; the database functions check roles, locks and approvals again.
// These checks only give clearer messages. No redirect() (hangs on Workers): return { go }.
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const num = (s: string) => { const n = Number(s.replace(/,/g, "")); return Number.isFinite(n) && Math.abs(Math.round(n * 100) - n * 100) < 1e-6 ? Math.round(n * 100) / 100 : NaN; };
const idOf = (s: string) => (/^\d{1,15}$/.test(s) ? Number(s) : null);
const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + "T00:00:00Z"));
const done = (ok: string, go?: string): ActionResult => { revalidatePath("/", "layout"); return { ok, go }; };

/* eslint-disable @typescript-eslint/no-explicit-any */
async function rpc(need: BankNeed, fn: string, args: Record<string, unknown>, ok: string | ((d: any) => string), go?: string): Promise<ActionResult> {
  const ctx = await bankCtx(need);
  if (need !== "view" && ctx.readOnly) return { error: READ_ONLY };
  const { data, error } = await loose(ctx.db).rpc(fn, args);
  if (error) return { error: friendly(error.message) };
  // a change that needs a second person answers "pending:<id>" (fin.approval_request); it is made after the approval, by repeating it
  if (typeof data === "string" && data.startsWith("pending:")) return done(`Sent for approval (request #${data.slice(8)}). After a second person approves it, save it again.`);
  return done(typeof ok === "function" ? ok(data) : ok, go);
}

// ------------------------------------------------------------ accounts
// The institution's real bank account (set-up, Banking, payment gateways): named "HDFC Bank Current ••1234"; only the last
// 4 digits are kept. The database renames the untouched "Main bank account" instead of adding a second one.
export async function saveBankLedger(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await bankCtx("manage");
  if (ctx.readOnly) return { error: READ_ONLY };
  const args = bankArgs(f);
  if ("error" in args) return { error: args.error };
  const { data, error } = await loose(ctx.db).rpc("bank_ledger_save", { p_org: ctx.org.id, ...args, p_account: idOf(str(f, "account_id")), p_gateway: idOf(str(f, "gateway_id")) });
  if (error) return { error: friendly(error.message) };
  const r = data as { name: string; pending: number | null };
  if (r.pending) return done(`${r.name} added. Settling into it was sent for approval (request #${r.pending}); save it again after a second person approves.`);
  return done(`${r.name} saved.`);
}

export async function addBankAccount(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await bankCtx("manage");
  if (ctx.readOnly) return { error: READ_ONLY };
  const acct = idOf(str(f, "account_id"));
  const ifsc = str(f, "ifsc").toUpperCase().replace(/\s/g, "");
  const no = str(f, "bank_account_no").replace(/[\s-]/g, "");
  const ob = str(f, "opening_balance"), od = str(f, "opening_date");
  if (!acct) return { error: "Choose the bank account in your chart of accounts." };
  if (!str(f, "label")) return { error: "Give it a name." };
  if (ifsc && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) return { error: "IFSC is 11 characters: 4 letters, 0, then 6 letters or digits." };
  if (no && !/^[A-Za-z0-9]{6,24}$/.test(no)) return { error: "The account number looks wrong." };
  if ((ob && !od) || (!ob && od)) return { error: "Enter both the opening balance and its date, or neither." };
  if (ob && (Number.isNaN(num(ob)) || !isDay(od))) return { error: "The opening balance or its date is not valid." };
  const { error } = await loose(ctx.db).from("bank_account").insert({
    org_id: ctx.org.id, account_id: acct, label: str(f, "label"), bank_name: str(f, "bank_name") || null, bank_account_no: no || null, ifsc: ifsc || null,
    branch: str(f, "branch") || null, statement_format: str(f, "statement_format") || "generic", pay_format: str(f, "pay_format") || "generic",
    opening_balance: ob ? num(ob) : null, opening_date: ob ? od : null,
  });
  if (error) return { error: /bank_account_org_id_account_id_key/.test(error.message) ? "That ledger account already has a bank account set up." : friendly(error.message) };
  return done("Bank account added.", "/bank");
}

export async function setOpening(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await bankCtx("manage");
  if (ctx.readOnly) return { error: READ_ONLY };
  const ob = str(f, "opening_balance"), od = str(f, "opening_date");
  if (Number.isNaN(num(ob)) || !isDay(od)) return { error: "Enter the bank's balance and its date." };
  const { error } = await loose(ctx.db).from("bank_account").update({ opening_balance: num(ob), opening_date: od }).eq("id", idOf(str(f, "id"))).eq("org_id", ctx.org.id);
  if (error) return { error: friendly(error.message) };
  return done("Opening balance saved.");
}

// ------------------------------------------------------------ statement import (the browser parses; chunks of up to 500 rows come here)
export type ChunkResult = { import_id?: number; received?: number; added?: number; duplicates?: number; invalid?: number; error?: string };
export async function importChunk(bankId: number, importId: number | null, file: string, rows: unknown[]): Promise<ChunkResult> {
  const ctx = await bankCtx("manage");
  if (ctx.readOnly) return { error: READ_ONLY };
  if (!Array.isArray(rows) || rows.length > 1000) return { error: "Too many rows in one go." };
  const { data, error } = await loose(ctx.db).rpc("bank_import_rows", { p_bank: bankId, p_import: importId, p_file: String(file).slice(0, 200), p_rows: rows });
  if (error) return { error: friendly(error.message) };
  return data as ChunkResult;
}
export async function importDone(bankId: number, auto: boolean): Promise<ActionResult> {
  const ctx = await bankCtx("manage");
  if (ctx.readOnly) return { error: READ_ONLY };
  revalidatePath("/", "layout");
  if (!auto) return { ok: "Statement imported." };
  const { data, error } = await loose(ctx.db).rpc("bank_auto_match", { p_bank: bankId, p_window: 5 });
  if (error) return { ok: "Statement imported. Matching did not run: " + friendly(error.message) };
  return { ok: `Statement imported; ${data?.matched ?? 0} matched automatically.` };
}

// ------------------------------------------------------------ matching
export async function autoMatch(_: ActionResult, f: FormData) {
  return rpc("manage", "bank_auto_match", { p_bank: idOf(str(f, "bank")), p_window: Math.min(30, Math.max(0, Number(str(f, "window")) || 5)) }, (d) => `${d?.matched ?? 0} matched.`);
}
export async function matchManual(_: ActionResult, f: FormData) {
  const nums = (k: string) => f.getAll(k).map((v) => idOf(String(v))).filter((x): x is number => x != null);
  const lines = nums("line"), gls = nums("gl");
  if (lines.length + gls.length < 2) return { error: "Tick at least one statement line and one book entry." } as ActionResult;
  return rpc("manage", "bank_match_manual", { p_bank: idOf(str(f, "bank")), p_lines: lines, p_gls: gls }, "Matched.");
}
export async function unmatch(_: ActionResult, f: FormData) {
  return rpc("manage", "bank_unmatch", { p_bank: idOf(str(f, "bank")), p_grp: str(f, "grp") }, "Match undone.");
}
export async function ignoreLine(_: ActionResult, f: FormData) {
  return rpc("manage", "bank_ignore", { p_line: idOf(str(f, "line")), p_ignore: str(f, "ignore") !== "0", p_note: str(f, "note") || null }, str(f, "ignore") === "0" ? "Line is open again." : "Line set aside.");
}
export async function lineVoucher(_: ActionResult, f: FormData) {
  const acct = idOf(str(f, "account")), line = idOf(str(f, "line"));
  if (!acct) return { error: "Choose the ledger account." } as ActionResult;
  return rpc("manage", "bank_create_voucher", { p_line: line, p_account: acct, p_party: idOf(str(f, "party")), p_narr: str(f, "narr") || null },
    (d) => (String(d).startsWith("pending:") ? "Made as a draft; it waits for a checker (see Approvals)." : `Posted ${d}.`), `/bank/match?acct=${str(f, "bank")}`);
}

// ------------------------------------------------------------ rules
export async function addRule(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await bankCtx("manage");
  if (ctx.readOnly) return { error: READ_ONLY };
  const acct = idOf(str(f, "account_id"));
  const min = str(f, "min_amount"), max = str(f, "max_amount");
  if (!acct) return { error: "Choose the ledger account." };
  if (str(f, "contains").length < 2) return { error: "Type the words to look for (at least 2 letters)." };
  if ((min && Number.isNaN(num(min))) || (max && Number.isNaN(num(max)))) return { error: "Amounts are numbers with at most 2 decimals." };
  const { error } = await loose(ctx.db).from("bank_rule").insert({
    org_id: ctx.org.id, bank_account_id: idOf(str(f, "bank")), name: str(f, "name") || str(f, "contains"), direction: ["in", "out", "any"].includes(str(f, "direction")) ? str(f, "direction") : "any",
    contains: str(f, "contains"), min_amount: min ? num(min) : null, max_amount: max ? num(max) : null, account_id: acct, party_id: idOf(str(f, "party_id")),
    priority: Number(str(f, "priority")) || 100, auto_apply: str(f, "auto_apply") === "on",
  });
  if (error) return { error: friendly(error.message) };
  return done("Rule added.");
}
export async function deleteRule(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await bankCtx("manage");
  if (ctx.readOnly) return { error: READ_ONLY };
  const { error } = await loose(ctx.db).from("bank_rule").delete().eq("id", idOf(str(f, "id"))).eq("org_id", ctx.org.id);
  return error ? { error: friendly(error.message) } : done("Rule removed.");
}
export async function applyRules(_: ActionResult, f: FormData) {
  return rpc("manage", "bank_apply_rules", { p_bank: idOf(str(f, "bank")), p_all: str(f, "all") === "1", p_limit: 200 },
    (d) => `${d?.done ?? 0} made${d?.waiting_for_approval ? `, ${d.waiting_for_approval} waiting for approval` : ""}${d?.failed ? `, ${d.failed} could not post (${d.first_error})` : ""}.`);
}

// ------------------------------------------------------------ vendor bank details and payment batches
export async function saveVendorBank(_: ActionResult, f: FormData) {
  return rpc("manage", "party_bank_save", { p_party: idOf(str(f, "party")), p_holder: str(f, "holder"), p_account: str(f, "account"), p_ifsc: str(f, "ifsc"), p_bank: str(f, "bank_name") || null }, "Bank details saved.", "/bank/vendors");
}
export async function removeVendorBank(_: ActionResult, f: FormData) {
  return rpc("manage", "party_bank_remove", { p_party: idOf(str(f, "party")) }, "Bank details removed.", "/bank/vendors");
}
export async function createBatch(_: ActionResult, f: FormData): Promise<ActionResult> {
  const items: { party_id: number; bill_id: number; amount: number }[] = [];
  for (const raw of f.getAll("bill")) {
    const [bill, party] = String(raw).split(":").map((x) => idOf(x));
    const amount = num(str(f, `amt_${bill}`));
    if (!bill || !party) continue;
    if (!(amount > 0)) return { error: "Every ticked bill needs an amount above zero." };
    items.push({ party_id: party, bill_id: bill, amount });
  }
  if (!items.length) return { error: "Tick the bills to pay." };
  if (items.length > 500) return { error: "A batch holds at most 500 payments; tick fewer." };
  const date = str(f, "value_date");
  if (!isDay(date)) return { error: "Choose the payment date." };
  const ctx = await bankCtx("manage");
  if (ctx.readOnly) return { error: READ_ONLY };
  const { data, error } = await loose(ctx.db).rpc("pay_batch_create", { p_bank: idOf(str(f, "bank")), p_title: str(f, "title") || "Vendor payments", p_value_date: date, p_items: items });
  if (error) return { error: friendly(error.message) };
  return done("Batch made. Check it, then send it for approval.", `/bank/payments/${data}`);
}
export async function submitBatch(_: ActionResult, f: FormData) {
  return rpc("manage", "pay_batch_submit", { p_batch: idOf(str(f, "id")) }, (d) => (d?.status === "approved" ? "Approved (no checker needed under your rules)." : "Sent to a checker. Another person approves it under Approvals."));
}
export async function syncBatch(_: ActionResult, f: FormData) {
  return rpc("view", "pay_batch_sync", { p_batch: idOf(str(f, "id")) }, (d) => `Status: ${d}.`);
}
export async function settleBatch(_: ActionResult, f: FormData) {
  const date = str(f, "date");
  return rpc("manage", "pay_batch_settle", { p_batch: idOf(str(f, "id")), p_date: isDay(date) ? date : null },
    (d) => d?.settled ? `Recorded ${d.posted} payments in the books.` : `${d?.posted ?? 0} recorded; ${d?.waiting_for_approval} large payment(s) wait for approval under Approvals. Press again after they are approved.`);
}
export async function cancelBatch(_: ActionResult, f: FormData) {
  return rpc("manage", "pay_batch_cancel", { p_batch: idOf(str(f, "id")), p_reason: str(f, "reason") || null }, "Batch cancelled.", "/bank/payments");
}

// ------------------------------------------------------------ Razorpay (the customer's own account)
export async function saveGateway(_: ActionResult, f: FormData) {
  const ctx = await bankCtx("secret");
  return rpc("secret", "gateway_save", { p_org: ctx.org.id, p_key_id: str(f, "key_id"), p_key_secret: str(f, "key_secret"), p_webhook_secret: null,   // 0866: made by Finance (Webhook secret), shared with online fee payments
    p_receipt_account: idOf(str(f, "receipt_account")), p_enabled: str(f, "enabled") === "on", p_confirm: str(f, "confirm") || null }, "Saved. Press Test connection.");
}
export async function removeGateway() {
  const ctx = await bankCtx("secret");
  return rpc("secret", "gateway_remove", { p_org: ctx.org.id }, "Disconnected and the keys deleted.");
}
async function creds(orgId: string): Promise<Creds | null> {
  const { data } = await finService().rpc("gateway_svc_creds", { p_org: orgId });
  return (data as Creds | null) ?? null;
}
export async function testGateway(): Promise<ActionResult> {
  const ctx = await bankCtx("secret");
  const c = await creds(ctx.org.id);
  if (!c?.secrets?.key_secret) return { error: "Save the keys first." };
  const r = await pingGateway(c);
  await loose(ctx.db).rpc("gateway_note_test", { p_org: ctx.org.id, p_ok: r.ok });
  revalidatePath("/", "layout");
  return r.ok ? { ok: "Razorpay accepted the keys." } : { error: r.error };
}

export async function createLink(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await bankCtx("link");
  if (ctx.readOnly) return { error: READ_ONLY };
  const amount = num(str(f, "amount"));
  if (!(amount >= 1)) return { error: "Enter an amount of at least 1 rupee." };
  const days = Number(str(f, "days"));
  const expires = days >= 1 && days <= 180 ? new Date(Date.now() + days * 86400000).toISOString() : null;
  const l = loose(ctx.db);
  const { data: d, error } = await l.rpc("pay_link_draft", {
    p_org: ctx.org.id, p_party: idOf(str(f, "party")), p_voucher: idOf(str(f, "voucher")), p_name: str(f, "name"), p_email: str(f, "email") || null, p_phone: str(f, "phone") || null,
    p_amount: amount, p_desc: str(f, "desc") || "Fee payment", p_expires: expires,
  });
  if (error) return { error: friendly(error.message) };
  const c = await creds(ctx.org.id);
  if (!c?.secrets?.key_secret) return { error: "Razorpay keys are not saved." };
  const r = await createPaymentLink(c, { amount, reference: d.reference_id, description: str(f, "desc") || "Fee payment", name: str(f, "name"), email: str(f, "email") || null, phone: str(f, "phone") || null, expiresAt: expires });
  if (!r.ok) {
    await l.rpc("pay_link_set", { p_id: d.id, p_rzp_id: null, p_short_url: null, p_status: "failed", p_error: r.error });
    return { error: r.error };
  }
  const { error: e2 } = await l.rpc("pay_link_set", { p_id: d.id, p_rzp_id: r.body.id, p_short_url: r.body.short_url, p_status: "created", p_error: null });
  if (e2) return { error: friendly(e2.message) };
  return done("Payment link ready. Copy it and send it to the payer.", "/bank/links");
}
export async function syncLink(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await bankCtx("link");
  const l = loose(ctx.db);
  const { data: row } = await l.from("pay_link").select("id, rzp_id").eq("id", idOf(str(f, "id"))).eq("org_id", ctx.org.id).maybeSingle();
  if (!row?.rzp_id) return { error: "This link was never created at Razorpay." };
  const c = await creds(ctx.org.id);
  if (!c) return { error: "Razorpay is not connected." };
  const r = await fetchPaymentLink(c, row.rzp_id);
  if (!r.ok) return { error: r.error };
  const pay = Array.isArray(r.body.payments) ? r.body.payments.find((p: { status?: string }) => p.status === "captured") ?? r.body.payments[0] : null;
  // what Razorpay answered is recorded by the service-only function: a signed-in browser cannot say a link is paid (0339d)
  const { error } = await finService().rpc("pay_link_svc_sync", { p_org: ctx.org.id, p_id: row.id, p_status: r.body.status, p_paid_paise: Number(r.body.amount_paid ?? 0), p_payment_id: pay?.payment_id ?? null } as never);
  return error ? { error: friendly(error.message) } : done(`Status: ${r.body.status}.`);
}
export async function cancelLink(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await bankCtx("link");
  if (ctx.readOnly) return { error: READ_ONLY };
  const l = loose(ctx.db);
  const { data: row } = await l.from("pay_link").select("id, rzp_id, status").eq("id", idOf(str(f, "id"))).eq("org_id", ctx.org.id).maybeSingle();
  if (!row) return { error: "Not found." };
  if (row.rzp_id && row.status === "created") {
    const c = await creds(ctx.org.id);
    if (c) { const r = await cancelPaymentLink(c, row.rzp_id); if (!r.ok) return { error: r.error }; }
  }
  const { error } = await l.rpc("pay_link_cancel", { p_id: row.id });
  return error ? { error: friendly(error.message) } : done("Link cancelled.");
}
// Books on: a draft receipt voucher to post. Finance Basic (0864): a fee receipt of the student the link was for.
export async function linkReceipt(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await bankCtx("link");
  if (!ctx.manage) return { error: "Only an accountant or a Finance Head makes receipts." };
  if (ctx.readOnly) return { error: READ_ONLY };
  const { error } = await loose(ctx.db).rpc("pay_link_receipt", { p_id: idOf(str(f, "id")), p_account: idOf(str(f, "account")) });
  if (error) return { error: friendly(error.message) };
  return ctx.books ? done("Draft receipt made. Post it from Receipts.", "/receipts") : done("Fee receipt made.", "/fees/receipts");
}
