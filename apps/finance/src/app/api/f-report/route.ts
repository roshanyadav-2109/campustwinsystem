import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { toCsv } from "@/lib/csv";

// CSV of package F's reports: asset_register, tax_block, budget. Same figures as the screens; each download is logged.
const day = (s: string | null) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null);

export async function GET(req: Request) {
  const { db, org } = await getCtx();
  const sp = new URL(req.url).searchParams;
  const r = sp.get("r");
  const l = loose(db);
  let name = "", head: string[] = [], rows: unknown[][] = [];
  if (r === "asset_register") {
    const from = day(sp.get("from")), to = day(sp.get("to"));
    if (!from || !to) return new Response("Choose the dates.", { status: 400 });
    const { data, error } = await l.rpc("rpt_asset_register", { p_org: org.id, p_from: from, p_to: to });
    if (error) return new Response("Could not run this report.", { status: 400 });
    name = `asset-register-${from}-to-${to}`;
    head = ["Tag", "Name", "Class", "Location", "Serial", "In use from", "Cost", "Depreciation brought forward", "Depreciation for the period", "Accumulated depreciation", "Written-down value", "Status", "Disposed on", "Cost centre", "Fund", "Last verified"];
    rows = (data ?? []).map((x: Record<string, unknown>) => [x.tag, x.name, x.class_name, x.location, x.serial_no, x.in_use_from, x.cost, x.opening_accum, x.dep_period, x.closing_accum, x.wdv, x.status, x.disposed_on, x.cost_centre, x.fund, x.verified_on]);
  } else if (r === "tax_block") {
    const fy = sp.get("fy") ?? "";
    if (!/^\d{4}-\d{2}$/.test(fy)) return new Response("Choose the year.", { status: 400 });
    const { data, error } = await l.rpc("rpt_tax_block", { p_org: org.id, p_fy: fy });
    if (error) return new Response("Could not run this report.", { status: 400 });
    name = `tax-block-${fy}`;
    head = ["Class", "Block", "Rate %", "Opening WDV", "Additions 180 days or more", "Additions under 180 days", "Sales", "Depreciation", "Closing WDV"];
    rows = (data ?? []).map((x: Record<string, unknown>) => [x.class_name, x.tax_block, x.rate, x.opening_wdv, x.additions_full, x.additions_half, x.sales, x.depreciation, x.closing_wdv]);
  } else if (r === "budget") {
    const id = Number(sp.get("id")), from = day(sp.get("from")), to = day(sp.get("to")), dim = sp.get("dim") ?? "account";
    if (!Number.isInteger(id) || !from || !to || !["account", "cost_centre", "fund"].includes(dim)) return new Response("Choose the budget and dates.", { status: 400 });
    const { data, error } = await l.rpc("rpt_budget_vs_actual", { p_org: org.id, p_budget: id, p_from: from, p_to: to, p_dim: dim });
    if (error) return new Response("Could not run this report.", { status: 400 });
    name = `budget-vs-actual-${from}-to-${to}`;
    head = ["Code", "Name", "Type", "Budget", "Actual", "Variance (favourable +)", "Used %"];
    rows = (data ?? []).map((x: Record<string, unknown>) => [x.code, x.name, x.root_type, x.budget, x.actual, x.variance, x.pct]);
  } else return new Response("Unknown report.", { status: 404 });
  await l.rpc("audit_event", { p_org: org.id, p_kind: "export", p_action: "exported", p_entity: "report", p_entity_id: r, p_label: name });
  return new Response(toCsv(head, rows), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}.csv"`, "Cache-Control": "no-store" } });
}
