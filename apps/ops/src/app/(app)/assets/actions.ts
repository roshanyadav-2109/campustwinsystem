"use server";
import { actor, done, dbError, str, isDay, intOrNull, numOrNull } from "@/lib/act";
import { ASSET_STATUS, ASSET_EVENTS } from "@/lib/facilities/labels";
import type { ActionResult } from "@/components/action-form";

// The asset register (0320): row rules let a unit's staff add and change its assets; history entries are never changed.

const day = (f: FormData, k: string) => { const v = str(f, k); return isDay(v) ? v : null; };

export async function saveAsset(_: ActionResult, f: FormData): Promise<ActionResult> {
  const a = await actor();
  const id = intOrNull(str(f, "id"));
  const code = str(f, "code"), name = str(f, "name");
  if (!code || code.length > 40) return { error: "Give the asset a tag or code (up to 40 letters)." };
  if (!name || name.length > 160) return { error: "Give the asset a name." };
  const unit = intOrNull(str(f, "unit"));
  if (!unit) return { error: "Choose where it is registered." };
  const status = str(f, "status") || "in_use";
  if (!ASSET_STATUS.some(([k]) => k === status)) return { error: "Choose a status." };
  for (const k of ["purchase_date", "warranty_to", "amc_from", "amc_to", "insured_to"]) if (str(f, k) && !isDay(str(f, k))) return { error: "Check the dates." };
  const value = numOrNull(str(f, "purchase_value")), amc = numOrNull(str(f, "amc_cost"));
  if ((value != null && value < 0) || (amc != null && amc < 0)) return { error: "Amounts cannot be negative." };
  const t = (k: string, n: number) => str(f, k).slice(0, n) || null;
  const row = {
    unit_id: unit, facility_id: intOrNull(str(f, "facility")), code, name, category: t("category", 60), make: t("make", 80), model: t("model", 80),
    serial_no: t("serial_no", 80), purchase_date: day(f, "purchase_date"), purchase_value: value, supplier: t("supplier", 160), invoice_no: t("invoice_no", 60),
    warranty_to: day(f, "warranty_to"), amc_vendor: t("amc_vendor", 160), amc_contact: t("amc_contact", 160), amc_from: day(f, "amc_from"), amc_to: day(f, "amc_to"),
    sub_category: t("sub_category", 60), insurer: t("insurer", 160), policy_no: t("policy_no", 80), insured_to: day(f, "insured_to"),
    amc_cost: amc, amc_visits_per_year: intOrNull(str(f, "amc_visits")), status, assigned_staff_id: intOrNull(str(f, "assigned")), notes: t("notes", 1000),
  };
  if (row.amc_from && row.amc_to && row.amc_to < row.amc_from) return { error: "The AMC ends before it starts." };
  // the institution's own fields (1139): sent only by a form that shows them; the database checks them
  if (str(f, "own_fields")) {
    const extra: Record<string, string> = {};
    for (const [k, v] of f.entries()) if (/^x_\d+$/.test(k) && typeof v === "string" && v.trim()) extra[k.slice(2)] = v.trim().slice(0, 200);
    Object.assign(row, { extra });
  }
  if (id) {
    const { error, count } = await a.ldb.schema("ops").from("asset").update(row, { count: "exact" }).eq("id", id);
    if (error) return { error: /duplicate|unique/i.test(error.message ?? "") ? "Another asset already has that code." : dbError(error) };
    if (!count) return { error: "You cannot change this asset." };
    return { ...done("Saved."), go: `/assets/${id}` };
  }
  const { data, error } = await a.ldb.schema("ops").from("asset").insert(row).select("id").single();
  if (error) return { error: /duplicate|unique/i.test(error.message ?? "") ? "Another asset already has that code." : dbError(error) };
  return { ...done("Asset added."), go: `/assets/${data.id}` };
}

