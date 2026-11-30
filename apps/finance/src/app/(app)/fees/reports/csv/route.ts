import { NextResponse, type NextRequest } from "next/server";
import { feeCtx, csvLine } from "@/lib/fees";
import { loose } from "@/lib/loose";
import { fyOf, todayIST } from "@/lib/format";

// Fee reports as CSV (the same functions as the screens).
export async function GET(req: NextRequest) {
  const { db, org } = await feeCtx("all");
  const sp = req.nextUrl.searchParams;
  const ok = (s: string | null) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);
  const to = ok(sp.get("to")) ? sp.get("to")! : todayIST();
  const from = ok(sp.get("from")) && sp.get("from")! <= to ? sp.get("from")! : fyOf(to).start;
  const r = sp.get("r") ?? "collection";
  const by = ["day", "mode", "head", "class", "cashier"].includes(sp.get("by") ?? "") ? sp.get("by")! : "day";
  const l = loose(db);
  let fn: string, args: Record<string, unknown>, cols: string[];
  if (r === "head") { fn = "fee_by_head"; args = { p_from: from, p_to: to }; cols = ["head", "kind", "demanded", "concession", "waived", "collected", "outstanding"]; }
  else if (r === "ageing") { fn = "fee_ageing"; args = { p_as_of: to }; cols = ["class_key", "payers", "not_yet_due", "age_0_30", "age_31_60", "age_61_90", "age_over_90", "total"]; }
  else if (r === "concessions") { fn = "fee_concessions"; args = { p_from: from, p_to: to }; cols = ["admission_no", "name", "class_key", "category", "gross", "concession", "waived"]; }
  else { fn = "fee_collection"; args = { p_from: from, p_to: to, p_by: by }; cols = ["bucket", "receipts", "amount"]; }
  const { data, error } = await l.rpc(fn, { p_org: org.id, ...args });
  if (error) return new NextResponse("Could not build the report.", { status: 400 });
  const rows = (data ?? []) as Record<string, unknown>[];
  const body = [csvLine(cols), ...rows.map((x) => csvLine(cols.map((c) => x[c])))].join("\r\n");
  return new NextResponse("﻿" + body, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="fees-${r}-${from}-${to}.csv"`, "cache-control": "no-store" } });
}
