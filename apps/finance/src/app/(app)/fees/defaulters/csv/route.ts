import { NextResponse, type NextRequest } from "next/server";
import { feeCtx, csvLine } from "@/lib/fees";
import { loose } from "@/lib/loose";
import { todayIST } from "@/lib/format";

// Defaulter list as CSV for reminders (phone and guardian included). Same rows as the screen, up to 20,000.
export async function GET(req: NextRequest) {
  const { db, org } = await feeCtx("all");
  const sp = req.nextUrl.searchParams;
  const asOf = /^\d{4}-\d{2}-\d{2}$/.test(sp.get("asof") ?? "") ? sp.get("asof")! : todayIST();
  const days = Math.max(0, Number(sp.get("days")) || 1);
  const cls = (sp.get("cls") ?? "").slice(0, 80);
  const { data, error } = await loose(db).rpc("fee_defaulters", { p_org: org.id, p_as_of: asOf, p_min_days: days, p_class: cls || null, p_limit: 20000, p_offset: 0 });
  if (error) return new NextResponse("Could not build the list.", { status: 400 });
  const rows = (data ?? []) as Record<string, unknown>[];
  const head = ["admission_no", "name", "class", "section", "guardian", "phone", "email", "oldest_due", "days_overdue", "overdue", "not_yet_due", "age_0_30", "age_31_60", "age_61_90", "age_over_90"];
  const body = [csvLine(head), ...rows.map((r) => csvLine([r.admission_no, r.name, r.class_key, r.section, r.guardian_name, r.phone, r.email, r.oldest_due, r.days_overdue, r.overdue, r.not_yet_due, r.age_0_30, r.age_31_60, r.age_61_90, r.age_over_90]))].join("\r\n");
  return new NextResponse("﻿" + body, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="defaulters-${asOf}.csv"`, "cache-control": "no-store" } });
}
