import { NextResponse } from "next/server";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";

// CSV downloads of the reports. The database function checks the role (and logs an export); this route only turns its answer into a file.
// Cells that start with = + - @ are prefixed so a spreadsheet never runs them as a formula.
const cell = (v: unknown) => {
  let s = v == null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const csv = (rows: unknown[][]) => rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
const noStore = { "Cache-Control": "private, no-store" };

export async function GET(req: Request) {
  const u = new URL(req.url);
  const kind = u.searchParams.get("kind") ?? "";
  const { db, org, isOffice } = await getCtx();
  if (!isOffice) return new NextResponse("Not allowed", { status: 403, headers: noStore });
  const l = loose(db);
  let name = kind, rows: unknown[][] = [];
  const int = (k: string) => { const n = Number(u.searchParams.get(k)); return Number.isInteger(n) && n > 0 ? n : null; };
  const nowFy = new Date().getFullYear() - (new Date().getMonth() < 3 ? 1 : 0);

  if (kind === "overview") {
    const { data } = await l.rpc("report_overview", { p_org: org.id });
    if (!data) return new NextResponse("Not allowed", { status: 403, headers: noStore });
    rows = [["Batch", "Alumni", "Verified"], ...(data.by_batch as { k: string; n: number; verified: number }[]).map((r) => [r.k, r.n, r.verified])];
  } else if (kind === "employment") {
    const { data } = await l.rpc("report_employment", { p_org: org.id });
    if (!data) return new NextResponse("Not allowed", { status: 403, headers: noStore });
    rows = [["Batch", "Alumni", "Working", "Higher studies", "Not recorded"], ...(data.by_batch as { k: string; n: number; employed: number; higher_studies: number; unknown: number }[]).map((r) => [r.k, r.n, r.employed, r.higher_studies, r.unknown])];
  } else if (kind === "giving") {
    const fy = int("fy") ?? nowFy;
    const { data } = await l.rpc("report_giving", { p_org: org.id, p_fy: fy });
    if (!data) return new NextResponse("Not allowed", { status: 403, headers: noStore });
    rows = [["Campaign", "Gifts", "Amount"], ...(data.by_campaign as { k: string; n: number; amount: number }[]).map((r) => [r.k, r.n, r.amount])]; name = `giving-${fy}`;
  } else if (kind === "naac") {
    const from = int("from") ?? nowFy - 4, to = int("to") ?? nowFy;
    const { data } = await l.rpc("naac_54", { p_org: org.id, p_from_fy: from, p_to_fy: to });
    if (!data) return new NextResponse("Not allowed", { status: 403, headers: noStore });
    const a = data.association ?? {};
    rows = [["Alumni association", a.name ?? "", "Registration number", a.reg_no ?? "", "Year", a.reg_year ?? ""], [],
      ["Financial year", "Donations (INR)", "Other contributions (INR)", "Receipts issued", "Contributions with proof", "Contribution entries", "Association meetings", "Meeting attendance", "Guest lectures"],
      ...(data.years as Record<string, number | string>[]).map((y) => [y.label, y.donations, y.other_contributions, y.donation_receipts, y.contribution_proofs, y.contribution_rows, y.meetings, y.meeting_attendance, y.lectures]),
      [], ["Total (INR)", data.total_inr, "Total (lakh)", data.total_lakhs, "Band", data.band?.label ?? "", "Band confirmed", data.band ? (data.band.verified ? "yes" : "no: unverified") : ""],
      [], ["Supporting data for your submission: confirm wording and bands against the current manual."]]; name = `naac-5-4-${from}-${to}`;
  } else if (kind === "nirf") {
    const from = int("from") ?? nowFy - 9, to = int("to") ?? nowFy;
    const { data } = await l.rpc("nirf_helper", { p_org: org.id, p_from_year: from, p_to_year: to });
    if (!data) return new NextResponse("Not allowed", { status: 403, headers: noStore });
    rows = [["Batch", "Graduated (verified)", "Higher studies", "Employed", "Not recorded"], ...(data as { batch: number; graduated: number; higher_studies: number; employed: number; unknown: number }[]).map((r) => [r.batch, r.graduated, r.higher_studies, r.employed, r.unknown])];
  } else if (kind === "survey") {
    const id = int("id");
    if (!id) return new NextResponse("Not found", { status: 404, headers: noStore });
    const { data, error } = await l.rpc("survey_export", { p_org: org.id, p_id: id });
    if (error || !data) return new NextResponse(error?.message ?? "Not allowed", { status: 403, headers: noStore });
    const qs = data.questions as { id: number; text: string }[];
    rows = [["Name", "Batch", ...qs.map((q) => q.text)], ...(data.rows as { name: string | null; batch: number | null; answers: Record<string, unknown> }[]).map((r) =>
      [r.name ?? "", r.batch ?? "", ...qs.map((q) => { const a = r.answers[String(q.id)]; return Array.isArray(a) ? a.join("; ") : a ?? ""; })])]; name = `survey-${id}`;
  } else return new NextResponse("Not found", { status: 404, headers: noStore });

  if (kind !== "survey") await l.rpc("log_access", { p_org: org.id, p_kind: "export", p_ref: `report:${kind}`, p_label: `Report download: ${name}` });
  return new NextResponse(csv(rows), { headers: { ...noStore, "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}.csv"` } });
}
