"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { isPending, isDay, intOrNull } from "@/lib/ledger";
import type { ActionResult } from "@/components/action-form";

// Tally-depth actions (0343): interest, post-dated cheques, memo and optional vouchers, reversing journals, foreign currency, cost
// categories. Every action runs as the signed-in person; the database functions check the role again. No redirect() (hangs on Workers).

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const num = (s: string) => { const n = Number(s.replace(/,/g, "")); return Number.isFinite(n) ? n : NaN; };
const money = (s: string) => { const n = num(s); return Number.isFinite(n) && Math.abs(Math.round(n * 100) - n * 100) < 1e-6 ? Math.round(n * 100) / 100 : NaN; };
const done = (ok: string, go?: string): ActionResult => { revalidatePath("/", "layout"); return { ok, go }; };

async function writer() {
  const c = await getCtx();
  return c.canWrite ? c : null;
}

// ------------------------------------------------------------ interest
export async function saveInterestSettings(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const rate = num(str(f, "rate")), grace = Number(str(f, "grace") || "0"), mode = str(f, "pdc_mode");
  if (!(rate >= 0 && rate <= 100)) return { error: "Enter a yearly rate between 0 and 100." };
  if (!Number.isInteger(grace) || grace < 0 || grace > 365) return { error: "Grace days must be a whole number up to 365." };
  const { error } = await loose(db).rpc("depth_settings_save", { p_org: org.id, p_rate: rate, p_grace: grace, p_pdc_mode: mode });
  if (error) return { error: friendly(error.message) };
  return done("Saved.");
}

export async function savePartyInterest(_: ActionResult, f: FormData): Promise<ActionResult> {
  const c = await writer();
  if (!c) return { error: "You can look at this but not change it." };
  const party = intOrNull(str(f, "party_id"));
  if (!party) return { error: "Choose the customer or vendor." };
  const rate = str(f, "rate") === "" ? null : num(str(f, "rate"));
  const grace = str(f, "grace") === "" ? null : Number(str(f, "grace"));
  if (rate !== null && !(rate >= 0 && rate <= 100)) return { error: "Enter a yearly rate between 0 and 100, or leave it empty for the default." };
  if (grace !== null && (!Number.isInteger(grace) || grace < 0 || grace > 365)) return { error: "Grace days must be a whole number up to 365." };
  const { error } = await loose(c.db).from("party").update({ interest_rate: rate, interest_grace: grace }).eq("org_id", c.org.id).eq("id", party);
  if (error) return { error: friendly(error.message) };
  return done("Saved.");
}

export async function postInterest(_: ActionResult, f: FormData): Promise<ActionResult> {
  const c = await writer();
  if (!c) return { error: "You can look at this but not change it." };
  const asOn = str(f, "as_on"), kind = str(f, "kind");
  if (!isDay(asOn)) return { error: "Choose the date." };
  const { data, error } = await loose(c.db).rpc("interest_post", { p_org: c.org.id, p_as_on: asOn, p_kind: kind === "payable" ? "payable" : "receivable", p_sources: null, p_post: f.get("post") === "1" });
  if (error) return { error: friendly(error.message) };
  const list = (data ?? []) as { voucher: number; result: string | null }[];
  if (!list.length) return done("Nothing new to charge as on that date.");
  const held = list.filter((x) => isPending(x.result)).length;
  return done(`${list.length} interest note${list.length > 1 ? "s" : ""} made${f.get("post") === "1" ? (held ? `; ${held} sent for approval` : " and posted") : " as drafts"}.`, list.length === 1 ? `/v/${list[0].voucher}` : undefined);
}

// ------------------------------------------------------------ post-dated cheques
export async function addPdc(_: ActionResult, f: FormData): Promise<ActionResult> {
  const c = await writer();
  if (!c) return { error: "You can look at this but not change it." };
  const kind = str(f, "kind"), party = intOrNull(str(f, "party_id")), bank = intOrNull(str(f, "bank_id"));
  const date = str(f, "cheque_date"), amount = money(str(f, "amount")), no = str(f, "cheque_no");
  if (kind !== "received" && kind !== "issued") return { error: "Choose received or issued." };
  if (!party) return { error: "Choose the customer or vendor." };
  if (!bank) return { error: "Choose the bank account." };
  if (!no) return { error: "Enter the cheque number." };
  if (!isDay(date)) return { error: "Choose the cheque date." };
  if (!(amount > 0)) return { error: "Enter the amount." };
  const l = loose(c.db);
  const against = intOrNull(str(f, "against"));
  let allocs: { against: number; amount: number }[] = [];
  if (against) {
    const { data: bal } = await l.rpc("outstanding", { p_voucher: against });
    const due = Number(bal ?? 0);
    if (due > 0) allocs = [{ against, amount: Math.min(due, amount) }];
  }
  const { error } = await l.rpc("pdc_add", { p_org: c.org.id, p_kind: kind, p_party: party, p_bank: bank, p_no: no, p_drawn_bank: str(f, "drawn_bank") || null, p_date: date, p_amount: amount, p_allocs: allocs, p_narration: str(f, "narration") || null });
  if (error) return { error: friendly(error.message) };
  return done("Cheque noted. It enters the books on the cheque date.");
}

