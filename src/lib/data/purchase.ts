// Store and purchase workflow (0850): reads for the screens. Writes are in src/app/dashboard/purchase/actions.ts (database functions
// that check who may do what). The tables are in the ops schema; names are read separately from public (no cross-schema embed).
import { untyped } from "@/lib/data/schedule";

export type Level = "dept_head" | "registrar" | "finance_head" | "head" | "management";
export const LEVEL: Record<Level, string> = { dept_head: "Head of department", registrar: "Registrar or office", finance_head: "Finance head", head: "Principal", management: "Management" };
export const LEVELS = Object.keys(LEVEL) as Level[];
export type ReqStatus = "draft" | "pending" | "approved" | "rejected" | "cancelled" | "ordered";
export const REQ_STATUS: Record<ReqStatus, string> = { draft: "Draft", pending: "Waiting for approval", approved: "Approved", rejected: "Rejected", cancelled: "Cancelled", ordered: "Ordered" };
export type PoStatus = "draft" | "issued" | "partly_received" | "received" | "cancelled";
export const PO_STATUS: Record<PoStatus, string> = { draft: "Draft", issued: "Issued", partly_received: "Partly received", received: "Received", cancelled: "Cancelled" };

export type Access = { staff: boolean; desk: boolean; reader: boolean; finance: boolean; settings: boolean };
export type Step = { id: number; seq: number; level: Level; status: "pending" | "approved" | "rejected" | "skipped"; decidedName: string | null; decidedAt: string | null; note: string | null };
export type ReqLine = { id: number; lineNo: number; itemId: number | null; description: string; category: string | null; unit: string; qty: number; estRate: number; estAmount: number };
export type Request = {
  id: number; reqNo: string | null; deptId: number | null; deptName: string; purpose: string; neededBy: string | null; estTotal: number; status: ReqStatus; reorder: boolean;
  requestedBy: number; requesterName: string; submittedAt: string | null; decidedAt: string | null; decisionNote: string | null; chosenQuoteId: number | null;
  choiceReason: string | null; cancelReason: string | null; createdAt: string; waitingFor: Level | null;
};
export type Vendor = {
  id: number; name: string; gstin: string | null; pan: string | null; contactName: string | null; phone: string | null; email: string | null; address: string | null;
  categories: string[]; status: "active" | "blacklisted" | "inactive"; statusReason: string | null;
};
export type Quote = {
  id: number; vendorId: number; vendorName: string; vendorStatus: string; amount: number; gstPercent: number; total: number; terms: string | null; deliveryDays: number | null;
  validUntil: string | null; docUrl: string | null; note: string | null; rates: Record<number, number>;
};
export type PoLine = { id: number; lineNo: number; itemId: number | null; description: string; category: string | null; unit: string; qty: number; rate: number; gstPercent: number; amount: number; tax: number; received: number; rejected: number };
export type Po = {
  id: number; poNo: string; requestId: number; reqNo: string | null; deptName: string; vendorId: number; vendorName: string; poDate: string; deliveryDate: string | null;
  deliveryTerms: string | null; paymentTerms: string | null; shipTo: string | null; note: string | null; status: PoStatus; closedShort: boolean;
  subtotal: number; taxTotal: number; total: number; issuedAt: string | null; cancelReason: string | null; createdAt: string; billed: number; paid: number;
};
export type Grn = { id: number; grnNo: string; receivedOn: string; challanNo: string | null; remarks: string | null; receivedBy: string | null; lines: { poLineId: number; description: string; accepted: number; rejected: number; remarks: string | null }[] };
export type Bill = { id: number; poId: number; poNo: string; vendorId: number; vendorName: string; billNo: string; billDate: string; amount: number; status: "unpaid" | "paid"; paidOn: string | null; payRef: string | null; note: string | null };
export type Item = { id: number; name: string; unit: string; category: string | null; stock: number; minStock: number; reorderQty: number };
export type Issue = {
  id: number; issueNo: string; itemId: number; itemName: string; unit: string; qty: number; deptName: string; toStaffId: number | null; toName: string; purpose: string | null;
  status: "issued" | "acknowledged" | "returned"; returned: number; issuedAt: string; issuedByName: string | null; ackAt: string | null; ackNote: string | null;
};
export type Reorder = { itemId: number; name: string; unit: string; category: string | null; stock: number; minStock: number; reorderQty: number; onOrder: number; suggested: number };
export type Slab = { upTo: number | null; chain: Level[] };
export type Rules = { quoteAbove: number; quoteMin: number; overrunPct: number };

