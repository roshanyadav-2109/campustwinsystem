"use server";
import { revalidatePath } from "next/cache";
import { feeCtx, parseCsv, isDay, campusCatalog, type FeeCaps } from "@/lib/fees";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

// Every action runs as the signed-in person; the database functions check the fee role, the books lock and the
// approval rule again, these checks only give clearer messages. No redirect() (hangs on Workers): return { go }.
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const intOrNull = (s: string) => (s && /^\d+$/.test(s) ? Number(s) : null);
const num = (s: string) => {
  const n = Number(s.replace(/,/g, ""));
  return Number.isFinite(n) && Math.abs(Math.round(n * 100) - n * 100) < 1e-6 ? Math.round(n * 100) / 100 : NaN;
};
const done = (ok: string, go?: string): ActionResult => { revalidatePath("/", "layout"); return { ok, go }; };
const waiting = (id: number): ActionResult => {
  revalidatePath("/", "layout");
  return { ok: `Sent for approval (request ${id}). Another person approves it under Approvals; then do this again to complete it.` };
};

async function run(need: keyof FeeCaps, fn: string, args: Record<string, unknown>, ok: string, go?: string): Promise<ActionResult> {
  const ctx = await feeCtx(need);
  if (ctx.readOnly) return { error: "Your plan has ended, so nothing can be changed. The owner or finance head chooses a plan under Settings." };
  const { error } = await loose(ctx.db).rpc(fn, { p_org: ctx.org.id, ...args });
  if (error) return { error: friendly(error.message) };
  return done(ok, go);
}
async function table(need: keyof FeeCaps, name: string, op: "insert" | "delete", row: Record<string, unknown>, ok: string): Promise<ActionResult> {
  const ctx = await feeCtx(need);
  if (ctx.readOnly) return { error: "Your plan has ended, so nothing can be changed. The owner or finance head chooses a plan under Settings." };
  const t = loose(ctx.db).from(name);
  const { error } = op === "insert" ? await t.insert({ org_id: ctx.org.id, ...row }) : await t.delete().match({ org_id: ctx.org.id, ...row });
  if (error) return { error: friendly(error.message) };
  return done(ok);
}

// ------------------------------------------------------------ setup and masters
export async function setupFees(): Promise<ActionResult> {
  return run("setup", "fee_setup", {}, "Fee accounts are ready.", "/fees");
}

export async function saveFeeSettings(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await feeCtx("setup");
  const { error } = await loose(ctx.db).from("fee_settings").update({
    receipt_title: str(f, "receipt_title") || null, receipt_footer: str(f, "receipt_footer") || null, reg_text: str(f, "reg_text") || null,
    // without books there is no ledger account to point at: the columns stay as they are (null)
    ...(ctx.books ? { default_cash_account: intOrNull(str(f, "default_cash_account")), default_bank_account: intOrNull(str(f, "default_bank_account")) } : {}),
    updated_at: new Date().toISOString(),
  }).eq("org_id", ctx.org.id);
  if (error) return { error: friendly(error.message) };
  return done("Saved.");
}

export async function addHead(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await feeCtx("setup");
  // without books a head has no ledger account (null)
  const account = ctx.books ? intOrNull(str(f, "account_id")) : null;
  if (!str(f, "name") || (ctx.books && !account)) return { error: ctx.books ? "Enter a name and choose the account the money is credited to." : "Enter a name." };
  const kind = str(f, "kind");
  if (!["fee", "deposit", "fine", "charge"].includes(kind)) return { error: "Choose the kind of head." };
  return table("setup", "fee_head", "insert", { name: str(f, "name"), kind, account_id: account, is_tuition: f.get("is_tuition") === "on" }, "Head added.");
}

// A head counts towards the tuition (80C) certificate, or stops counting.
export async function toggleTuition(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await feeCtx("setup");
  if (ctx.readOnly) return { error: "Your plan has ended, so nothing can be changed. The owner or finance head chooses a plan under Settings." };
  const { error } = await loose(ctx.db).from("fee_head").update({ is_tuition: str(f, "on") === "1" }).match({ org_id: ctx.org.id, id: intOrNull(str(f, "id")) });
  if (error) return { error: friendly(error.message) };
  return done(str(f, "on") === "1" ? "This head now counts as tuition." : "This head no longer counts as tuition.");
}

