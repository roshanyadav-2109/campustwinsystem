import { NextResponse, type NextRequest } from "next/server";
import { scholarCtx, loadDesk } from "@/lib/scholarships";
import { csvLine } from "@/lib/fees";
import { todayIST } from "@/lib/format";

// Scholarship lists as CSV, the same rows as the screens.
export async function GET(req: NextRequest) {
  const ctx = await scholarCtx("all");
  const d = await loadDesk(ctx);
  const kind = req.nextUrl.searchParams.get("kind") ?? "";
  let head: string[], rows: unknown[][];
  if (kind === "schemes") {
    head = ["scheme", "kind", "sponsor", "year", "amount_kind", "amount", "seats", "fund", "opens_on", "closes_on", "status", "applications", "approved", "awarded", "paid"];
    rows = d.schemes.map((s) => [s.name, s.kind, s.sponsorName, s.fy, s.amountKind, s.amount, s.seats, s.fund, s.opensOn, s.closesOn, s.status, s.applicants, s.approved, s.awarded, s.paid]);
  } else if (kind === "applications") {
    head = ["scheme", "student", "admission_no", "class", "applied_on", "status", "awarded", "paid", "reason"];
    rows = d.applications.map((a) => [a.schemeName, a.name, a.admissionNo, a.classKey, a.createdAt.slice(0, 10), a.status, a.awarded, a.paid, a.reason]);
  } else if (kind === "payouts") {
    head = ["date", "scheme", "student", "admission_no", "how", "amount", "reference", "in_books"];
    rows = d.payouts.map((p) => [(p.paidOn ?? p.createdAt).slice(0, 10), p.schemeName, p.applicant, p.admissionNo, p.mode === "fee_credit" ? "fee bill" : "bank", p.amount, p.reference, p.booked ? "yes" : "no"]);
  } else if (kind === "government") {
    head = ["student", "admission_no", "portal", "scheme", "portal_application_id", "year", "status", "sanctioned", "credited_on", "note"];
    rows = d.govt.map((g) => [g.name, g.admissionNo, g.portal, g.schemeName, g.portalAppId, g.fy, g.status, g.sanctioned, g.creditedOn, g.note]);
  } else if (kind === "sponsors") {
    head = ["sponsor", "kind", "contact", "schemes", "pledged", "awarded", "paid"];
    rows = d.sponsors.map((s) => [s.name, s.kind, s.contact, s.schemes, s.pledged, s.awarded, s.paid]);
  } else return new NextResponse("Unknown report.", { status: 400 });
  const body = [csvLine(head), ...rows.map(csvLine)].join("\r\n");
  return new NextResponse("﻿" + body, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="scholarships-${kind}-${todayIST()}.csv"`, "cache-control": "no-store" } });
}