const num = (v: unknown) => (v == null ? 0 : Number(v));
type Row = Record<string, unknown>;
const LIMIT = 3000;

async function staffNames(ids: (number | null | undefined)[]) {
  const u = [...new Set(ids.filter((x): x is number => typeof x === "number"))];
  const m = new Map<number, string>();
  if (!u.length) return m;
  const db = await untyped();
  const { data } = await db.from("staff").select("id, full_name").in("id", u);
  for (const s of (data ?? []) as { id: number; full_name: string }[]) m.set(s.id, s.full_name);
  return m;
}

export async function getAccess(): Promise<Access> {
  const db = await untyped();
  const { data } = await db.rpc("pur_my_access");
  const a = (data ?? {}) as Partial<Access>;
  return { staff: !!a.staff, desk: !!a.desk, reader: !!a.reader, finance: !!a.finance, settings: !!a.settings };
}

export async function getLookups(): Promise<{ departments: { id: number; name: string }[]; staff: { id: number; name: string }[] }> {
  const db = await untyped();
  const [d, s] = await Promise.all([
    db.from("department").select("id, name").order("name").limit(500),
    db.from("staff").select("id, full_name").is("left_on", null).order("full_name").limit(2000),
  ]);
  return {
    departments: ((d.data ?? []) as { id: number; name: string }[]).map((x) => ({ id: x.id, name: x.name })),
    staff: ((s.data ?? []) as { id: number; full_name: string }[]).map((x) => ({ id: x.id, name: x.full_name })),
  };
}

export async function getItems(): Promise<Item[]> {
  const db = await untyped();
  const { data } = await db.rpc("pur_item_list");
  return ((data ?? []) as Row[]).map((i) => ({ id: num(i.id), name: String(i.name), unit: String(i.unit), category: (i.category as string) ?? null, stock: num(i.stock), minStock: num(i.min_stock), reorderQty: num(i.reorder_qty) }));
}

function mapRequest(r: Row, names: Map<number, string>, waiting: Map<number, Level>): Request {
  return {
    id: num(r.id), reqNo: (r.req_no as string) ?? null, deptId: r.department_id == null ? null : num(r.department_id), deptName: String(r.dept_name), purpose: String(r.purpose),
    neededBy: (r.needed_by as string) ?? null, estTotal: num(r.est_total), status: r.status as ReqStatus, reorder: !!r.reorder, requestedBy: num(r.requested_by),
    requesterName: names.get(num(r.requested_by)) ?? "", submittedAt: (r.submitted_at as string) ?? null, decidedAt: (r.decided_at as string) ?? null, decisionNote: (r.decision_note as string) ?? null,
    chosenQuoteId: r.chosen_quote_id == null ? null : num(r.chosen_quote_id), choiceReason: (r.choice_reason as string) ?? null, cancelReason: (r.cancel_reason as string) ?? null,
    createdAt: String(r.created_at), waitingFor: waiting.get(num(r.id)) ?? null,
  };
}

/** Requests the signed-in person may see, newest first; and the ids waiting for their own decision. */
export async function getRequests(): Promise<{ requests: Request[]; queue: number[] }> {
  const db = await untyped();
  const o = db.schema("ops");
  const [rq, q] = await Promise.all([o.from("pur_request").select("*").order("created_at", { ascending: false }).limit(LIMIT), db.rpc("pur_my_queue")]);
  const rows = (rq.data ?? []) as Row[];
  const pending = rows.filter((r) => r.status === "pending").map((r) => num(r.id));
  const [names, st] = await Promise.all([
    staffNames(rows.map((r) => num(r.requested_by))),
    pending.length ? o.from("pur_step").select("request_id, seq, level, status").in("request_id", pending).eq("status", "pending").order("seq") : Promise.resolve({ data: [] as Row[] }),
  ]);
  const waiting = new Map<number, Level>();
  for (const s of (st.data ?? []) as Row[]) if (!waiting.has(num(s.request_id))) waiting.set(num(s.request_id), s.level as Level);
  return { requests: rows.map((r) => mapRequest(r, names, waiting)), queue: ((q.data ?? []) as unknown[]).map((x) => Number(x)) };
}