export async function addStructure(_: ActionResult, f: FormData): Promise<ActionResult> {
  if (!str(f, "name") || !/^\d{4}-\d{2}$/.test(str(f, "fy")) || !str(f, "class_key")) return { error: "Enter the name, the year (like 2026-27) and the class or course it applies to." };
  return table("setup", "fee_structure", "insert", { name: str(f, "name"), fy: str(f, "fy"), class_key: str(f, "class_key") }, "Structure added.");
}

export async function addStructureLine(_: ActionResult, f: FormData): Promise<ActionResult> {
  const amount = num(str(f, "amount")), head = intOrNull(str(f, "head_id")), sid = intOrNull(str(f, "structure_id"));
  if (!(amount > 0) || !head || !sid) return { error: "Choose the head and enter the yearly amount." };
  return table("setup", "fee_structure_line", "insert", { structure_id: sid, head_id: head, amount, split: f.get("split") === "on" }, "Line added.");
}
export async function deleteStructureLine(_: ActionResult, f: FormData): Promise<ActionResult> {
  return table("setup", "fee_structure_line", "delete", { id: intOrNull(str(f, "id")) }, "Line removed.");
}

export async function addInstalment(_: ActionResult, f: FormData): Promise<ActionResult> {
  const pct = num(str(f, "percent")), no = intOrNull(str(f, "no")), sid = intOrNull(str(f, "structure_id"));
  if (!no || !str(f, "label") || !isDay(str(f, "due_date")) || !(pct > 0 && pct <= 100) || !sid) return { error: "Enter the number, name, due date and percent." };
  return table("setup", "fee_instalment", "insert", { structure_id: sid, no, label: str(f, "label"), due_date: str(f, "due_date"), percent: pct }, "Instalment added.");
}
export async function deleteInstalment(_: ActionResult, f: FormData): Promise<ActionResult> {
  return table("setup", "fee_instalment", "delete", { id: intOrNull(str(f, "id")) }, "Instalment removed.");
}

export async function addConcessionRule(_: ActionResult, f: FormData): Promise<ActionResult> {
  // 0862: a percent, a flat amount off each instalment, or an amount per year; one or several heads; or given automatically
  const how = str(f, "how") || (str(f, "pct") ? "pct" : str(f, "flat") ? "flat" : "");
  const value = num(str(f, "value") || str(f, "pct") || str(f, "flat"));
  const heads = [...new Set(f.getAll("head").map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0))];
  const one = intOrNull(str(f, "head_id"));
  if (one && !heads.includes(one)) heads.push(one);
  if (!str(f, "name") || !["pct", "flat", "per_year"].includes(how) || !(value > 0)) return { error: "Enter a name, how the concession is counted and its value." };
  if (how === "pct" && value > 100) return { error: "Percent must be between 0 and 100." };
  if (how === "flat" && !heads.length) return { error: "A flat amount needs the head or heads it comes off." };
  const auto = str(f, "auto_rule");
  if (auto && !["sibling", "staff_ward"].includes(auto)) return { error: "Choose who gets it automatically." };
  return table("setup", "concession_rule", "insert", {
    name: str(f, "name"), kind: str(f, "kind") || "other",
    pct: how === "pct" ? value : null, flat: how === "flat" ? value : null, per_year: how === "per_year" ? value : null,
    head_ids: heads.length ? heads : null, auto_rule: auto || null, approval_needed: f.get("approval_needed") === "on",
  }, auto ? "Concession added. It is given automatically from the next billing run." : "Concession added.");
}

export async function applyAutoConcessions(): Promise<ActionResult> {
  const ctx = await feeCtx("setup");
  const { data, error } = await loose(ctx.db).rpc("fee_apply_auto_concessions", { p_org: ctx.org.id });
  if (error) return { error: friendly(error.message) };
  return done(Number(data) ? `${data} automatic concession${Number(data) === 1 ? "" : "s"} given.` : "Nothing new to give.");
}