export async function pdcAct(_: ActionResult, f: FormData): Promise<ActionResult> {
  const c = await writer();
  if (!c) return { error: "You can look at this but not change it." };
  const id = intOrNull(str(f, "id")), act = str(f, "act");
  if (!id) return { error: "Unknown cheque." };
  const l = loose(c.db);
  if (act === "cancel") {
    const { error } = await l.rpc("pdc_cancel", { p_id: id });
    return error ? { error: friendly(error.message) } : done("Cheque cancelled.");
  }
  if (act === "mature") {
    const { data, error } = await l.rpc("pdc_mature_now", { p_id: id });
    return error ? { error: friendly(error.message) } : done("Receipt or payment made.", data ? `/v/${data}` : undefined);
  }
  if (act === "bounce") {
    const charge = str(f, "charge") ? money(str(f, "charge")) : null;
    const { data, error } = await l.rpc("pdc_bounce", { p_id: id, p_reason: str(f, "reason"), p_on: isDay(str(f, "on")) ? str(f, "on") : null, p_charge: charge, p_charge_account: intOrNull(str(f, "charge_account")) });
    if (error) return { error: friendly(error.message) };
    return done(isPending(data) ? "Sent for approval; the cheque is marked bounced once the cancel is approved." : "Marked as bounced. The receipt is cancelled and the invoice is open again.");
  }
  return { error: "Unknown action." };
}

export async function runPdc(_: ActionResult, _f: FormData): Promise<ActionResult> {
  const c = await writer();
  if (!c) return { error: "You can look at this but not change it." };
  const { data, error } = await loose(c.db).rpc("pdc_run", { p_org: c.org.id, p_as_of: new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10) });
  if (error) return { error: friendly(error.message) };
  return done(Number(data) ? `${data} cheque${Number(data) > 1 ? "s" : ""} brought into the books.` : "No cheque has fallen due.");
}

// ------------------------------------------------------------ memo, optional, reversing, currency on a draft
export async function saveVoucherOptions(_: ActionResult, f: FormData): Promise<ActionResult> {
  const c = await writer();
  if (!c) return { error: "You can look at this but not change it." };
  const id = intOrNull(str(f, "id"));
  if (!id) return { error: "Unknown voucher." };
  const cur = (str(f, "currency") || "INR").toUpperCase();
  if (!/^[A-Z]{3}$/.test(cur)) return { error: "A currency is three letters, such as USD." };
  const rate = cur === "INR" ? null : num(str(f, "rate"));
  if (cur !== "INR" && !(rate! > 0)) return { error: "Enter the exchange rate." };
  const fc = str(f, "fc_amount") ? money(str(f, "fc_amount")) : null;
  if (fc !== null && !(fc > 0)) return { error: `Enter the amount in ${cur}.` };
  const rev = str(f, "reverse_on");
  if (rev && !isDay(rev)) return { error: "Choose the reversal date." };
  let allocs: { against: number; fc: number }[] | null = null;
  if (f.get("has_docs") === "1") {
    allocs = [];
    for (const [k, v] of f.entries()) {
      const m = /^fc_(\d+)$/.exec(k);
      const x = m ? money(String(v)) : NaN;
      if (m && x > 0) allocs.push({ against: Number(m[1]), fc: x });
    }
  }
  const { error } = await loose(c.db).rpc("voucher_options", { p_voucher: id, p_mode: str(f, "mode") || "regular", p_reverse_on: rev || null, p_currency: cur, p_rate: rate, p_fc_amount: fc, p_allocs: allocs });
  if (error) return { error: friendly(error.message) };
  return done("Saved.", `/v/${id}`);
}