export type RequestPage = { request: Request; lines: ReqLine[]; steps: Step[]; quotes: Quote[]; pos: { id: number; poNo: string; status: PoStatus }[]; myTurn: boolean };
export async function getRequestPage(id: number): Promise<RequestPage | null> {
  const db = await untyped();
  const o = db.schema("ops");
  const [rq, ln, st, qt, po, q] = await Promise.all([
    o.from("pur_request").select("*").eq("id", id).maybeSingle(),
    o.from("pur_request_line").select("*").eq("request_id", id).order("line_no"),
    o.from("pur_step").select("*").eq("request_id", id).order("seq"),
    o.from("pur_quote").select("*").eq("request_id", id).order("created_at"),
    o.from("pur_po").select("id, po_no, status").eq("request_id", id).order("created_at"),
    db.rpc("pur_my_queue"),
  ]);
  const r = rq.data as Row | null;
  if (!r) return null;
  const quotes = (qt.data ?? []) as Row[];
  const [names, ql, vn] = await Promise.all([
    staffNames([num(r.requested_by)]),
    quotes.length ? o.from("pur_quote_line").select("quote_id, request_line_id, rate").in("quote_id", quotes.map((x) => num(x.id))) : Promise.resolve({ data: [] as Row[] }),
    quotes.length ? o.from("pur_vendor").select("id, name, status").in("id", quotes.map((x) => num(x.vendor_id))) : Promise.resolve({ data: [] as Row[] }),
  ]);
  const steps = ((st.data ?? []) as Row[]).map((s): Step => ({ id: num(s.id), seq: num(s.seq), level: s.level as Level, status: s.status as Step["status"], decidedName: (s.decided_name as string) ?? null, decidedAt: (s.decided_at as string) ?? null, note: (s.note as string) ?? null }));
  const waiting = new Map<number, Level>();
  const cur = steps.find((s) => s.status === "pending");
  if (cur && r.status === "pending") waiting.set(id, cur.level);
  const vendors = new Map(((vn.data ?? []) as Row[]).map((v) => [num(v.id), v]));
  const rates = new Map<number, Record<number, number>>();
  for (const l of (ql.data ?? []) as Row[]) { const m = rates.get(num(l.quote_id)) ?? {}; m[num(l.request_line_id)] = num(l.rate); rates.set(num(l.quote_id), m); }
  return {
    request: mapRequest(r, names, waiting),
    lines: ((ln.data ?? []) as Row[]).map((l): ReqLine => ({ id: num(l.id), lineNo: num(l.line_no), itemId: l.item_id == null ? null : num(l.item_id), description: String(l.description), category: (l.category as string) ?? null, unit: String(l.unit), qty: num(l.qty), estRate: num(l.est_rate), estAmount: num(l.est_amount) })),
    steps,
    quotes: quotes.map((x): Quote => {
      const v = vendors.get(num(x.vendor_id));
      return { id: num(x.id), vendorId: num(x.vendor_id), vendorName: String(v?.name ?? ""), vendorStatus: String(v?.status ?? ""), amount: num(x.amount), gstPercent: num(x.gst_percent),
        total: Math.round(num(x.amount) * (1 + num(x.gst_percent) / 100) * 100) / 100, terms: (x.terms as string) ?? null, deliveryDays: x.delivery_days == null ? null : num(x.delivery_days),
        validUntil: (x.valid_until as string) ?? null, docUrl: (x.doc_url as string) ?? null, note: (x.note as string) ?? null, rates: rates.get(num(x.id)) ?? {} };
    }),
    pos: ((po.data ?? []) as Row[]).map((p) => ({ id: num(p.id), poNo: String(p.po_no), status: p.status as PoStatus })),
    myTurn: ((q.data ?? []) as unknown[]).map(Number).includes(id),
  };
}

export async function getVendors(): Promise<Vendor[]> {
  const db = await untyped();
  const { data } = await db.schema("ops").from("pur_vendor").select("*").order("name").limit(2000);
  return ((data ?? []) as Row[]).map((v): Vendor => ({
    id: num(v.id), name: String(v.name), gstin: (v.gstin as string) ?? null, pan: (v.pan as string) ?? null, contactName: (v.contact_name as string) ?? null, phone: (v.phone as string) ?? null,
    email: (v.email as string) ?? null, address: (v.address as string) ?? null, categories: (v.categories as string[]) ?? [], status: v.status as Vendor["status"], statusReason: (v.status_reason as string) ?? null,
  }));
}