export async function addFineRule(_: ActionResult, f: FormData): Promise<ActionResult> {
  const amount = num(str(f, "amount")), head = intOrNull(str(f, "head_id"));
  if (!str(f, "name") || !head || !(amount > 0) || !["flat", "per_day"].includes(str(f, "mode"))) return { error: "Enter the name, the fine head, how it is charged and the amount." };
  return table("setup", "fine_rule", "insert", {
    name: str(f, "name"), head_id: head, mode: str(f, "mode"), amount, grace_days: intOrNull(str(f, "grace_days")) ?? 0, cap: str(f, "cap") ? num(str(f, "cap")) : null,
  }, "Fine rule added.");
}

// ------------------------------------------------------------ payers
export async function addPayer(_: ActionResult, f: FormData): Promise<ActionResult> {
  const row = { admission_no: str(f, "admission_no"), name: str(f, "name"), class_key: str(f, "class_key"), section: str(f, "section"), category: str(f, "category"),
    guardian_name: str(f, "guardian_name"), phone: str(f, "phone"), email: str(f, "email") };
  if (!row.admission_no || !row.name) return { error: "Enter the admission number and the name." };
  return run("setup", "add_payers", { p_rows: [row] }, "Student added.");
}

// Columns by header name: admission_no, name, class, section, category, guardian, phone, email (any order).
export async function importPayers(_: ActionResult, f: FormData): Promise<ActionResult> {
  const rows = parseCsv(str(f, "csv"));
  if (rows.length < 2) return { error: "Paste a header row and at least one student." };
  const head = rows[0].map((h) => h.trim().toLowerCase().replace(/[^a-z]+/g, "_"));
  const col = (...names: string[]) => head.findIndex((h) => names.includes(h));
  const iAdm = col("admission_no", "admission_number", "admission", "adm_no", "roll_no"), iName = col("name", "student_name", "payer_name");
  if (iAdm < 0 || iName < 0) return { error: "The first row must have admission_no and name columns." };
  const iClass = col("class", "class_key", "course", "programme", "program"), iSec = col("section"), iCat = col("category");
  const iG = col("guardian", "guardian_name", "parent"), iPh = col("phone", "mobile"), iEm = col("email");
  const out = rows.slice(1).map((r) => ({
    admission_no: (r[iAdm] ?? "").trim(), name: (r[iName] ?? "").trim(), class_key: iClass >= 0 ? (r[iClass] ?? "").trim() : "", section: iSec >= 0 ? (r[iSec] ?? "").trim() : "",
    category: iCat >= 0 ? (r[iCat] ?? "").trim() : "", guardian_name: iG >= 0 ? (r[iG] ?? "").trim() : "", phone: iPh >= 0 ? (r[iPh] ?? "").trim() : "", email: iEm >= 0 ? (r[iEm] ?? "").trim() : "",
  }));
  if (out.length > 5000) return { error: "Import at most 5,000 students at a time." };
  const ctx = await feeCtx("setup");
  const { data, error } = await loose(ctx.db).rpc("add_payers", { p_org: ctx.org.id, p_rows: out });
  if (error) return { error: friendly(error.message) };
  return done(`${data} students added.`, "/fees/payers");
}

export async function assignConcession(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await feeCtx("setup");
  const { data, error } = await loose(ctx.db).rpc("assign_concession", { p_org: ctx.org.id, p_payer: intOrNull(str(f, "payer_id")), p_rule: intOrNull(str(f, "rule_id")), p_note: str(f, "note") || null });
  if (error) return { error: friendly(error.message) };
  return data ? waiting(data) : done("Concession given. It applies to the next bills.");
}
export async function endConcession(_: ActionResult, f: FormData): Promise<ActionResult> {
  return run("setup", "end_concession", { p_id: intOrNull(str(f, "id")) }, "Concession ended.");
}

// ------------------------------------------------------------ demands and fines
export async function runDemands(_: ActionResult, f: FormData): Promise<ActionResult> {
  const sid = intOrNull(str(f, "structure_id")), no = intOrNull(str(f, "instalment"));
  if (!sid || !no) return { error: "Choose the instalment to bill." };
  const date = str(f, "date");
  if (date && !isDay(date)) return { error: "Enter a valid bill date." };
  const ctx = await feeCtx("setup");
  const l = loose(ctx.db);
  const { data, error } = await l.rpc("generate_demands", { p_org: ctx.org.id, p_structure: sid, p_instalment: no, p_date: date || null, p_post: false });
  if (error) return { error: friendly(error.message) };
  const bad = await postAll(ctx.org.id, data);
  revalidatePath("/", "layout");
  if (bad) return { error: bad + " The bills are saved; open the run and post it to the books.", go: `/fees/demands?batch=${data}` };
  return { ok: "Fees billed.", go: `/fees/demands?batch=${data}` };
}

