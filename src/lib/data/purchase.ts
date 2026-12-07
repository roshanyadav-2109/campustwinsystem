// Purchase requests in CampusTwin (0850): a staff member raises a request for their department, follows "my requests" and
// acknowledges what was issued to them. Everything else (approval, quotations, orders, the store) is in Eternity Operations and
// the vendor bills in Eternity Finance. Writes are in src/app/dashboard/purchase/actions.ts (database functions that check who may do what).
import { untyped } from "@/lib/data/schedule";

export type ReqStatus = "draft" | "pending" | "approved" | "rejected" | "cancelled" | "ordered";
export const REQ_STATUS: Record<ReqStatus, string> = { draft: "Draft", pending: "Waiting for approval", approved: "Approved", rejected: "Rejected", cancelled: "Cancelled", ordered: "Ordered" };
export type StepStatus = "pending" | "approved" | "rejected" | "skipped";

export type Step = { id: number; seq: number; level: string; title: string; status: StepStatus; decidedName: string | null; decidedAt: string | null; note: string | null };
export type ReqLine = { id: number; lineNo: number; itemId: number | null; description: string; category: string | null; unit: string; qty: number; estRate: number; estAmount: number };
export type Request = {
  id: number; reqNo: string | null; deptId: number | null; deptName: string; purpose: string; neededBy: string | null; estTotal: number; status: ReqStatus;
  requestedBy: number; submittedAt: string | null; decisionNote: string | null; cancelReason: string | null; createdAt: string; waitingFor: string | null;
};
export type Item = { id: number; name: string; unit: string; category: string | null };
export type Issue = { id: number; issueNo: string; itemName: string; unit: string; qty: number; status: "issued" | "acknowledged" | "returned"; issuedAt: string };

const num = (v: unknown) => (v == null ? 0 : Number(v));
type Row = Record<string, unknown>;

/** The institution's own titles for the approval levels (position titles), and how many requests wait for the person's own decision. */
export async function getLevels(): Promise<{ titles: Record<string, string>; queue: number }> {
  const db = await untyped();
  const [l, q] = await Promise.all([db.rpc("pur_levels"), db.rpc("pur_my_queue")]);
  return { titles: ((l.data as Row | null)?.titles as Record<string, string>) ?? {}, queue: ((q.data ?? []) as unknown[]).length };
}

export async function getIsStaff(): Promise<boolean> {
  const db = await untyped();
  const { data } = await db.rpc("pur_my_access");
  return !!(data as Row | null)?.staff;
}

export async function getDepartments(): Promise<{ id: number; name: string }[]> {
  const db = await untyped();
  const { data } = await db.from("department").select("id, name").order("name").limit(500);
  return ((data ?? []) as { id: number; name: string }[]).map((x) => ({ id: x.id, name: x.name }));
}

export async function getItems(): Promise<Item[]> {
  const db = await untyped();
  const { data } = await db.rpc("pur_item_list");
  return ((data ?? []) as Row[]).map((i) => ({ id: num(i.id), name: String(i.name), unit: String(i.unit), category: (i.category as string) ?? null }));
}

function mapRequest(r: Row, waiting: Map<number, string>): Request {
  return {
    id: num(r.id), reqNo: (r.req_no as string) ?? null, deptId: r.department_id == null ? null : num(r.department_id), deptName: String(r.dept_name), purpose: String(r.purpose),
    neededBy: (r.needed_by as string) ?? null, estTotal: num(r.est_total), status: r.status as ReqStatus, requestedBy: num(r.requested_by), submittedAt: (r.submitted_at as string) ?? null,
    decisionNote: (r.decision_note as string) ?? null, cancelReason: (r.cancel_reason as string) ?? null, createdAt: String(r.created_at), waitingFor: waiting.get(num(r.id)) ?? null,
  };
}

/** The requests the signed-in staff member raised, newest first. */
export async function getMyRequests(staffId: number): Promise<Request[]> {
  const db = await untyped();
  const o = db.schema("ops");
  const rq = await o.from("pur_request").select("*").eq("requested_by", staffId).order("created_at", { ascending: false }).limit(300);
  const rows = (rq.data ?? []) as Row[];
  const pending = rows.filter((r) => r.status === "pending").map((r) => num(r.id));
  const st = pending.length ? await o.from("pur_step").select("request_id, seq, level").in("request_id", pending).eq("status", "pending").order("seq") : { data: [] as Row[] };
  const waiting = new Map<number, string>();
  for (const s of (st.data ?? []) as Row[]) if (!waiting.has(num(s.request_id))) waiting.set(num(s.request_id), String(s.level));
  return rows.map((r) => mapRequest(r, waiting));
}

export type RequestPage = { request: Request; lines: ReqLine[]; steps: Step[]; poNo: string | null };
export async function getRequestPage(id: number, staffId: number): Promise<RequestPage | null> {
  const db = await untyped();
  const o = db.schema("ops");
  const [rq, ln, st, po, lv] = await Promise.all([
    o.from("pur_request").select("*").eq("id", id).eq("requested_by", staffId).maybeSingle(),
    o.from("pur_request_line").select("*").eq("request_id", id).order("line_no"),
    o.from("pur_step").select("*").eq("request_id", id).order("seq"),
    o.from("pur_po").select("po_no, status").eq("request_id", id).neq("status", "cancelled").limit(1),
    getLevels(),
  ]);
  const r = rq.data as Row | null;
  if (!r) return null;
  const steps = ((st.data ?? []) as Row[]).map((s): Step => ({ id: num(s.id), seq: num(s.seq), level: String(s.level), title: lv.titles[String(s.level)] ?? String(s.level), status: s.status as StepStatus, decidedName: (s.decided_name as string) ?? null, decidedAt: (s.decided_at as string) ?? null, note: (s.note as string) ?? null }));
  const cur = steps.find((s) => s.status === "pending");
  const waiting = new Map<number, string>();
  if (cur && r.status === "pending") waiting.set(id, cur.level);
  return {
    request: mapRequest(r, waiting),
    lines: ((ln.data ?? []) as Row[]).map((l): ReqLine => ({ id: num(l.id), lineNo: num(l.line_no), itemId: l.item_id == null ? null : num(l.item_id), description: String(l.description), category: (l.category as string) ?? null, unit: String(l.unit), qty: num(l.qty), estRate: num(l.est_rate), estAmount: num(l.est_amount) })),
    steps, poNo: ((po.data ?? []) as Row[])[0]?.po_no as string | null ?? null,
  };
}

/** What the store issued to the signed-in person (they see only their own). */
export async function getMyIssues(staffId: number): Promise<Issue[]> {
  const db = await untyped();
  const o = db.schema("ops");
  const { data } = await o.from("store_issue").select("id, issue_no, item_id, qty, status, issued_at").eq("to_staff_id", staffId).order("issued_at", { ascending: false }).limit(200);
  const rows = (data ?? []) as Row[];
  const im = rows.length ? await o.from("inventory_item").select("id, name, unit").in("id", [...new Set(rows.map((r) => num(r.item_id)))]) : { data: [] as Row[] };
  const itm = new Map(((im.data ?? []) as Row[]).map((i) => [num(i.id), i]));
  return rows.map((r): Issue => ({ id: num(r.id), issueNo: String(r.issue_no), itemName: String(itm.get(num(r.item_id))?.name ?? ""), unit: String(itm.get(num(r.item_id))?.unit ?? ""), qty: num(r.qty), status: r.status as Issue["status"], issuedAt: String(r.issued_at) }));
}