export async function getOrders(): Promise<Po[]> {
  const db = await untyped();
  const o = db.schema("ops");
  const [p, b] = await Promise.all([o.from("pur_po").select("*").order("created_at", { ascending: false }).limit(LIMIT), o.from("pur_bill").select("po_id, amount, status").limit(LIMIT)]);
  const rows = (p.data ?? []) as Row[];
  const [vn, rq] = await Promise.all([
    rows.length ? o.from("pur_vendor").select("id, name").in("id", [...new Set(rows.map((x) => num(x.vendor_id)))]) : Promise.resolve({ data: [] as Row[] }),
    rows.length ? o.from("pur_request").select("id, req_no, dept_name").in("id", [...new Set(rows.map((x) => num(x.request_id)))]) : Promise.resolve({ data: [] as Row[] }),
  ]);
  const vm = new Map(((vn.data ?? []) as Row[]).map((v) => [num(v.id), String(v.name)]));
  const rm = new Map(((rq.data ?? []) as Row[]).map((v) => [num(v.id), v]));
  const billed = new Map<number, { billed: number; paid: number }>();
  for (const x of (b.data ?? []) as Row[]) { const m = billed.get(num(x.po_id)) ?? { billed: 0, paid: 0 }; m.billed += num(x.amount); if (x.status === "paid") m.paid += num(x.amount); billed.set(num(x.po_id), m); }
  return rows.map((x): Po => {
    const r = rm.get(num(x.request_id));
    return {
      id: num(x.id), poNo: String(x.po_no), requestId: num(x.request_id), reqNo: (r?.req_no as string) ?? null, deptName: String(r?.dept_name ?? ""), vendorId: num(x.vendor_id), vendorName: vm.get(num(x.vendor_id)) ?? "",
      poDate: String(x.po_date), deliveryDate: (x.delivery_date as string) ?? null, deliveryTerms: (x.delivery_terms as string) ?? null, paymentTerms: (x.payment_terms as string) ?? null, shipTo: (x.ship_to as string) ?? null,
      note: (x.note as string) ?? null, status: x.status as PoStatus, closedShort: !!x.closed_short, subtotal: num(x.subtotal), taxTotal: num(x.tax_total), total: num(x.total), issuedAt: (x.issued_at as string) ?? null,
      cancelReason: (x.cancel_reason as string) ?? null, createdAt: String(x.created_at), billed: billed.get(num(x.id))?.billed ?? 0, paid: billed.get(num(x.id))?.paid ?? 0,
    };
  });
}

export type PoPage = { po: Po; vendor: Vendor | null; lines: PoLine[]; grns: Grn[]; bills: Bill[]; school: string };
export async function getPoPage(id: number): Promise<PoPage | null> {
  const db = await untyped();
  const o = db.schema("ops");
  const { data: p } = await o.from("pur_po").select("*").eq("id", id).maybeSingle();
  if (!p) return null;
  const [ln, gr, bl] = await Promise.all([
    o.from("pur_po_line").select("*").eq("po_id", id).order("line_no"),
    o.from("pur_grn").select("*").eq("po_id", id).order("created_at"),
    o.from("pur_bill").select("*").eq("po_id", id).order("bill_date"),
  ]);
  const lines = ((ln.data ?? []) as Row[]).map((l): PoLine => ({ id: num(l.id), lineNo: num(l.line_no), itemId: l.item_id == null ? null : num(l.item_id), description: String(l.description), category: (l.category as string) ?? null, unit: String(l.unit), qty: num(l.qty), rate: num(l.rate), gstPercent: num(l.gst_percent), amount: num(l.amount), tax: num(l.tax), received: num(l.received_qty), rejected: num(l.rejected_qty) }));
  const grnRows = (gr.data ?? []) as Row[];
  const gl = grnRows.length ? await o.from("pur_grn_line").select("grn_id, po_line_id, accepted_qty, rejected_qty, remarks").in("grn_id", grnRows.map((g) => num(g.id))) : { data: [] as Row[] };
  const names = await staffNames(grnRows.map((g) => (g.received_by == null ? null : num(g.received_by))));
  const desc = new Map(lines.map((l) => [l.id, l.description]));
  const grns = grnRows.map((g): Grn => ({
    id: num(g.id), grnNo: String(g.grn_no), receivedOn: String(g.received_on), challanNo: (g.challan_no as string) ?? null, remarks: (g.remarks as string) ?? null, receivedBy: g.received_by == null ? null : names.get(num(g.received_by)) ?? null,
    lines: ((gl.data ?? []) as Row[]).filter((x) => num(x.grn_id) === num(g.id)).map((x) => ({ poLineId: num(x.po_line_id), description: desc.get(num(x.po_line_id)) ?? "", accepted: num(x.accepted_qty), rejected: num(x.rejected_qty), remarks: (x.remarks as string) ?? null })),
  }));
  const vendors = await getVendorsById([num((p as Row).vendor_id)]);
  const all = await getOrders().then((x) => x.find((y) => y.id === id) ?? null);
  const school = await schoolName();
  if (!all) return null;
  return {
    po: all, vendor: vendors[0] ?? null, lines, grns, school,
    bills: ((bl.data ?? []) as Row[]).map((b): Bill => ({ id: num(b.id), poId: num(b.po_id), poNo: all.poNo, vendorId: num(b.vendor_id), vendorName: all.vendorName, billNo: String(b.bill_no), billDate: String(b.bill_date), amount: num(b.amount), status: b.status as Bill["status"], paidOn: (b.paid_on as string) ?? null, payRef: (b.pay_ref as string) ?? null, note: (b.note as string) ?? null })),
  };
}
async function getVendorsById(ids: number[]): Promise<Vendor[]> { return (await getVendors()).filter((v) => ids.includes(v.id)); }
async function schoolName(): Promise<string> {
  const db = await untyped();
  const { data } = await db.from("school").select("name").limit(1).maybeSingle();
  return String((data as Row | null)?.name ?? "");
}