// A run reaches the books a few hundred payers at a time, so every database call stays short.
async function postAll(org: string, batch: number): Promise<string | null> {
  const ctx = await feeCtx("setup");
  for (let i = 0; i < 60; i++) {
    const { data, error } = await loose(ctx.db).rpc("fee_post_pending", { p_org: org, p_batch: batch, p_chunks: 5 });
    if (error) return friendly(error.message);
    if (!data) return null;
  }
  return "Posting is taking long.";
}

export async function postRun(_: ActionResult, f: FormData): Promise<ActionResult> {
  const id = intOrNull(str(f, "batch"));
  const ctx = await feeCtx("setup");
  const bad = await postAll(ctx.org.id, id!);
  if (bad) return { error: bad };
  return done("Posted to the books.");
}

export async function runFines(_: ActionResult, f: FormData): Promise<ActionResult> {
  const rule = intOrNull(str(f, "rule_id"));
  if (!rule) return { error: "Choose the fine rule." };
  const asOf = str(f, "as_of");
  if (asOf && !isDay(asOf)) return { error: "Enter a valid date." };
  const ctx = await feeCtx("setup");
  const { data, error } = await loose(ctx.db).rpc("assess_fines", { p_org: ctx.org.id, p_rule: rule, p_as_of: asOf || null, p_post: false });
  if (error) return { error: friendly(error.message) };
  const bad = await postAll(ctx.org.id, data);
  revalidatePath("/", "layout");
  if (bad) return { error: bad + " The fines are saved; open the run and post it to the books.", go: `/fees/demands?batch=${data}` };
  return { ok: "Fines charged.", go: `/fees/demands?batch=${data}` };
}

export async function addCharge(_: ActionResult, f: FormData): Promise<ActionResult> {
  const amount = num(str(f, "amount"));
  if (!(amount > 0) || !intOrNull(str(f, "head_id"))) return { error: "Choose the head and enter the amount." };
  return run("setup", "add_charge", { p_payer: intOrNull(str(f, "payer_id")), p_head: intOrNull(str(f, "head_id")), p_amount: amount, p_label: str(f, "label") || null }, "Charge added.");
}

// ------------------------------------------------------------ collection
export async function collect(_: ActionResult, f: FormData): Promise<ActionResult> {
  const amount = num(str(f, "amount"));
  if (!(amount > 0)) return { error: "Enter the amount received." };
  const date = str(f, "date");
  if (date && !isDay(date)) return { error: "Enter a valid date." };
  const lines = f.getAll("line").map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0);
  const ctx = await feeCtx("collect");
  if (ctx.readOnly) return { error: "Your plan has ended, so nothing can be changed. The owner or finance head chooses a plan under Settings." };
  if (str(f, "mode") === "loan") {
    // 0862: the bank or fee-finance company pays; the lender and loan number go on the receipt
    if (!str(f, "lender") || !str(f, "loan_no")) return { error: "Enter the lender and the loan number." };
    const { data, error } = await loose(ctx.db).rpc("collect_fee_loan", {
      p_org: ctx.org.id, p_payer: intOrNull(str(f, "payer_id")), p_amount: amount, p_lender: str(f, "lender"), p_loan_no: str(f, "loan_no"),
      p_date: date || null, p_account: ctx.books ? intOrNull(str(f, "account_id")) : null, p_counter: str(f, "counter") || null,
      p_lines: lines.length ? lines : null, p_narration: str(f, "narration") || null,
    });
    if (error) return { error: friendly(error.message) };
    revalidatePath("/", "layout");
    return { ok: "Receipt saved.", go: `/print/receipt/${data}` };
  }
  const { data, error } = await loose(ctx.db).rpc("collect_fee", {
    p_org: ctx.org.id, p_payer: intOrNull(str(f, "payer_id")), p_amount: amount, p_mode: str(f, "mode"), p_date: date || null,
    p_reference: str(f, "reference") || null, p_account: ctx.books ? intOrNull(str(f, "account_id")) : null, p_cheque_no: str(f, "cheque_no") || null,
    p_cheque_bank: str(f, "cheque_bank") || null, p_cheque_date: isDay(str(f, "cheque_date")) ? str(f, "cheque_date") : null,
    p_counter: str(f, "counter") || null, p_lines: lines.length ? lines : null, p_narration: str(f, "narration") || null,
  });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/", "layout");
  return { ok: "Receipt saved.", go: `/print/receipt/${data}` };
}

