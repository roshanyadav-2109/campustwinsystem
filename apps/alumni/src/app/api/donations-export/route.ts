import { NextResponse, type NextRequest } from "next/server";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { csvCell, fyLabel } from "@/lib/giving";

// Finance exports for one financial year, made by the database functions (which check the finance role and write the access
// log): the 80G statement of donations, the FCRA ledger and the donor summary. Plain CSV; the owner and a CA confirm the column
// order against the department's current format before filing.
const KINDS: Record<string, { fn: string; file: string; cols: [string, string][] }> = {
  statement: { fn: "statement_80g", file: "statement-of-donations", cols: [
    ["receipt_number", "Receipt number"], ["donated_on", "Date"], ["donor_name", "Donor name"], ["donor_pan", "Donor PAN"], ["donor_address", "Donor address"], ["donor_citizenship", "Donor is"],
    ["donation_type", "Type of donation"], ["campaign", "Campaign"], ["mode", "Mode"], ["reference", "Reference"], ["amount", "Amount"], ["donee_name", "Receipt issued by"], ["donee_pan", "Issuer PAN"], ["reg_80g", "80G registration"]] },
  fcra: { fn: "fcra_ledger", file: "fcra-ledger", cols: [
    ["donated_on", "Date"], ["donor_name", "Donor name"], ["donor_citizenship", "Donor is"], ["amount", "Amount"], ["mode", "Mode"], ["reference", "Reference"], ["campaign", "Campaign"], ["status", "Status"], ["entity", "Received by"], ["fcra_number", "FCRA number"]] },
  donors: { fn: "donor_year_summary", file: "donor-summary", cols: [
    ["donor_name", "Donor name"], ["donor_pan", "PAN"], ["donor_email", "Email"], ["gifts", "Gifts"], ["total", "Total"], ["total_80g", "Total with 80G receipts"]] },
};

export async function GET(request: NextRequest) {
  const ctx = await getCtx();
  if (!ctx.isFinance) return new NextResponse("Not allowed", { status: 403 });
  const q = request.nextUrl.searchParams;
  const k = KINDS[q.get("kind") ?? ""];
  const fy = Number(q.get("fy"));
  if (!k || !Number.isInteger(fy) || fy < 2000 || fy > 2100) return new NextResponse("Choose a report and a year", { status: 400 });
  const { data, error } = await loose(ctx.db).rpc(k.fn, { p_org: ctx.org.id, p_fy: fy });
  if (error) return new NextResponse("Could not make the report", { status: 500 });
  const rows = (data ?? []) as Record<string, unknown>[];
  const csv = "﻿" + [k.cols.map(([, h]) => csvCell(h)).join(","), ...rows.map((r) => k.cols.map(([c]) => csvCell(/amount|total/.test(c) && r[c] != null ? Number(r[c]).toFixed(2) : r[c])).join(","))].join("\r\n");
  return new NextResponse(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${k.file}-${fyLabel(fy)}.csv"`, "Cache-Control": "no-store" } });
}
