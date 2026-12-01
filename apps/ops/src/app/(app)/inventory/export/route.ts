/* eslint-disable @typescript-eslint/no-explicit-any */
import { getOpsCtx, seesArea } from "@/lib/context";
import { loose } from "@/lib/loose";
import { csvLine } from "@/lib/csv";

// CSV downloads for a store (package D): the stock list and the consumption for a period. Row security and the 0319
// function decide which store's rows come back.
const isDay = (s: string | null) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);

export async function GET(req: Request) {
  const ctx = await getOpsCtx();
  if (!seesArea(ctx, "inventory")) return new Response("Not found", { status: 404 });
  const u = new URL(req.url);
  const store = /^\d+$/.test(u.searchParams.get("u") ?? "") ? Number(u.searchParams.get("u")) : null;
  if (!store) return new Response("Choose a store", { status: 400 });
  const what = u.searchParams.get("what");
  const ldb = loose(ctx.db);
  let lines: string[];
  if (what === "items") {
    const { data } = await ldb.schema("ops").from("inventory_item").select("name, code, category, unit, stock, min_stock, reorder_qty, active").eq("store_unit_id", store).order("name").limit(5000);
    lines = [csvLine(["Item", "Code", "Category", "Unit", "In stock", "Minimum", "Usual order", "In use"]),
      ...((data ?? []) as any[]).map((r) => csvLine([r.name, r.code ?? "", r.category ?? "", r.unit, Number(r.stock), Number(r.min_stock), Number(r.reorder_qty), r.active ? "yes" : "no"]))];
  } else if (what === "consumption") {
    const from = u.searchParams.get("from"); const to = u.searchParams.get("to");
    if (!isDay(from) || !isDay(to)) return new Response("Choose the period", { status: 400 });
    const { data } = await ldb.rpc("ops_inv_consumption", { p_store: store, p_from: from, p_to: to });
    lines = [csvLine(["Received by", "Department", "Item", "Unit", "Quantity", "Times"]),
      ...((data ?? []) as any[]).map((r) => csvLine([r.to_unit, r.dept, r.item, r.unit, Number(r.qty), Number(r.moves)]))];
  } else return new Response("Unknown report", { status: 400 });
  return new Response("﻿" + lines.join("\r\n") + "\r\n", {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="store-${what}.csv"`, "Cache-Control": "no-store" },
  });
}
