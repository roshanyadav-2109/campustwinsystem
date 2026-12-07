"use server";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { revalidatePath } from "next/cache";
import { getOpsCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { dbError, intOrNull, isDay, numOrNull, str } from "@/lib/act";
import type { ActionResult } from "@/components/action-form";
import type { SheetResult } from "@/lib/library/sheet-import";

// Stores actions (package D). Each one calls a 0319 function or writes under 0319's row security in the person's own
// session; the database checks the store. Stock only changes through movements (the CampusTwin trigger keeps it and
// never lets it go below zero).
const id = (f: FormData, k: string) => intOrNull(str(f, k));
const RO = { error: "You can look here, but not change anything." };
async function db() { const ctx = await getOpsCtx(); return { ctx, ldb: loose(ctx.db) }; }
const refresh = () => revalidatePath("/inventory", "layout");
async function call(fn: string, args: Record<string, unknown>, ok: string, fail: string): Promise<ActionResult> {
  const { ctx, ldb } = await db();
  if (ctx.readOnly) return RO;
  const { error } = await ldb.rpc(fn, args);
  if (error) return { error: dbError(error, fail) };
  refresh();
  return { ok };
}

export async function saveItem(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ctx, ldb } = await db();
  if (ctx.readOnly) return RO;
  const name = str(f, "name").slice(0, 80); const unit = str(f, "unit").slice(0, 20) || "piece";
  const min = numOrNull(str(f, "min") || "0"); const reorder = numOrNull(str(f, "reorder") || "0");
  if (!name) return { error: "Give the item a name." };
  if (min === null || min < 0 || reorder === null || reorder < 0) return { error: "Minimum and reorder quantity are numbers (0 or more)." };
  const row = { name, category: str(f, "category").slice(0, 40) || null, unit, min_stock: min, reorder_qty: reorder, code: str(f, "code").slice(0, 40) || null };
  const itemId = id(f, "id");
  const r = itemId
    ? await ldb.schema("ops").from("inventory_item").update({ ...row, active: str(f, "active") !== "0" }).eq("id", itemId).select("id")
    : await ldb.schema("ops").from("inventory_item").insert({ ...row, store_unit_id: id(f, "store") }).select("id");
  if (r.error) return { error: r.error.code === "23505" ? "This store already has an item with this name or code." : dbError(r.error, "Could not save the item.") };
  if (!r.data?.length) return { error: "You cannot change this item (it belongs to another store)." };
  const opening = numOrNull(str(f, "opening") || "0");
  if (!itemId && opening && opening > 0) await ldb.rpc("ops_inv_move", { p_item: r.data[0].id, p_kind: "received", p_qty: opening, p_note: "Opening stock" });
  refresh();
  return { ok: itemId ? "Item saved." : "Item added." };
}

export async function moveStock(_: ActionResult, f: FormData): Promise<ActionResult> {
  const kind = str(f, "kind"); const q = numOrNull(str(f, "qty"));
  if (!id(f, "item")) return { error: "Choose the item." };
  if (q === null || q === 0) return { error: "Enter the quantity." };
  if (kind === "transfer") {
    if (!id(f, "to_store")) return { error: "Choose the store it goes to." };
    return call("ops_inv_transfer", { p_item: id(f, "item"), p_to_store: id(f, "to_store"), p_qty: Math.abs(q), p_note: str(f, "note") || null }, "Sent to the other store.", "Could not transfer.");
  }
  if (!["received", "issued", "returned", "adjusted"].includes(kind)) return { error: "Choose what happened." };
  return call("ops_inv_move", { p_item: id(f, "item"), p_kind: kind, p_qty: kind === "adjusted" ? q : Math.abs(q), p_person: str(f, "person") || null,
    p_dept: str(f, "dept") || null, p_to_unit: id(f, "to_unit"), p_note: str(f, "note") || null }, "Recorded.", "Could not record the movement.");
}




export async function postCount(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ctx, ldb } = await db();
  if (ctx.readOnly) return RO;
  const rows: { item_id: number; counted: string; note: string }[] = [];
  for (const [k, v] of f.entries()) {
    const m = /^c_(\d+)$/.exec(k);
    const val = String(v).trim();
    if (!m || val === "") continue;
    if (!/^\d+(\.\d{1,2})?$/.test(val)) return { error: "Counts are numbers (up to 2 decimals)." };
    rows.push({ item_id: Number(m[1]), counted: val, note: String(f.get(`n_${m[1]}`) ?? "").slice(0, 200) });
  }
  if (!rows.length) return { error: "Enter at least one count." };
  const { data, error } = await ldb.rpc("ops_inv_count", { p_store: id(f, "store"), p_rows: rows });
  if (error) return { error: dbError(error, "Could not post the count.") };
  refresh();
  return { ok: `${data.lines} counted, ${data.changed} corrected.` };
}

export async function importItems(store: number, rows: Record<string, string>[]): Promise<SheetResult> {
  const { ctx, ldb } = await db();
  if (ctx.readOnly) return { error: "You can look here, but not change anything." };
  if (!Array.isArray(rows) || !rows.length) return { error: "The file has no rows." };
  const payload = rows.slice(0, 3000).map((r) => ({ name: String(r.name ?? "").slice(0, 80), category: String(r.category ?? "").slice(0, 40), unit: String(r.unit ?? "").slice(0, 20),
    min_stock: String(r.min_stock ?? "").slice(0, 12), reorder_qty: String(r.reorder_qty ?? "").slice(0, 12), code: String(r.code ?? "").slice(0, 40), opening: String(r.opening ?? "").slice(0, 12) }));
  const { data, error } = await ldb.rpc("ops_inv_import", { p_store: store, p_rows: payload });
  if (error) return { error: dbError(error, "The file could not be loaded.") };
  refresh();
  return { ok: Number(data.added) + Number(data.updated), extra: `${data.added} new, ${data.updated} updated`, failed: Number(data.failed),
    errors: ((data.errors ?? []) as any[]).map((e) => ({ row: Number(e.row), text: `${e.error}${e.name ? ` (${e.name})` : ""}` })) };
}
