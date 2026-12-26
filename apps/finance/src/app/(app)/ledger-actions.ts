"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { isPending, isDay, intOrNull } from "@/lib/ledger";
import type { ActionResult } from "@/components/action-form";

// Package B actions: contra and notes, cost centres, funds, opening balances, period locks, year close.
// Every action runs as the signed-in person; row security and the database functions decide. No redirect() (hangs on
// Workers): actions return { go } and the browser navigates.

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const all = (f: FormData, k: string) => f.getAll(k).map((v) => String(v).trim());
const money = (s: string) => {
  const n = Number(s.replace(/,/g, ""));
  return Number.isFinite(n) && Math.abs(Math.round(n * 100) - n * 100) < 1e-6 ? Math.round(n * 100) / 100 : NaN;
};
const done = (ok: string, go?: string): ActionResult => { revalidatePath("/", "layout"); return { ok, go }; };

type Db = Awaited<ReturnType<typeof getCtx>>["db"];

// Post a saved draft; a draft that cannot be posted stays a draft with the reason shown on its page.
async function postAfterSave(db: Db, vid: number, path: string): Promise<ActionResult> {
  const { data, error } = await db.rpc("post_voucher", { p_voucher: vid });
  if (error) {
    const why = `Saved as a draft, but not posted: ${friendly(error.message)}`;
    revalidatePath("/", "layout");
    return { error: why, go: `/v/${vid}?problem=${encodeURIComponent(why)}` };
  }
  if (isPending(data)) return done("Sent for approval. It posts by itself once a second person approves it.", `/v/${vid}`);
  return done(`Posted as ${data}.`, path);
}

// ------------------------------------------------------------ contra
export async function saveContra(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org, canWrite } = await getCtx();
  if (!canWrite) return { error: "You can look at this but not change it." };
  const id = intOrNull(str(f, "id"));
  const date = str(f, "date"), amount = money(str(f, "amount"));
  const from = intOrNull(str(f, "cash_account_id")), to = intOrNull(str(f, "to_account_id"));
  if (!isDay(date)) return { error: "Choose the date." };
  if (!(amount > 0)) return { error: "Enter the amount." };
  if (!from || !to) return { error: "Choose both accounts." };
  if (from === to) return { error: "Choose two different accounts." };
  const row = {
    date, amount, cash_account_id: from, to_account_id: to, reference: str(f, "reference") || null, narration: str(f, "narration") || null,
    fund_id: intOrNull(str(f, "fund_id")), cost_centre_id: intOrNull(str(f, "cost_centre_id")),
  };
  const l = loose(db);
  let vid = id;
  if (vid) {
    const { error } = await l.from("voucher").update(row).eq("org_id", org.id).eq("id", vid).eq("status", "draft");
    if (error) return { error: friendly(error.message) };
  } else {
    const { data, error } = await l.from("voucher").insert({ org_id: org.id, kind: "contra", ...row }).select("id").single();
    if (error) return { error: friendly(error.message) };
    vid = data.id as number;
  }
  if (f.get("then") === "post") return postAfterSave(db, vid!, "/contra");
  return done("Draft saved.", `/v/${vid}`);
}