export async function getBills(): Promise<Bill[]> {
  const db = await untyped();
  const o = db.schema("ops");
  const { data } = await o.from("pur_bill").select("*").order("bill_date", { ascending: false }).limit(LIMIT);
  const rows = (data ?? []) as Row[];
  if (!rows.length) return [];
  const [po, vn] = await Promise.all([
    o.from("pur_po").select("id, po_no").in("id", [...new Set(rows.map((r) => num(r.po_id)))]),
    o.from("pur_vendor").select("id, name").in("id", [...new Set(rows.map((r) => num(r.vendor_id)))]),
  ]);
  const pm = new Map(((po.data ?? []) as Row[]).map((p) => [num(p.id), String(p.po_no)]));
  const vm = new Map(((vn.data ?? []) as Row[]).map((p) => [num(p.id), String(p.name)]));
  return rows.map((b): Bill => ({ id: num(b.id), poId: num(b.po_id), poNo: pm.get(num(b.po_id)) ?? "", vendorId: num(b.vendor_id), vendorName: vm.get(num(b.vendor_id)) ?? "", billNo: String(b.bill_no), billDate: String(b.bill_date), amount: num(b.amount), status: b.status as Bill["status"], paidOn: (b.paid_on as string) ?? null, payRef: (b.pay_ref as string) ?? null, note: (b.note as string) ?? null }));
}

/** The store: stock, issues (the store desk sees all; a person sees what was issued to them) and what to reorder. */
export async function getStore(desk: boolean): Promise<{ items: Item[]; issues: Issue[]; reorder: Reorder[] }> {
  const db = await untyped();
  const o = db.schema("ops");
  const [items, is, ro] = await Promise.all([
    desk ? getItems() : Promise.resolve([] as Item[]),
    o.from("store_issue").select("*").order("issued_at", { ascending: false }).limit(500),
    desk ? db.rpc("pur_reorder_list") : Promise.resolve({ data: [] as Row[] }),
  ]);
  const rows = (is.data ?? []) as Row[];
  const [nm, im] = await Promise.all([
    staffNames(rows.map((r) => (r.issued_by == null ? null : num(r.issued_by)))),
    rows.length ? o.from("inventory_item").select("id, name, unit").in("id", [...new Set(rows.map((r) => num(r.item_id)))]) : Promise.resolve({ data: [] as Row[] }),
  ]);
  const itm = new Map(((im.data ?? []) as Row[]).map((i) => [num(i.id), i]));
  return {
    items,
    issues: rows.map((r): Issue => ({
      id: num(r.id), issueNo: String(r.issue_no), itemId: num(r.item_id), itemName: String(itm.get(num(r.item_id))?.name ?? ""), unit: String(itm.get(num(r.item_id))?.unit ?? ""), qty: num(r.qty),
      deptName: String(r.dept_name), toStaffId: r.to_staff_id == null ? null : num(r.to_staff_id), toName: String(r.to_name), purpose: (r.purpose as string) ?? null, status: r.status as Issue["status"],
      returned: num(r.returned_qty), issuedAt: String(r.issued_at), issuedByName: r.issued_by == null ? null : nm.get(num(r.issued_by)) ?? null, ackAt: (r.ack_at as string) ?? null, ackNote: (r.ack_note as string) ?? null,
    })),
    reorder: ((ro.data ?? []) as Row[]).map((r): Reorder => ({ itemId: num(r.item_id), name: String(r.name), unit: String(r.unit), category: (r.category as string) ?? null, stock: num(r.stock), minStock: num(r.min_stock), reorderQty: num(r.reorder_qty), onOrder: num(r.on_order), suggested: num(r.suggested) })),
  };
}