export async function makeRegular(_: ActionResult, f: FormData): Promise<ActionResult> {
  const c = await writer();
  if (!c) return { error: "You can look at this but not change it." };
  const id = intOrNull(str(f, "id"));
  if (!id) return { error: "Unknown voucher." };
  const { error } = await loose(c.db).rpc("voucher_make_regular", { p_voucher: id });
  if (error) return { error: friendly(error.message) };
  return done("It is now a regular draft. Open it to post.", `/v/${id}`);
}

export async function reverseNow(_: ActionResult, f: FormData): Promise<ActionResult> {
  const c = await writer();
  if (!c) return { error: "You can look at this but not change it." };
  const id = intOrNull(str(f, "id"));
  if (!id) return { error: "Unknown voucher." };
  const { data, error } = await loose(c.db).rpc("journal_reverse", { p_voucher: id });
  if (error) return { error: friendly(error.message) };
  return done("Reversed.", `/v/${data}`);
}

// ------------------------------------------------------------ foreign currency
export async function saveFxRate(_: ActionResult, f: FormData): Promise<ActionResult> {
  const c = await writer();
  if (!c) return { error: "You can look at this but not change it." };
  const cur = str(f, "currency").toUpperCase(), date = str(f, "on_date"), rate = num(str(f, "rate"));
  if (!/^[A-Z]{3}$/.test(cur) || cur === "INR") return { error: "Enter a currency such as USD." };
  if (!isDay(date)) return { error: "Choose the date." };
  if (!(rate > 0)) return { error: "Enter the rate in rupees for one unit." };
  const { error } = await loose(c.db).from("fx_rate").upsert({ org_id: c.org.id, currency: cur, on_date: date, rate }, { onConflict: "org_id,currency,on_date" });
  if (error) return { error: friendly(error.message) };
  return done("Rate saved.");
}

export async function revalue(_: ActionResult, f: FormData): Promise<ActionResult> {
  const c = await writer();
  if (!c) return { error: "You can look at this but not change it." };
  const asOn = str(f, "as_on");
  if (!isDay(asOn)) return { error: "Choose the date." };
  const rates: Record<string, number> = {};
  for (const [k, v] of f.entries()) {
    const m = /^rate_([A-Z]{3})$/.exec(k);
    const x = m ? num(String(v)) : NaN;
    if (m && x > 0) rates[m[1]] = x;
  }
  const { data, error } = await loose(c.db).rpc("fx_revalue", { p_org: c.org.id, p_as_on: asOn, p_rates: Object.keys(rates).length ? rates : null, p_post: f.get("post") === "1" });
  if (error) return { error: friendly(error.message) };
  const r = data as { voucher: number | null; net: number; result?: string | null };
  if (!r.voucher) return done("Nothing to revalue as on that date.");
  return done(isPending(r.result) ? "Revaluation journal sent for approval." : `Revaluation journal made${r.result ? ` and posted (${r.result})` : " as a draft"}. It reverses the next day.`, `/v/${r.voucher}`);
}

// ------------------------------------------------------------ cost categories
export async function addCostCategory(_: ActionResult, f: FormData): Promise<ActionResult> {
  const c = await writer();
  if (!c) return { error: "You can look at this but not change it." };
  const name = str(f, "name");
  if (!name || name.length > 60) return { error: "Enter a name of up to 60 characters." };
  const { error } = await loose(c.db).from("cost_category").insert({ org_id: c.org.id, name });
  if (error) return { error: friendly(error.message.includes("duplicate") ? "That category already exists." : error.message) };
  return done("Category added.");
}

export async function setCostCategory(_: ActionResult, f: FormData): Promise<ActionResult> {
  const c = await writer();
  if (!c) return { error: "You can look at this but not change it." };
  const id = intOrNull(str(f, "id")), cat = intOrNull(str(f, "category_id"));
  if (!id) return { error: "Unknown cost centre." };
  const l = loose(c.db);
  let name: string | null = null;
  if (cat) {
    const { data } = await l.from("cost_category").select("name").eq("org_id", c.org.id).eq("id", cat).maybeSingle();
    if (!data) return { error: "Unknown category." };
    name = (data as { name: string }).name;
  }
  const { error } = await l.from("cost_centre").update({ category_id: cat, category: name }).eq("org_id", c.org.id).eq("id", id);
  if (error) return { error: friendly(error.message) };
  return done("Saved.");
}
