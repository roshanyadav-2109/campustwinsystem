import { NextResponse } from "next/server";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { csv } from "@/lib/report-export";
import { label, type Group, type NirfRow, type Placement } from "@/lib/reports";

// CSV downloads of the placement reports (package D). The database functions check the role and scope (and naac_52 logs itself);
// this route turns the answer into a file and logs every other download in the access log.
const noStore = { "Cache-Control": "private, no-store" };
const NOTE = ["Supporting data for your own submission: verify against the current NIRF data capture sheet and NAAC manual."];

export async function GET(req: Request) {
  const u = new URL(req.url);
  const kind = u.searchParams.get("kind") ?? "";
  const { db, org, isOffice, role } = await getCtx();
  if (!isOffice) return new NextResponse("Not allowed", { status: 403, headers: noStore });
  const l = loose(db);
  const yr = (k: string) => { const n = Number(u.searchParams.get(k)); return Number.isInteger(n) && n >= 1990 && n <= 2100 ? n : null; };
  const batch = yr("batch");
  const year = yr("year") ?? new Date().getFullYear();
  const { data: cfg } = await l.from("report_config").select("labels").eq("org_id", org.id).maybeSingle();
  const lb = ((cfg as { labels?: Record<string, string> } | null)?.labels) ?? {};
  let rows: unknown[][] = [], name = kind, logged = false;
  const deny = (m?: string) => new NextResponse(m ?? "Not allowed", { status: 403, headers: noStore });

  if (kind === "programme" || kind === "companies") {
    const { data, error } = await l.rpc("report_placement", { p_org: org.id, p_batch: batch });
    if (error || !data) return deny(error?.message);
    const p = data as Placement;
    if (kind === "programme") {
      rows = [["Programme", "Students", "Placed", "Higher studies", "Opted out", "Placement %", "Median CTC (verified)", "Average CTC", "Highest CTC", "Lowest CTC", "Verified offers"],
        ...p.by_programme.map((g: Group) => [g.k, g.n, g.placed, g.higher, g.opted, g.pct ?? "", g.med ?? "", g.mean != null ? Math.round(g.mean) : "", g.mx ?? "", g.mn ?? "", g.salaries])];
    } else {
      rows = [["Company", "Offers", "Hires", "Joined", "Median CTC (verified)"], ...p.companies.map((c) => [c.company, c.offers, c.hires, c.joined, c.median_ctc ?? ""])];
    }
    name = `placement-${kind}-${batch ?? "all"}`;
  } else if (kind === "batches") {
    const to = yr("to") ?? new Date().getFullYear() + 1, from = yr("from") ?? to - 4;
    const { data, error } = await l.rpc("report_batches", { p_org: org.id, p_from: from, p_to: to });
    if (error) return deny(error.message);
    rows = [["Batch", "Students", "Placed", "Higher studies", "Opted out", "Entrepreneurs", "Placement %", "Median CTC (verified)", "Average CTC", "Highest CTC", "Verified offers"],
      ...((data ?? []) as { batch: number; n: number; placed: number; higher: number; opted: number; entre: number; pct: number | null; med: number | null; mean: number | null; mx: number | null; salaries: number }[])
        .map((r) => [r.batch, r.n, r.placed, r.higher, r.opted, r.entre, r.pct ?? "", r.med ?? "", r.mean != null ? Math.round(r.mean) : "", r.mx ?? "", r.salaries])];
    name = `placement-batches-${from}-${to}`;
  } else if (kind === "unplaced" && role === "viewer") {
    // viewers get counts, never names
    const { data, error } = await l.rpc("report_unplaced_counts", { p_org: org.id, p_batch: batch });
    if (error) return deny(error.message);
    rows = [["Programme", "Students not placed"], ...((data ?? []) as { programme: string; unplaced: number }[]).map((r) => [r.programme, r.unplaced])];
    name = `unplaced-counts-${batch ?? "all"}`;
  } else if (kind === "unplaced") {
    const { data, error } = await l.rpc("report_unplaced", { p_org: org.id, p_batch: batch, p_limit: 1000 });
    if (error) return deny(error.message);
    rows = [["Roll number", "Name", "Programme", "Branch", "Status", "Offers received"],
      ...((data ?? []) as { roll_number: string; full_name: string; programme: string | null; branch: string | null; status: string; offers: number }[]).map((r) => [r.roll_number, r.full_name, r.programme ?? "", r.branch ?? "", r.status, r.offers])];
    name = `unplaced-${batch ?? "all"}`;
  } else if (kind === "nirf") {
    const { data, error } = await l.rpc("nirf_outcomes", { p_org: org.id, p_year: year });
    if (error) return deny(error.message);
    rows = [[label(lb, "nirf_title"), `Graduating year ${year}`], [],
      ["Programme", label(lb, "nirf_graduating"), label(lb, "nirf_placed"), label(lb, "nirf_higher"), "Entrepreneurs", label(lb, "nirf_median"), "Verified salaries counted", "Placement %"],
      ...((data ?? []) as NirfRow[]).map((r) => [r.programme, r.graduating, r.placed, r.higher_studies, r.entrepreneurs, r.median_salary ?? "", r.salaries_counted, r.placement_pct ?? ""]), [], NOTE];
    name = `nirf-graduation-outcomes-${year}`;
  } else if (kind.startsWith("naac_") && role === "viewer" && kind !== "naac_summary") {
    return deny("Viewers see counts only.");
  } else if (kind.startsWith("naac_")) {
    const { data, error } = await l.rpc("naac_52", { p_org: org.id, p_year: year });
    if (error || !data) return deny(error?.message);
    logged = true; // naac_52 writes its own access-log line
    type P = { name: string; roll: string; programme: string | null; employer?: string | null; package?: number | null; verified?: boolean; institution?: string | null; programme_admitted?: string | null; exam?: string; reg_number?: string | null };
    if (kind === "naac_521") rows = [[label(lb, "naac_521"), `Year ${year}`], [], ["Name", "Roll number", "Programme", "Employer", "Package (Rs per year)", "Package verified"],
      ...(data.placed as P[]).map((r) => [r.name, r.roll, r.programme ?? "", r.employer ?? "", r.package ?? "", r.verified ? "yes" : "no"]), [], NOTE];
    else if (kind === "naac_522") rows = [[label(lb, "naac_522"), `Year ${year}`], [], ["Name", "Roll number", "Programme graduated from", "Institution joined", "Programme admitted to", "Proof seen"],
      ...(data.higher_studies as P[]).map((r) => [r.name, r.roll, r.programme ?? "", r.institution ?? "", r.programme_admitted ?? "", r.verified ? "yes" : "no"]), [], NOTE];
    else if (kind === "naac_523") rows = [[label(lb, "naac_523"), `Year ${year}`], [], ["Name", "Roll number", "Programme", "Examination", "Registration number", "Proof seen"],
      ...(data.exams as P[]).map((r) => [r.name, r.roll, r.programme ?? "", r.exam ?? "", r.reg_number ?? "", r.verified ? "yes" : "no"]), [], NOTE];
    else if (kind === "naac_summary") rows = [["Programme", "Outgoing students", "Placed", "Higher studies"],
      ...(data.by_programme as { programme: string; outgoing: number; placed: number; higher_studies: number }[]).map((r) => [r.programme, r.outgoing, r.placed, r.higher_studies]), [], NOTE];
    else return new NextResponse("Not found", { status: 404, headers: noStore });
    name = `naac-${kind.slice(5)}-${year}`;
  } else return new NextResponse("Not found", { status: 404, headers: noStore });

  if (!logged) await l.rpc("log_access_app", { p_org: org.id, p_kind: "export", p_ref: `report:${kind}`, p_label: `Report download: ${name}` });
  return new NextResponse(csv(rows), { headers: { ...noStore, "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}.csv"` } });
}