export async function getRules(): Promise<{ slabs: Slab[]; rules: Rules }> {
  const db = await untyped();
  const o = db.schema("ops");
  const [s, r] = await Promise.all([o.from("pur_slab").select("up_to, chain").order("up_to", { ascending: true, nullsFirst: false }), o.from("pur_setting").select("*").maybeSingle()]);
  const slabs = ((s.data ?? []) as Row[]).map((x): Slab => ({ upTo: x.up_to == null ? null : num(x.up_to), chain: (x.chain as Level[]) ?? [] }));
  slabs.sort((a, b) => (a.upTo ?? Infinity) - (b.upTo ?? Infinity));
  const row = r.data as Row | null;
  return { slabs, rules: { quoteAbove: row ? num(row.quote_above) : 25000, quoteMin: row ? num(row.quote_min) : 3, overrunPct: row ? num(row.overrun_pct) : 10 } };
}

// ------------------------------------------------------------------ reports
export type SpendLine = { poNo: string; poDate: string; vendorName: string; deptName: string; category: string; amount: number; tax: number };
export async function getSpend(): Promise<SpendLine[]> {
  const db = await untyped();
  const o = db.schema("ops");
  const { data: pos } = await o.from("pur_po").select("id, po_no, po_date, vendor_id, request_id").in("status", ["issued", "partly_received", "received"]).limit(LIMIT);
  const rows = (pos ?? []) as Row[];
  if (!rows.length) return [];
  const [ln, vn, rq] = await Promise.all([
    o.from("pur_po_line").select("po_id, category, amount, tax").in("po_id", rows.map((p) => num(p.id))).limit(20000),
    o.from("pur_vendor").select("id, name").in("id", [...new Set(rows.map((p) => num(p.vendor_id)))]),
    o.from("pur_request").select("id, dept_name").in("id", [...new Set(rows.map((p) => num(p.request_id)))]),
  ]);
  const pm = new Map(rows.map((p) => [num(p.id), p]));
  const vm = new Map(((vn.data ?? []) as Row[]).map((v) => [num(v.id), String(v.name)]));
  const dm = new Map(((rq.data ?? []) as Row[]).map((v) => [num(v.id), String(v.dept_name)]));
  return ((ln.data ?? []) as Row[]).map((l): SpendLine => {
    const p = pm.get(num(l.po_id)) as Row;
    return { poNo: String(p.po_no), poDate: String(p.po_date), vendorName: vm.get(num(p.vendor_id)) ?? "", deptName: dm.get(num(p.request_id)) ?? "", category: String(l.category ?? "Uncategorised"), amount: num(l.amount), tax: num(l.tax) };
  });
}

export type LedgerRow = { at: string; kind: string; qty: number; person: string | null; dept: string | null; note: string | null; balance: number };
/** Every movement of one item, oldest first, with the running balance. */
export async function getLedger(itemId: number): Promise<{ item: Item | null; rows: LedgerRow[] }> {
  const db = await untyped();
  const o = db.schema("ops");
  const [it, mv] = await Promise.all([
    o.from("inventory_item").select("id, name, unit, category, stock, min_stock, reorder_qty").eq("id", itemId).maybeSingle(),
    o.from("inventory_move").select("kind, qty, person, dept, note, at").eq("item_id", itemId).order("at", { ascending: true }).limit(5000),
  ]);
  const i = it.data as Row | null;
  let bal = 0;
  const rows = ((mv.data ?? []) as Row[]).map((m): LedgerRow => {
    const q = num(m.qty);
    bal += m.kind === "issued" ? -Math.abs(q) : m.kind === "adjusted" ? q : Math.abs(q);
    return { at: String(m.at), kind: String(m.kind), qty: q, person: (m.person as string) ?? null, dept: (m.dept as string) ?? null, note: (m.note as string) ?? null, balance: Math.round(bal * 100) / 100 };
  });
  return { item: i ? { id: num(i.id), name: String(i.name), unit: String(i.unit), category: (i.category as string) ?? null, stock: num(i.stock), minStock: num(i.min_stock), reorderQty: num(i.reorder_qty) } : null, rows };
}