export async function applyAdvance(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await feeCtx("collect");
  const { data, error } = await loose(ctx.db).rpc("apply_advance", { p_org: ctx.org.id, p_payer: intOrNull(str(f, "payer_id")) });
  if (error) return { error: friendly(error.message) };
  return done(Number(data) > 0 ? "Advance applied to the dues." : "Nothing to apply.");
}

// ------------------------------------------------------------ cheques
export async function chequeMove(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await feeCtx("setup");
  const { error } = await loose(ctx.db).rpc("cheque_move", { p_cheque: intOrNull(str(f, "id")), p_status: str(f, "status"), p_on: isDay(str(f, "on")) ? str(f, "on") : null });
  if (error) return { error: friendly(error.message) };
  return done("Cheque updated.");
}
export async function chequeBounce(_: ActionResult, f: FormData): Promise<ActionResult> {
  const charge = str(f, "charge") ? num(str(f, "charge")) : 0;
  if (!(charge >= 0)) return { error: "Enter a valid bounce charge." };
  if (charge > 0 && !intOrNull(str(f, "head_id"))) return { error: "Choose the head for the bounce charge." };
  const ctx = await feeCtx("setup");
  const { error } = await loose(ctx.db).rpc("cheque_bounce", { p_cheque: intOrNull(str(f, "id")), p_reason: str(f, "reason"), p_charge: charge, p_charge_head: intOrNull(str(f, "head_id")) });
  if (error) return { error: friendly(error.message) };
  return done("Bounce recorded. The receipt is cancelled and the dues are back.");
}

// ------------------------------------------------------------ waivers, refunds, cancellations (approval rule)
export async function waive(_: ActionResult, f: FormData): Promise<ActionResult> {
  const amount = num(str(f, "amount"));
  if (!(amount > 0)) return { error: "Enter the amount to waive." };
  const ctx = await feeCtx("setup");
  const { data, error } = await loose(ctx.db).rpc("fee_waive", { p_org: ctx.org.id, p_demand: intOrNull(str(f, "demand_id")), p_amount: amount, p_reason: str(f, "reason") });
  if (error) return { error: friendly(error.message) };
  return data ? waiting(data) : done("Waiver done.");
}
export async function refund(_: ActionResult, f: FormData): Promise<ActionResult> {
  const amount = num(str(f, "amount"));
  if (!(amount > 0)) return { error: "Enter the amount." };
  const ctx = await feeCtx("setup");
  const { data, error } = await loose(ctx.db).rpc("fee_refund", {
    p_org: ctx.org.id, p_payer: intOrNull(str(f, "payer_id")), p_line: intOrNull(str(f, "line_id")), p_amount: amount,
    p_account: ctx.books ? intOrNull(str(f, "account_id")) : null, p_reason: str(f, "reason"),
  });
  if (error) return { error: friendly(error.message) };
  return data ? waiting(data) : done("Refund recorded.");
}
export async function cancelReceipt(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await feeCtx("collect");
  const { data, error } = await loose(ctx.db).rpc("fee_cancel_receipt", { p_org: ctx.org.id, p_receipt: intOrNull(str(f, "id")), p_reason: str(f, "reason") });
  if (error) return { error: friendly(error.message) };
  return data ? waiting(data) : done("Receipt cancelled. Its number is kept.");
}