// ------------------------------------------------------------ credit and debit notes
export async function saveNote(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org, canWrite } = await getCtx();
  if (!canWrite) return { error: "You can look at this but not change it." };
  const kind = str(f, "kind");
  if (kind !== "credit_note" && kind !== "debit_note") return { error: "Unknown document." };
  const id = intOrNull(str(f, "id"));
  const date = str(f, "date"), party = intOrNull(str(f, "party_id")), orig = intOrNull(str(f, "original_id"));
  if (!isDay(date)) return { error: "Choose the date." };
  if (!party) return { error: `Choose the ${kind === "credit_note" ? "customer" : "vendor"}.` };
  const d = all(f, "item_description"), a = all(f, "item_account"), q = all(f, "item_qty"), r = all(f, "item_rate"), t = all(f, "item_tax"), c = all(f, "item_cc");
  const items: Record<string, unknown>[] = [];
  for (let i = 0; i < d.length; i++) {
    if (!d[i] && !r[i]) continue;
    const qty = Number(q[i] || "1"), rate = money(r[i] || ""), tax = Number(t[i] || "0"), account = intOrNull(a[i]);
    if (!d[i]) return { error: `Line ${i + 1}: add a description.` };
    if (!account) return { error: `Line ${i + 1}: choose the account.` };
    if (!(qty > 0)) return { error: `Line ${i + 1}: quantity must be more than zero.` };
    if (Number.isNaN(rate) || rate < 0) return { error: `Line ${i + 1}: enter the rate in rupees and paise.` };
    if (![0, 0.25, 3, 5, 12, 18, 28].includes(tax)) return { error: `Line ${i + 1}: choose a GST rate.` };
    items.push({ org_id: org.id, line_no: items.length + 1, description: d[i], account_id: account, qty, rate, tax_rate: tax, cost_centre_id: intOrNull(c[i]) });
  }
  if (!items.length) return { error: "Add at least one line." };
  const l = loose(db);
  const row = { date, party_id: party, original_id: orig, reference: str(f, "reference") || null, narration: str(f, "narration") || null, fund_id: intOrNull(str(f, "fund_id")) };
  let vid = id;
  if (vid) {
    const { error } = await l.from("voucher").update(row).eq("org_id", org.id).eq("id", vid).eq("status", "draft");
    if (error) return { error: friendly(error.message) };
    const { error: e2 } = await l.from("voucher_item").delete().eq("voucher_id", vid);
    if (e2) return { error: friendly(e2.message) };
  } else {
    const { data, error } = await l.from("voucher").insert({ org_id: org.id, kind, ...row }).select("id").single();
    if (error) return { error: friendly(error.message) };
    vid = data.id as number;
  }
  const { error } = await l.from("voucher_item").insert(items.map((x) => ({ ...x, voucher_id: vid })));
  if (error) return { error: friendly(error.message) };
  if (f.get("then") === "post") return postAfterSave(db, vid!, "/notes");
  return done("Draft saved.", `/v/${vid}`);
}

// ------------------------------------------------------------ cost centres and funds
export async function addCostCentre(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org, canWrite } = await getCtx();
  if (!canWrite) return { error: "You can look at this but not change it." };
  const code = str(f, "code"), name = str(f, "name");
  if (!/^[0-9A-Za-z][0-9A-Za-z._-]{0,19}$/.test(code)) return { error: "Use a short code of letters and digits, for example HOSTEL." };
  if (!name) return { error: "Add a name." };
  const { error } = await loose(db).from("cost_centre").insert({ org_id: org.id, code, name, category: str(f, "category") || null, parent_id: intOrNull(str(f, "parent_id")) });
  if (error) return { error: /cost_centre_org_id_code_key/.test(error.message) ? "A cost centre with this code already exists." : friendly(error.message) };
  return done("Cost centre added.");
}
export async function toggleCostCentre(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org, canWrite } = await getCtx();
  if (!canWrite) return { error: "You can look at this but not change it." };
  const { error } = await loose(db).from("cost_centre").update({ active: str(f, "active") === "1" }).eq("org_id", org.id).eq("id", intOrNull(str(f, "id")) ?? -1);
  return error ? { error: friendly(error.message) } : done("Saved.");
}
export async function addFund(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org, isAdmin } = await getCtx();
  if (!isAdmin) return { error: "Only a finance head can add a fund." };
  const code = str(f, "code"), name = str(f, "name"), kind = str(f, "kind") || "general";
  if (!/^[0-9A-Za-z][0-9A-Za-z._-]{0,19}$/.test(code)) return { error: "Use a short code of letters and digits, for example SCHOL." };
  if (!name) return { error: "Add a name." };
  if (!["general", "restricted", "fcra", "endowment"].includes(kind)) return { error: "Choose the kind of fund." };
  const { error } = await loose(db).from("fund").insert({
    org_id: org.id, code, name, kind, note: str(f, "note") || null,
    bank_account_id: intOrNull(str(f, "bank_account_id")), surplus_account_id: intOrNull(str(f, "surplus_account_id")),
  });
  if (error) return { error: /fund_org_id_code_key/.test(error.message) ? "A fund with this code already exists." : friendly(error.message) };
  return done("Fund added.");
}
export async function toggleFund(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org, isAdmin } = await getCtx();
  if (!isAdmin) return { error: "Only a finance head can change a fund." };
  const { error } = await loose(db).from("fund").update({ active: str(f, "active") === "1" }).eq("org_id", org.id).eq("id", intOrNull(str(f, "id")) ?? -1);
  return error ? { error: friendly(error.message) } : done("Saved.");
}