// A history entry; a move or status change also updates the asset itself.
export async function addEvent(_: ActionResult, f: FormData): Promise<ActionResult> {
  const a = await actor();
  const asset = intOrNull(str(f, "asset"));
  const kind = str(f, "kind");
  if (!asset || !ASSET_EVENTS.some(([k]) => k === kind)) return { error: "Choose what happened." };
  const on = day(f, "on_date");
  const cost = numOrNull(str(f, "cost"));
  if (cost != null && cost < 0) return { error: "Cost cannot be negative." };
  const note = str(f, "note").slice(0, 1000);
  const { data: cur } = await a.ldb.schema("ops").from("asset").select("id, unit_id, status").eq("id", asset).maybeSingle();
  if (!cur) return { error: "Asset not found." };
  const toUnit = kind === "move" ? intOrNull(str(f, "to_unit")) : null;
  if (kind === "move" && !toUnit) return { error: "Choose where it moved to." };
  if ((kind === "write_off" || kind === "status") && note.length < 3) return { error: "Say why (for the audit)." };
  const patch: Record<string, unknown> = {};
  if (kind === "move") patch.unit_id = toUnit;
  if (kind === "write_off") patch.status = "written_off";
  if (kind === "status") { const s = str(f, "status"); if (ASSET_STATUS.some(([k]) => k === s)) patch.status = s; }
  if (kind === "assign") patch.assigned_staff_id = intOrNull(str(f, "person"));
  if (kind === "return") patch.assigned_staff_id = null;
  // the asset changes first (a move needs write access to the new place too), then the history entry
  if (Object.keys(patch).length) {
    const { error: e2, count } = await a.ldb.schema("ops").from("asset").update(patch, { count: "exact" }).eq("id", asset);
    if (e2) return { error: dbError(e2) };
    if (!count) return { error: "You cannot change this asset." };
  }
  const { error } = await a.ldb.schema("ops").from("asset_event").insert({
    asset_id: asset, kind, on_date: on ?? undefined, cost, note: note || null, from_unit_id: kind === "move" ? cur.unit_id : null, to_unit_id: toUnit,
  });
  if (error) return { error: dbError(error) };
  return done("Saved to the asset's history.");
}

// who looks after a category (1130): the office or the head of facilities
export async function setCategoryPerson(_: ActionResult, f: FormData): Promise<ActionResult> {
  const a = await actor();
  const staff = intOrNull(str(f, "staff"));
  const category = str(f, "category").slice(0, 60);
  if (!staff || !category) return { error: "Choose the category and the person." };
  const { error } = await a.ldb.rpc("ops_asset_category_set", { p_category: category, p_staff: staff, p_on: str(f, "on") !== "0" });
  if (error) return { error: dbError(error) };
  return done(str(f, "on") === "0" ? "Removed." : "Saved.");
}

// own fields of a category (1139): the office or the head of facilities
export async function addField(_: ActionResult, f: FormData): Promise<ActionResult> {
  const a = await actor();
  const { error } = await a.ldb.rpc("ops_asset_field_add", { p_category: str(f, "category"), p_name: str(f, "name"), p_kind: str(f, "kind"), p_required: f.get("required") === "on" });
  if (error) return { error: dbError(error) };
  return done("Field added.");
}
export async function removeField(_: ActionResult, f: FormData): Promise<ActionResult> {
  const a = await actor();
  const id = intOrNull(str(f, "id"));
  if (!id) return { error: "Not found." };
  const { error } = await a.ldb.rpc("ops_asset_field_remove", { p_id: id });
  if (error) return { error: dbError(error) };
  return done("Field removed.");
}

// a holder's request to return (1140): the person in charge accepts it or sends it back
export async function decideReturn(_: ActionResult, f: FormData): Promise<ActionResult> {
  const a = await actor();
  const id = intOrNull(str(f, "id"));
  const accept = str(f, "decision") === "accept";
  if (!id) return { error: "Not found." };
  const { error } = await a.ldb.rpc("ops_asset_return_decide", { p_id: id, p_accept: accept, p_condition: accept ? str(f, "condition") || null : null, p_reply: str(f, "reply").slice(0, 300) || null });
  if (error) return { error: dbError(error) };
  return done(accept ? "Accepted. It is free again." : "Sent back.");
}