// ------------------------------------------------------------ cashier day-close
export async function closeDay(_: ActionResult, f: FormData): Promise<ActionResult> {
  const counted = num(str(f, "counted"));
  if (!(counted >= 0) || !isDay(str(f, "day"))) return { error: "Enter the day and the cash you counted." };
  return run("collect", "day_close", { p_day: str(f, "day"), p_counted: counted, p_note: str(f, "note") || null }, "Day closed.");
}
export async function reopenDay(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await feeCtx("approve");
  const { error } = await loose(ctx.db).rpc("day_reopen", { p_close: intOrNull(str(f, "id")), p_reason: str(f, "reason") });
  if (error) return { error: friendly(error.message) };
  return done("Day reopened.");
}

// Mark several cheques at once (a deposit slip, or the day's clearing): each goes through cheque_move as a single one does.
export async function chequeMoveMany(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ids = [...new Set(f.getAll("pick").map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0))];
  const status = str(f, "status");
  if (!ids.length) return { error: "Tick the cheques first." };
  if (ids.length > 50) return { error: "Tick at most 50 at a time." };
  if (status !== "deposited" && status !== "cleared") return { error: "Choose deposited or cleared." };
  const on = isDay(str(f, "on")) ? str(f, "on") : null;
  const ctx = await feeCtx("setup");
  let ok = 0;
  const failed: string[] = [];
  for (const id of ids) {
    const { error } = await loose(ctx.db).rpc("cheque_move", { p_cheque: id, p_status: status, p_on: on });
    if (error) failed.push(friendly(error.message)); else ok++;
  }
  revalidatePath("/", "layout");
  if (failed.length) return { error: `${ok} marked ${status}. ${failed.length} not: ${[...new Set(failed)].join("; ")}` };
  return { ok: `${ok} cheque${ok === 1 ? "" : "s"} marked ${status}.` };
}

// ------------------------------------------------------------ 0862: payers from CampusTwin
// Brings in (or refreshes) the students of one campus, 500 per database call, until the campus is done.
export async function syncPayers(_: ActionResult, f: FormData): Promise<ActionResult> {
  const campus = intOrNull(str(f, "campus"));
  if (!campus) return { error: "Choose the campus." };
  const ctx = await feeCtx("setup");
  if (ctx.readOnly) return { error: "Your plan has ended, so nothing can be changed. The owner or finance head chooses a plan under Settings." };
  let after = 0, added = 0, updated = 0, left = 0;
  for (let i = 0; i < 60; i++) {
    const { data, error } = await loose(ctx.db).rpc("payer_sync_campus", { p_org: ctx.org.id, p_school: campus, p_after: after, p_limit: 500 });
    if (error) return { error: friendly(error.message) };
    const d = (data ?? {}) as { done?: boolean; next?: number | null; added?: number; adopted?: number; updated?: number; left?: number };
    added += Number(d.added ?? 0) + Number(d.adopted ?? 0); updated += Number(d.updated ?? 0); left += Number(d.left ?? 0);
    if (d.done || !d.next) return done(`Synced. ${added} new, ${updated} updated, ${left} marked left.`);
    after = Number(d.next);
  }
  return done(`Synced the first part (${added} new). Press again for the rest.`);
}

// Sibling order and staff ward for payers typed in Finance (CampusTwin keeps them for its students).
export async function setFamily(_: ActionResult, f: FormData): Promise<ActionResult> {
  const rank = str(f, "sibling_rank");
  if (rank && !/^\d+$/.test(rank)) return { error: "Sibling order is a number: 1 for the eldest, 2 for the next." };
  return run("setup", "payer_set_family", { p_payer: intOrNull(str(f, "payer_id")), p_sibling_rank: rank ? Number(rank) : null, p_staff_ward: f.get("staff_ward") === "on" }, "Saved. Automatic concessions follow.");
}

