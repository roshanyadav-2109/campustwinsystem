/* eslint-disable @typescript-eslint/no-explicit-any */
import "server-only";
import type { Loose } from "@/lib/loose";
import { num } from "@/lib/purchase/data";

// Report rows for the store and purchase reports page and its CSV. Each report is a list of columns and rows.
export type Report = { title: string; cols: string[]; rows: (string | number)[][] };
export const REPORTS: Record<string, string> = {
  dept: "Spend by department", vendor: "Spend by vendor", category: "Spend by category", pending: "Pending approvals", orders: "Open purchase orders",
  unpaid: "Vendor bills unpaid", ledger: "Stock ledger of an item",
};
const LIMIT = 5000;

async function spendLines(ldb: Loose, from: string | null, to: string | null) {
  const o = ldb.schema("ops");
  let q = o.from("pur_po").select("id, po_no, po_date, vendor_id, request_id").in("status", ["issued", "partly_received", "received"]).limit(LIMIT);
  if (from) q = q.gte("po_date", from);
  if (to) q = q.lte("po_date", to);
  const rows = ((await q).data ?? []) as any[];
  if (!rows.length) return [] as { dept: string; vendor: string; category: string; amount: number; tax: number }[];
  const [ln, vn, rq] = await Promise.all([
    o.from("pur_po_line").select("po_id, category, amount, tax").in("po_id", rows.map((p) => num(p.id))).limit(20000),
    o.from("pur_vendor").select("id, name").in("id", [...new Set(rows.map((p) => num(p.vendor_id)))]),
    o.from("pur_request").select("id, dept_name").in("id", [...new Set(rows.map((p) => num(p.request_id)))]),
  ]);
  const pm = new Map(rows.map((p) => [num(p.id), p]));
  const vm = new Map(((vn.data ?? []) as any[]).map((v) => [num(v.id), String(v.name)]));
  const dm = new Map(((rq.data ?? []) as any[]).map((v) => [num(v.id), String(v.dept_name)]));
  return ((ln.data ?? []) as any[]).map((l) => {
    const p = pm.get(num(l.po_id));
    return { dept: dm.get(num(p.request_id)) ?? "", vendor: vm.get(num(p.vendor_id)) ?? "", category: String(l.category ?? "Uncategorised"), amount: num(l.amount), tax: num(l.tax) };
  });
}
const group = (rows: { amount: number; tax: number }[], key: (r: any) => string): (string | number)[][] => {
  const m = new Map<string, { a: number; t: number; n: number }>();
  for (const r of rows) { const k = key(r) || "-"; const x = m.get(k) ?? { a: 0, t: 0, n: 0 }; x.a += r.amount; x.t += r.tax; x.n += 1; m.set(k, x); }
  return [...m.entries()].sort((a, b) => b[1].a + b[1].t - (a[1].a + a[1].t)).map(([k, x]) => [k, Math.round(x.a * 100) / 100, Math.round(x.t * 100) / 100, Math.round((x.a + x.t) * 100) / 100]);
};

export async function buildReport(ldb: Loose, what: string, opt: { from?: string | null; to?: string | null; item?: number | null }): Promise<Report | null> {
  const o = ldb.schema("ops");
  if (what === "dept" || what === "vendor" || what === "category") {
    const l = await spendLines(ldb, opt.from ?? null, opt.to ?? null);
    return { title: REPORTS[what], cols: [what === "dept" ? "Department" : what === "vendor" ? "Vendor" : "Category", "Amount", "GST", "Total"], rows: group(l, (r) => r[what]) };
  }
  if (what === "pending") {
    const { data } = await o.from("pur_request").select("id, req_no, dept_name, purpose, est_total, submitted_at").eq("status", "pending").order("submitted_at").limit(LIMIT);
    const rows = (data ?? []) as any[];
    const st = rows.length ? await o.from("pur_step").select("request_id, seq, level").in("request_id", rows.map((r) => num(r.id))).eq("status", "pending").order("seq") : { data: [] as any[] };
    const at = new Map<number, string>();
    for (const s of (st.data ?? []) as any[]) if (!at.has(num(s.request_id))) at.set(num(s.request_id), s.level);
    return { title: REPORTS.pending, cols: ["Number", "For", "Purpose", "Estimate", "Waiting at", "Sent"], rows: rows.map((r) => [r.req_no ?? "", r.dept_name, r.purpose, num(r.est_total), at.get(num(r.id)) ?? "", String(r.submitted_at ?? "").slice(0, 10)]) };
  }
  if (what === "orders" || what === "unpaid") {
    const { data } = await o.from("pur_po").select("id, po_no, po_date, vendor_id, status, total").in("status", what === "orders" ? ["draft", "issued", "partly_received"] : ["issued", "partly_received", "received"]).order("po_date", { ascending: false }).limit(LIMIT);
    const rows = (data ?? []) as any[];
    const [vn, bs] = await Promise.all([
      rows.length ? o.from("pur_vendor").select("id, name").in("id", [...new Set(rows.map((p) => num(p.vendor_id)))]) : Promise.resolve({ data: [] as any[] }),
      rows.length ? ldb.rpc("pur_bill_status", { p_po_ids: rows.map((p) => num(p.id)) }) : Promise.resolve({ data: [] as any[] }),
    ]);
    const vm = new Map(((vn.data ?? []) as any[]).map((v) => [num(v.id), String(v.name)]));
    const bm = new Map(((bs.data ?? []) as any[]).map((b) => [num(b.po_id), b]));
    if (what === "orders") return { title: REPORTS.orders, cols: ["Order", "Vendor", "Date", "Status", "Total"], rows: rows.map((r) => [r.po_no, vm.get(num(r.vendor_id)) ?? "", r.po_date, r.status, num(r.total)]) };
    return { title: REPORTS.unpaid, cols: ["Order", "Vendor", "Order total", "Billed", "Paid", "Unpaid"],
      rows: rows.filter((r) => { const b = bm.get(num(r.id)); return b && num(b.billed) - num(b.paid) > 0.005; }).map((r) => { const b = bm.get(num(r.id)); return [r.po_no, vm.get(num(r.vendor_id)) ?? "", num(r.total), num(b.billed), num(b.paid), Math.round((num(b.billed) - num(b.paid)) * 100) / 100]; }) };
  }
  if (what === "ledger" && opt.item) {
    const { data } = await o.from("inventory_move").select("kind, qty, person, dept, note, at").eq("item_id", opt.item).order("at", { ascending: true }).limit(LIMIT);
    let bal = 0;
    return { title: REPORTS.ledger, cols: ["Date", "What", "Quantity", "Person", "Department", "Note", "Balance"], rows: ((data ?? []) as any[]).map((m) => {
      const q = num(m.qty);
      bal += m.kind === "issued" ? -Math.abs(q) : m.kind === "adjusted" ? q : Math.abs(q);
      return [String(m.at).slice(0, 10), m.kind, q, m.person ?? "", m.dept ?? "", m.note ?? "", Math.round(bal * 100) / 100];
    }) };
  }
  return null;
}
