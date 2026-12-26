"use server";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { str, idOf, money, isDay, done, rpc, READ_ONLY } from "@/lib/f";
import type { ActionResult } from "@/components/action-form";

// Package F: fixed assets. Rates and lives are the organisation's to edit; depreciation and disposal post through the ledger.
const num = (s: string) => { if (s === "") return null; const n = Number(s); return Number.isFinite(n) && n > 0 ? n : NaN; };

export async function setupAssets(): Promise<ActionResult> {
  return rpc("assets_setup", { p_org: (await getCtx()).org.id }, "Starter asset classes added. Check the lives and rates with your auditor.");
}

export async function saveClass(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org, canWrite, readOnly } = await getCtx();
  if (readOnly) return { error: READ_ONLY };
  if (!canWrite) return { error: "You can look at this but not change it." };
  const life = num(str(f, "life_years")), rate = num(str(f, "book_rate")), tax = str(f, "tax_rate") === "" ? null : Number(str(f, "tax_rate"));
  const resid = Number(str(f, "residual_pct") || "5");
  const name = str(f, "name");
  if (!name) return { error: "Give the class a name." };
  const method = str(f, "method") === "wdv" ? "wdv" : "slm";
  if (Number.isNaN(life) || Number.isNaN(rate) || (tax !== null && !(tax >= 0 && tax <= 100)) || !(resid >= 0 && resid <= 100)) return { error: "Life, rates and residual must be numbers (rates between 0 and 100)." };
  if (method === "slm" && !life) return { error: "Straight line needs the life in years." };
  if (method === "wdv" && !rate && !life) return { error: "Written-down value needs a yearly rate, or the life to work it out from." };
  const row = {
    name, asset_account_id: idOf(str(f, "asset_account_id")), accum_account_id: idOf(str(f, "accum_account_id")), expense_account_id: idOf(str(f, "expense_account_id")),
    method, life_years: life, book_rate: rate, residual_pct: resid, tax_rate: tax, tax_block: str(f, "tax_block") || null,
  };
  if (!row.asset_account_id || !row.accum_account_id || !row.expense_account_id) return { error: "Choose the three accounts." };
  const l = loose(db);
  const { data: have } = await l.from("asset_class").select("id").eq("org_id", org.id).eq("name", name).maybeSingle();
  const { error } = have ? await l.from("asset_class").update(row).eq("org_id", org.id).eq("id", have.id) : await l.from("asset_class").insert({ org_id: org.id, ...row });
  if (error) return { error: friendly(error.message) };
  return done("Class saved.", "/assets/classes");
}

export async function addAsset(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org, canWrite, readOnly } = await getCtx();
  if (readOnly) return { error: READ_ONLY };
  if (!canWrite) return { error: "You can look at this but not change it." };
  const cost = money(str(f, "cost")), resid = str(f, "residual") === "" ? 0 : money(str(f, "residual")), opening = str(f, "opening_accum") === "" ? 0 : money(str(f, "opening_accum"));
  const from = str(f, "in_use_from"), bought = str(f, "purchase_date");
  const life = num(str(f, "life_years")), rate = num(str(f, "book_rate"));
  if (!str(f, "tag") || !str(f, "name")) return { error: "Give the asset a tag and a name." };
  if (!idOf(str(f, "class_id"))) return { error: "Choose the asset class." };
  if (!(cost > 0)) return { error: "Enter the cost." };
  if (Number.isNaN(resid) || Number.isNaN(opening) || resid > cost) return { error: "Residual value cannot be more than the cost." };
  if (!isDay(from)) return { error: "Choose the date it was put to use." };
  if (bought && !isDay(bought)) return { error: "The purchase date is not valid." };
  if (Number.isNaN(life) || Number.isNaN(rate)) return { error: "Life and rate must be numbers." };
  const m = str(f, "method");
  const { error } = await loose(db).from("asset").insert({
    org_id: org.id, tag: str(f, "tag"), name: str(f, "name"), class_id: idOf(str(f, "class_id")), cost, residual: resid, purchase_date: bought || null, in_use_from: from,
    method: m === "slm" || m === "wdv" ? m : null, life_years: life, book_rate: rate, opening_accum: opening,
    cost_centre_id: idOf(str(f, "cost_centre_id")), fund_id: idOf(str(f, "fund_id")), location: str(f, "location") || null, serial_no: str(f, "serial_no") || null,
    party_id: idOf(str(f, "party_id")), source_item_id: idOf(str(f, "source_item_id")),
  });
  if (error) return { error: friendly(error.message) };
  return done("Asset added.", "/assets");
}

export async function runDepreciation(_: ActionResult, f: FormData): Promise<ActionResult> {
  const day = str(f, "as_of"), kind = str(f, "kind") === "annual" ? "annual" : "monthly";
  if (!isDay(day)) return { error: "Choose the month." };
  return rpc("asset_depreciation_run", { p_org: (await getCtx()).org.id, p_asof: day, p_kind: kind },
    (d) => (d === "none" ? "Nothing to depreciate for that period." : `Depreciation posted as ${d}.`), "/assets/depreciation");
}

export async function cancelRun(_: ActionResult, f: FormData): Promise<ActionResult> {
  const id = idOf(str(f, "id"));
  if (!id) return { error: "Unknown run." };
  return rpc("asset_run_cancel", { p_run: id }, "Run cancelled.", "/assets/depreciation");
}

export async function disposeAsset(_: ActionResult, f: FormData): Promise<ActionResult> {
  const id = idOf(str(f, "id")), day = str(f, "date"), proceeds = str(f, "proceeds") === "" ? 0 : money(str(f, "proceeds"));
  if (!id) return { error: "Unknown asset." };
  if (!isDay(day)) return { error: "Choose the date of sale or disposal." };
  if (Number.isNaN(proceeds) || proceeds < 0) return { error: "Enter the sale amount (0 if scrapped)." };
  return rpc("asset_dispose", { p_asset: id, p_date: day, p_proceeds: proceeds, p_account: idOf(str(f, "account_id")), p_narration: str(f, "narration") || null },
    (d) => `Disposal posted as ${d}.`, `/assets/${id}`);
}

export async function verifyAssets(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org, canWrite, readOnly } = await getCtx();
  if (readOnly) return { error: READ_ONLY };
  if (!canWrite) return { error: "You can look at this but not change it." };
  const ids = f.getAll("ids").map((v) => idOf(String(v))).filter((v): v is number => !!v);
  if (!ids.length) return { error: "Tick the assets you checked." };
  const day = str(f, "date");
  if (!isDay(day)) return { error: "Choose the date of the check." };
  const { error } = await loose(db).from("asset").update({ verified_on: day, verified_note: str(f, "note") || null }).eq("org_id", org.id).in("id", ids);
  if (error) return { error: friendly(error.message) };
  return done(`${ids.length} asset(s) marked as verified.`, "/assets/depreciation");
}
