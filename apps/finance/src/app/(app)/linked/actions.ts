"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

// Every check (who may change what, which books an id belongs to) is made again in the database (0580-0584); these only
// read the form and give clear messages.
const s = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const idOrNull = (v: string) => (/^\d+$/.test(v) ? Number(v) : null);
const done = (ok: string): ActionResult => { revalidatePath("/linked"); return { ok }; };

export async function saveMap(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const tax = s(f, "tax");
  const { data, error } = await loose(ctx.db).rpc("link_map_set", {
    p_org: ctx.org.id, p_link: s(f, "link"), p_key: s(f, "key"), p_account: idOrNull(s(f, "account")),
    p_cost_centre: idOrNull(s(f, "cc")), p_tax: tax === "" ? null : Number(tax),
  });
  if (error) return { error: friendly(error.message) };
  if (data) return { error: String(data) };
  return done("Saved");
}

export async function routeHere(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const { data, error } = await loose(ctx.db).rpc("link_route_set", { p_org: ctx.org.id, p_source_ref: s(f, "ref") });
  if (error) return { error: friendly(error.message) };
  if (data) return { error: String(data) };
  return done("Its postings now come to these books");
}

export async function retryEvent(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const id = idOrNull(s(f, "id"));
  if (!id) return { error: "Not found." };
  const { data, error } = await loose(ctx.db).rpc("link_retry", { p_org: ctx.org.id, p_event: id });
  if (error) return { error: friendly(error.message) };
  if (data) return { error: String(data) };
  return done("Sent again. It is recorded within a minute.");
}

const BACKFILL: Record<string, string> = {
  campustwin_finance_fees: "link_fee_backfill", hr_finance_payroll: "link_payroll_backfill",
  ops_finance_purchases: "link_purchase_backfill", ops_finance_assets: "link_asset_backfill",
};

export async function backfill(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const fn = BACKFILL[s(f, "link")];
  const from = s(f, "from");
  if (!fn) return { error: "Unknown link." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) return { error: "Choose the date to start from." };
  const { error } = await loose(ctx.db).rpc(fn, { p_org: ctx.org.id, p_from: from });
  if (error) return { error: friendly(error.message) };
  return done("Existing records sent. They are recorded over the next few minutes.");
}

export async function acceptAsset(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const cost = Number(s(f, "cost").replace(/,/g, ""));
  const { data, error } = await loose(ctx.db).rpc("link_asset_accept", {
    p_org: ctx.org.id, p_link: idOrNull(s(f, "id")), p_class: idOrNull(s(f, "class")), p_tag: s(f, "tag"),
    p_cost: Number.isFinite(cost) ? cost : null, p_in_use_from: s(f, "from") || null, p_cost_centre: idOrNull(s(f, "cc")),
  });
  if (error) return { error: friendly(error.message) };
  if (data) return { error: String(data) };
  return done("Added to the asset register and linked");
}

export async function attachAsset(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const dismiss = s(f, "dismiss") === "1";
  const asset = idOrNull(s(f, "asset"));
  if (!dismiss && !asset) return { error: "Choose the Finance asset." };
  const { data, error } = await loose(ctx.db).rpc("link_asset_attach", { p_org: ctx.org.id, p_link: idOrNull(s(f, "id")), p_fin_asset: dismiss ? null : asset });
  if (error) return { error: friendly(error.message) };
  if (data) return { error: String(data) };
  return done(dismiss ? "Dismissed" : "Linked");
}