// Bank details, tally group, cost-centre rule and fund of one account.
export async function saveAccountExtras(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org, canWrite } = await getCtx();
  if (!canWrite) return { error: "You can look at this but not change it." };
  const ifsc = str(f, "ifsc").toUpperCase();
  if (ifsc && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) return { error: "An IFSC code has 11 characters, for example HDFC0001234." };
  const { error } = await loose(db).from("account").update({
    bank_account_no: str(f, "bank_account_no") || null, ifsc: ifsc || null, tally_group: str(f, "tally_group") || null,
    cost_centre_required: f.get("cost_centre_required") === "on", fund_id: intOrNull(str(f, "fund_id")),
  }).eq("org_id", org.id).eq("id", intOrNull(str(f, "id")) ?? -1);
  return error ? { error: friendly(error.message) } : done("Saved.");
}

// ------------------------------------------------------------ opening balances
async function postOpeningNow(db: Db, org: string, fy: string): Promise<ActionResult> {
  const { data, error } = await loose(db).rpc("post_opening", { p_org: org, p_fy: fy });
  if (error) return { error: `Saved, but not posted: ${friendly(error.message)}` };
  if (isPending(data)) return done("Sent for approval. It posts by itself once a second person approves it.");
  return done(`Opening balances posted as ${data}.`);
}
export async function saveOpening(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org, isAdmin } = await getCtx();
  if (!isAdmin) return { error: "Only a finance head can enter opening balances." };
  const fy = str(f, "fy");
  if (!/^\d{4}-\d{2}$/.test(fy)) return { error: "Choose the financial year." };
  const a = all(f, "o_account"), p = all(f, "o_party"), dr = all(f, "o_debit"), cr = all(f, "o_credit");
  const rows: Record<string, unknown>[] = [];
  for (let i = 0; i < a.length; i++) {
    if (!a[i] && !dr[i] && !cr[i]) continue;
    const debit = dr[i] ? money(dr[i]) : 0, credit = cr[i] ? money(cr[i]) : 0;
    if (!intOrNull(a[i])) return { error: `Row ${i + 1}: choose the account.` };
    if (Number.isNaN(debit) || Number.isNaN(credit) || debit < 0 || credit < 0) return { error: `Row ${i + 1}: check the amount.` };
    if ((debit > 0) === (credit > 0)) return { error: `Row ${i + 1}: enter either a debit or a credit.` };
    rows.push({ org_id: org.id, fy, account_id: Number(a[i]), party_id: intOrNull(p[i]), debit, credit });
  }
  const l = loose(db);
  const { error: e1 } = await l.from("opening_balance").delete().eq("org_id", org.id).eq("fy", fy);
  if (e1) return { error: friendly(e1.message) };
  if (rows.length) {
    const { error } = await l.from("opening_balance").insert(rows);
    if (error) return { error: friendly(error.message) };
  }
  if (f.get("then") === "post") return postOpeningNow(db, org.id, fy);
  return done("Saved.");
}
export async function postOpening(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org, isAdmin } = await getCtx();
  if (!isAdmin) return { error: "Only a finance head can post opening balances." };
  return postOpeningNow(db, org.id, str(f, "fy"));
}

// ------------------------------------------------------------ period lock and year close
export async function lockPeriod(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org, isAdmin } = await getCtx();
  if (!isAdmin) return { error: "Only a finance head can lock or unlock a period." };
  const month = str(f, "month"), lock = str(f, "lock") === "1";
  if (!isDay(month)) return { error: "Not found." };
  const { data, error } = await loose(db).rpc("lock_period", { p_org: org.id, p_month: month, p_lock: lock, p_reason: str(f, "reason") || null });
  if (error) return { error: friendly(error.message) };
  return done(isPending(data) ? "Waiting for approval to unlock." : lock ? "Month locked." : "Month unlocked.");
}
export async function closeYear(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org, isAdmin } = await getCtx();
  if (!isAdmin) return { error: "Only a finance head can close a year." };
  const { data, error } = await loose(db).rpc("close_year", { p_org: org.id, p_fy: str(f, "fy"), p_override: str(f, "override") || null });
  if (error) return { error: friendly(error.message) };
  return done(isPending(data) ? "Waiting for approval to close the year." : "Year closed.");
}
export async function reopenYear(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org, isAdmin } = await getCtx();
  if (!isAdmin) return { error: "Only a finance head can reopen a year." };
  const { data, error } = await loose(db).rpc("reopen_year", { p_org: org.id, p_fy: str(f, "fy"), p_reason: str(f, "reason") });
  if (error) return { error: friendly(error.message) };
  return done(isPending(data) ? "Waiting for approval to reopen the year." : "Year reopened.");
}