// ------------------------------------------------------------ 0862: academic years, plans and structures
function addMonths(day: string, m: number): string {
  const d = new Date(day + "T00:00:00Z");
  const want = d.getUTCMonth() + m;
  const t = new Date(Date.UTC(d.getUTCFullYear(), want, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  t.setUTCDate(Math.min(d.getUTCDate(), last));
  return t.toISOString().slice(0, 10);
}
// n shares of 100 in thousandths that add up exactly.
function shares(n: number): number[] {
  const each = Math.floor(100000 / n), extra = 100000 - each * n;
  return Array.from({ length: n }, (_, i) => (each + (i < extra ? 1 : 0)) / 1000);
}
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

type PlanRow = { no: number; label: string; due_date: string; percent: number };
async function savePlan(campus: number, year: number, rows: PlanRow[], ok: string): Promise<ActionResult> {
  const ctx = await feeCtx("setup");
  if (ctx.readOnly) return { error: "Your plan has ended, so nothing can be changed. The owner or finance head chooses a plan under Settings." };
  const { data, error } = await loose(ctx.db).rpc("fee_year_plan_set", { p_org: ctx.org.id, p_school: campus, p_year: year, p_rows: rows });
  if (error) return { error: friendly(error.message) };
  return done(`${ok}${Number(data) ? ` ${data} structure${Number(data) === 1 ? "" : "s"} follow it.` : ""}`);
}

export async function setYearPlan(_: ActionResult, f: FormData): Promise<ActionResult> {
  const campus = intOrNull(str(f, "campus")), year = intOrNull(str(f, "year"));
  if (!campus || !year) return { error: "Choose the campus and the year." };
  const rows: PlanRow[] = [];
  for (let i = 0; i < 24; i++) {
    const label = str(f, `label_${i}`), due = str(f, `due_${i}`), pct = str(f, `pct_${i}`);
    if (!label && !due && !pct) continue;
    if (!label || !isDay(due) || !(num(pct) > 0)) return { error: `Instalment ${rows.length + 1} needs a name, a due date and a share.` };
    rows.push({ no: rows.length + 1, label, due_date: due, percent: num(pct) });
  }
  if (!rows.length) return { error: "Add at least one instalment." };
  return savePlan(campus, year, rows, "Plan saved.");
}

// Fills the plan from a pattern: one payment, terms, quarters, months, or the semesters of the year (colleges and universities).
export async function presetYearPlan(_: ActionResult, f: FormData): Promise<ActionResult> {
  const campus = intOrNull(str(f, "campus")), year = intOrNull(str(f, "year")), preset = str(f, "preset");
  if (!campus || !year) return { error: "Choose the campus and the year." };
  const ctx = await feeCtx("setup");
  const cs = await campusCatalog(ctx.org.id);
  const c = cs.find((x) => x.id === campus), y = c?.years.find((x) => x.id === year);
  if (!c || !y) return { error: "That year is not at this campus." };
  let rows: { label: string; due_date: string }[];
  if (preset === "annual") rows = [{ label: "Annual fees", due_date: y.start }];
  else if (preset === "terms2") rows = [0, 6].map((m, i) => ({ label: `Term ${i + 1}`, due_date: addMonths(y.start, m) }));
  else if (preset === "terms3") rows = [0, 4, 8].map((m, i) => ({ label: `Term ${i + 1}`, due_date: addMonths(y.start, m) }));
  else if (preset === "quarters") rows = [0, 3, 6, 9].map((m, i) => ({ label: `Quarter ${i + 1}`, due_date: addMonths(y.start, m) }));
  else if (preset === "months") rows = Array.from({ length: 12 }, (_, i) => { const d = addMonths(y.start, i); return { label: MONTHS[Number(d.slice(5, 7)) - 1], due_date: d }; });
  else if (preset === "semesters") {
    if (!c.higher_ed) return { error: "Semester plans are for colleges and universities." };
    const sem = y.semesters.filter((s) => s.kind !== "summer");
    rows = sem.length ? sem.map((s) => ({ label: s.kind === "odd" ? "Odd semester" : /^tri/.test(s.kind) ? `Trimester ${s.kind.slice(3)}` : /^qtr/.test(s.kind) ? `Quarter ${s.kind.slice(3)}` : "Even semester", due_date: s.starts_on }))
      : [0, 6].map((m, i) => ({ label: `Semester ${i + 1}`, due_date: addMonths(y.start, m) }));
  } else return { error: "Choose a pattern." };
  const sh = shares(rows.length);
  return savePlan(campus, year, rows.map((r, i) => ({ no: i + 1, label: r.label, due_date: r.due_date, percent: sh[i] })), "Plan filled in.");
}

export async function addCampusStructures(_: ActionResult, f: FormData): Promise<ActionResult> {
  const campus = intOrNull(str(f, "campus")), year = intOrNull(str(f, "year"));
  const classes = [...new Set(f.getAll("cls").map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0))];
  if (!campus || !year) return { error: "Choose the campus and the year." };
  if (!classes.length) return { error: "Tick the classes that need a fee structure." };
  const ctx = await feeCtx("setup");
  if (ctx.readOnly) return { error: "Your plan has ended, so nothing can be changed. The owner or finance head chooses a plan under Settings." };
  const { data, error } = await loose(ctx.db).rpc("fee_structures_add", { p_org: ctx.org.id, p_school: campus, p_year: year, p_classes: classes });
  if (error) return { error: friendly(error.message) };
  return done(`${data} structure${Number(data) === 1 ? "" : "s"} made. Add the fee heads and amounts to each.`);
}

export async function copyYear(_: ActionResult, f: FormData): Promise<ActionResult> {
  const campus = intOrNull(str(f, "campus")), from = intOrNull(str(f, "from")), to = intOrNull(str(f, "year"));
  const rise = str(f, "rise") ? num(str(f, "rise")) : 0, round = intOrNull(str(f, "round")) ?? 1;
  if (!campus || !from || !to) return { error: "Choose the year to copy from." };
  if (!Number.isFinite(rise)) return { error: "Enter the rise as a percent, like 8." };
  const ctx = await feeCtx("setup");
  if (ctx.readOnly) return { error: "Your plan has ended, so nothing can be changed. The owner or finance head chooses a plan under Settings." };
  const { data, error } = await loose(ctx.db).rpc("fee_year_copy", { p_org: ctx.org.id, p_school: campus, p_from_year: from, p_to_year: to, p_uplift: rise, p_round: round });
  if (error) return { error: friendly(error.message) };
  const d = (data ?? {}) as { structures?: number; plan_instalments?: number };
  return done(`Copied ${d.structures ?? 0} structure${d.structures === 1 ? "" : "s"}${d.plan_instalments ? ` and the ${d.plan_instalments}-instalment plan` : ""}.`);
}

export async function copyYearFy(_: ActionResult, f: FormData): Promise<ActionResult> {
  const from = str(f, "from"), to = str(f, "to");
  const rise = str(f, "rise") ? num(str(f, "rise")) : 0, round = intOrNull(str(f, "round")) ?? 1;
  if (!/^\d{4}-\d{2}$/.test(from) || !/^\d{4}-\d{2}$/.test(to)) return { error: "Enter both years like 2026-27." };
  if (!Number.isFinite(rise)) return { error: "Enter the rise as a percent, like 8." };
  const ctx = await feeCtx("setup");
  if (ctx.readOnly) return { error: "Your plan has ended, so nothing can be changed. The owner or finance head chooses a plan under Settings." };
  const { data, error } = await loose(ctx.db).rpc("fee_year_copy_fy", { p_org: ctx.org.id, p_from: from, p_to: to, p_uplift: rise, p_round: round });
  if (error) return { error: friendly(error.message) };
  const d = (data ?? {}) as { structures?: number };
  return done(`Copied ${d.structures ?? 0} structure${d.structures === 1 ? "" : "s"} to ${to}.`);
}

// A student who joins mid-year: instalments over before joining are left out, one-time fees are billed once.
export async function billJoiner(_: ActionResult, f: FormData): Promise<ActionResult> {
  const joined = str(f, "joined_on"), mode = str(f, "mode"), grace = intOrNull(str(f, "grace")) ?? 15;
  if (!isDay(joined)) return { error: "Enter the joining day." };
  if (mode !== "full" && mode !== "prorata") return { error: "Choose full or pro-rata." };
  const ctx = await feeCtx("setup");
  if (ctx.readOnly) return { error: "Your plan has ended, so nothing can be changed. The owner or finance head chooses a plan under Settings." };
  const { data, error } = await loose(ctx.db).rpc("fee_bill_joiner", { p_org: ctx.org.id, p_payer: intOrNull(str(f, "payer_id")), p_join: joined, p_mode: mode, p_grace: grace });
  if (error) return { error: friendly(error.message) };
  const d = (data ?? {}) as { billed?: number; left_out?: number };
  return done(d.billed ? `${d.billed} instalment${d.billed === 1 ? "" : "s"} billed${d.left_out ? `, ${d.left_out} left out (over before joining)` : ""}.` : "Nothing to bill yet: the next billing run bills this student.");
}
