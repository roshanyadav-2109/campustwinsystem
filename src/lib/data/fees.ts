import { createClient } from "@/lib/supabase/server";
import { untyped, getNames } from "@/lib/data/schedule";
import type { SectionOpt } from "@/lib/data/scope";
import {
  FEE_MODES, fmtMoney, round2, todayIST,
  type ConcessionType, type DueRow, type FeeHead, type FeeLetterContent, type FeeLetterPurpose, type FeeLetterRequest, type Instalment, type LateRule, type StudentConcession, type FeeLine, type FeeMode, type FeeOverview, type InvoiceStatus,
  type InvoiceView, type PaymentView, type StructureRow, type StudentBrief, type FeeApproval,
} from "@/components/fees/shared";

// Fees data (migration 0041). The generated database types do not know these
// tables yet, so queries go through the untyped client and every result is
// cast to the row types below. Row rules decide what each caller gets back:
// the office and principal see everything, a student or guardian only their own.

type PgError = { code?: string; message?: string } | null;

// Thrown when migration 0041 has not been applied yet, so the page can say so.
export class FeesNotReady extends Error {
  constructor() { super("Fees tables are not set up yet"); }
}

function check(error: PgError) {
  if (!error) return;
  const m = (error.message ?? "").toLowerCase();
  if (error.code === "PGRST205" || error.code === "42P01" || (m.includes("fee_") && (m.includes("does not exist") || m.includes("schema cache")))) {
    throw new FeesNotReady();
  }
  throw new Error(error.message ?? "Fees query failed");
}

// The API returns at most 1000 rows per request. `build` makes the query (with
// a stable order); the first page also asks for the total, and any further
// pages are then fetched together.
const PAGE = 1000;
type PageResult = { data: unknown[] | null; error: PgError; count?: number | null };
type Ranged = { range(from: number, to: number): PromiseLike<PageResult> };

export async function fetchAll<T>(build: (withCount: boolean) => Ranged): Promise<T[]> {
  const first = await build(true).range(0, PAGE - 1);
  check(first.error);
  const rows = (first.data ?? []) as T[];
  const total = first.count ?? rows.length;
  if (total <= PAGE) return rows;
  const starts: number[] = [];
  for (let from = PAGE; from < total; from += PAGE) starts.push(from);
  const rest = await Promise.all(starts.map((from) => build(false).range(from, from + PAGE - 1)));
  for (const r of rest) { check(r.error); rows.push(...((r.data ?? []) as T[])); }
  return rows;
}

const countOpt = (withCount: boolean) => (withCount ? { count: "exact" as const } : undefined);

// Run an `in (...)` look-up in chunks so a long id list never overflows the URL.
export async function inChunks<T>(ids: number[], run: (chunk: number[]) => PromiseLike<{ data: unknown[] | null; error: PgError }>, size = 200): Promise<T[]> {
  const uniq = [...new Set(ids)];
  if (!uniq.length) return [];
  const chunks: number[][] = [];
  for (let i = 0; i < uniq.length; i += size) chunks.push(uniq.slice(i, i + size));
  const res = await Promise.all(chunks.map(run));
  const out: T[] = [];
  for (const r of res) { check(r.error); out.push(...((r.data ?? []) as T[])); }
  return out;
}

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------
export async function getFeeHeads(): Promise<FeeHead[]> {
  const db = await untyped();
  const { data, error } = await db.schema("fees").from("fee_head").select("id, name, is_active, charge, is_tuition").order("name");
  check(error);
  return (data ?? []) as FeeHead[];
}

// The year's instalments, with how many invoices each has raised so far.
export async function getInstalments(yearId: number): Promise<Instalment[]> {
  const db = await untyped();
  const { data, error } = await db.schema("fees").from("fee_instalment").select("id, seq, name, due_date, share_pct").eq("academic_year_id", yearId).order("seq");
  check(error);
  const rows = (data ?? []) as { id: number; seq: number; name: string; due_date: string; share_pct: number | string }[];
  const counts = await Promise.all(rows.map((r) =>
    db.schema("fees").from("fee_invoice").select("id", { count: "exact", head: true }).eq("instalment_id", r.id).neq("status", "cancelled")));
  return rows.map((r, i) => ({ ...r, share_pct: Number(r.share_pct), raised: counts[i].count ?? 0 }));
}

export async function getConcessionTypes(): Promise<ConcessionType[]> {
  const db = await untyped();
  const { data, error } = await db.schema("fees").from("fee_concession_type").select("id, name, kind, value, head_ids, auto_rule, active").order("name");
  check(error);
  return ((data ?? []) as (ConcessionType & { value: number | string })[]).map((t) => ({ ...t, value: Number(t.value) }));
}

export async function getLateRule(): Promise<LateRule | null> {
  const db = await untyped();
  const { data, error } = await db.schema("fees").from("fee_late_rule").select("enabled, grace_days, kind, amount, max_amount, applies_from").maybeSingle();
  check(error);
  const r = data as (Omit<LateRule, "amount" | "max_amount"> & { amount: number | string; max_amount: number | string | null }) | null;
  return r ? { ...r, amount: Number(r.amount), max_amount: r.max_amount == null ? null : Number(r.max_amount) } : null;
}

export const concessionDetail = (t: Pick<ConcessionType, "kind" | "value">) =>
  t.kind === "percent" ? `${t.value}% off` : `${fmtMoney(t.value)} off a year`;

export async function getStudentConcessions(studentId: number, yearId: number): Promise<StudentConcession[]> {
  const db = await untyped();
  const { data, error } = await db.schema("fees").from("student_concession")
    .select("id, concession_type_id, is_auto, note, status, fee_concession_type(name, kind, value)")
    .eq("student_id", studentId).eq("academic_year_id", yearId).in("status", ["active", "pending"]).order("id");
  check(error);
  return ((data ?? []) as unknown as { id: number; concession_type_id: number; is_auto: boolean; note: string | null; status: string; fee_concession_type: { name: string; kind: "percent" | "amount"; value: number | string } | null }[])
    .map((r) => ({
      id: r.id, typeId: r.concession_type_id, isAuto: r.is_auto, note: r.note, pending: r.status === "pending",
      name: r.fee_concession_type?.name ?? "Concession",
      detail: r.fee_concession_type ? concessionDetail({ kind: r.fee_concession_type.kind, value: Number(r.fee_concession_type.value) }) : "",
    }));
}

export async function getFeeStructure(yearId: number): Promise<StructureRow[]> {
  const db = await untyped();
  const rows = await fetchAll<{ class_id: number; fee_head_id: number; amount: number | string }>((c) =>
    db.schema("fees").from("fee_structure").select("class_id, fee_head_id, amount", countOpt(c)).eq("academic_year_id", yearId).order("id"));
  return rows.map((r) => ({ class_id: r.class_id, fee_head_id: r.fee_head_id, amount: Number(r.amount) }));
}

// ---------------------------------------------------------------------------
// Invoices
// ---------------------------------------------------------------------------
type InvoiceRow = {
  id: number; student_id: number; section_id: number | null; academic_year_id: number; title: string;
  amount: number | string; paid_amount: number | string; due_date: string; status: InvoiceStatus;
};
const INVOICE_COLS = "id, student_id, section_id, academic_year_id, title, amount, paid_amount, due_date, status";

const isOpen = (s: InvoiceStatus) => s === "due" || s === "part";

function toInvoiceView(r: InvoiceRow, lines: FeeLine[], today: string): InvoiceView {
  const amount = Number(r.amount), paid = Number(r.paid_amount);
  return {
    id: r.id, studentId: r.student_id, title: r.title, amount, paid,
    balance: r.status === "cancelled" ? 0 : round2(Math.max(0, amount - paid)),
    dueDate: r.due_date, status: r.status,
    overdue: isOpen(r.status) && r.due_date < today,
    lines,
  };
}

async function getLines(invoiceIds: number[]): Promise<Map<number, FeeLine[]>> {
  const db = await untyped();
  const rows = await inChunks<{ invoice_id: number; amount: number | string; kind: string; label: string | null; waived: boolean; fee_head: { name: string } | null }>(invoiceIds, (chunk) =>
    db.schema("fees").from("fee_invoice_line").select("invoice_id, amount, kind, label, waived, fee_head(name)").in("invoice_id", chunk).order("id").limit(5000));
  const map = new Map<number, FeeLine[]>();
  for (const r of rows) {
    const list = map.get(r.invoice_id) ?? [];
    const base = r.fee_head?.name ?? r.label ?? (r.kind === "late_fee" ? "Late fee" : r.kind === "transport" ? "Transport" : "Fee");
    if (r.kind === "concession") list.push({ name: `Concession: ${r.label ?? "concession"}`, amount: -Number(r.amount) });
    else if (r.waived) list.push({ name: `${base} (waived)`, amount: 0 });
    else list.push({ name: base, amount: Number(r.amount) });
    map.set(r.invoice_id, list);
  }
  return map;
}

// ---------------------------------------------------------------------------
// Payments
// ---------------------------------------------------------------------------
type PaymentRow = {
  id: number; invoice_id: number; student_id: number; amount: number | string; paid_on: string; mode: FeeMode;
  reference: string | null; receipt_no: string; is_refund: boolean; note: string | null;
  kind: PaymentView["kind"]; status: PaymentView["status"]; cheque_status: PaymentView["chequeStatus"];
  fee_invoice: { title: string; amount: number | string; section_id: number | null } | null;
  group_id: number | null; receipt_group: { receipt_no: string } | null;
};
const PAYMENT_COLS = "id, invoice_id, student_id, amount, paid_on, mode, reference, receipt_no, is_refund, note, kind, status, cheque_status, fee_invoice(title, amount, section_id), group_id, receipt_group(receipt_no)";

// Fill in the names a receipt shows: student, class and the invoice's fee heads.
async function toPaymentViews(rows: PaymentRow[], known?: StudentBrief): Promise<PaymentView[]> {
  if (!rows.length) return [];
  const supabase = await createClient();
  const studentIds = known ? [] : rows.map((r) => r.student_id);
  const [lines, students, names] = await Promise.all([
    getLines(rows.map((r) => r.invoice_id)),
    inChunks<{ id: number; full_name: string; admission_no: string }>(studentIds, (chunk) =>
      supabase.from("student").select("id, full_name, admission_no").in("id", chunk)),
    getNames({ sectionIds: rows.map((r) => r.fee_invoice?.section_id ?? null) }),
  ]);
  const byStudent = new Map(students.map((s) => [s.id, s]));
  return rows.map((r) => {
    const s = byStudent.get(r.student_id);
    const secId = r.fee_invoice?.section_id ?? null;
    return {
      id: r.id, invoiceId: r.invoice_id, studentId: r.student_id,
      receiptNo: r.receipt_no, paidOn: r.paid_on,
      studentName: known?.name ?? s?.full_name ?? "Student",
      admissionNo: known?.admissionNo ?? s?.admission_no ?? "",
      classLabel: (secId ? names.section.get(secId) : undefined) ?? known?.classLabel ?? "",
      invoiceTitle: r.fee_invoice?.title ?? "Fees",
      invoiceAmount: Number(r.fee_invoice?.amount ?? 0),
      lines: lines.get(r.invoice_id) ?? [],
      amount: Number(r.amount), mode: r.mode, reference: r.reference, note: r.note, isRefund: r.is_refund,
      kind: r.kind ?? (r.is_refund ? "refund" : "payment"), status: r.status ?? "valid", chequeStatus: r.cheque_status ?? null,
      groupId: r.group_id ?? null, groupNo: r.receipt_group?.receipt_no ?? null,
    };
  });
}

// The latest payments across the school (office / principal).
export async function getRecentPayments(limit = 200): Promise<PaymentView[]> {
  const db = await untyped();
  const { data, error } = await db.schema("fees").from("fee_payment").select(PAYMENT_COLS)
    .order("paid_on", { ascending: false }).order("id", { ascending: false }).limit(Math.min(limit, PAGE));
  check(error);
  return toPaymentViews((data ?? []) as unknown as PaymentRow[]);
}

/** Each child's latest fee receipt (not refunds), for the parent's home. Row rules return only their own children. */
export async function getLatestReceipts(studentIds: number[]): Promise<Record<number, PaymentView>> {
  if (!studentIds.length) return {};
  const db = await untyped();
  const { data, error } = await db.schema("fees").from("fee_payment").select(PAYMENT_COLS).in("student_id", studentIds).eq("is_refund", false)
    .order("paid_on", { ascending: false }).order("id", { ascending: false }).limit(20);
  check(error);
  const seen = new Set<number>();
  const firsts = ((data ?? []) as unknown as PaymentRow[]).filter((r) => (seen.has(r.student_id) ? false : (seen.add(r.student_id), true)));
  const views = await toPaymentViews(firsts);
  return Object.fromEntries(views.map((v) => [v.studentId, v]));
}

/** Every payment and refund recorded on one day (the office's day-end count). */
export async function getPaymentsOn(day: string): Promise<PaymentView[]> {
  const db = await untyped();
  const { data, error } = await db.schema("fees").from("fee_payment").select(PAYMENT_COLS).eq("paid_on", day).order("id", { ascending: true }).limit(PAGE);
  check(error);
  return toPaymentViews((data ?? []) as unknown as PaymentRow[]);
}

// ---------------------------------------------------------------------------
// One student: invoices and payment history
// ---------------------------------------------------------------------------
export async function getStudentBrief(studentId: number, yearId: number): Promise<StudentBrief | null> {
  const supabase = await createClient();
  const [{ data: s }, { data: enr }] = await Promise.all([
    supabase.from("student").select("id, full_name, admission_no").eq("id", studentId).maybeSingle(),
    supabase.from("student_enrollment").select("section:section_id(name, class:class_id(name))")
      .eq("student_id", studentId).eq("academic_year_id", yearId).maybeSingle(),
  ]);
  if (!s) return null;
  const sec = enr?.section as unknown as { name: string; class: { name: string } | null } | null;
  return { id: s.id, name: s.full_name, admissionNo: s.admission_no, classLabel: sec ? (sec.class ? `${sec.class.name}-${sec.name}` : sec.name) : "" };
}

export async function getStudentLedger(student: StudentBrief, opts: { includeCancelled: boolean }): Promise<{ invoices: InvoiceView[]; payments: PaymentView[] }> {
  const db = await untyped();
  const [inv, pay] = await Promise.all([
    db.schema("fees").from("fee_invoice").select(INVOICE_COLS).eq("student_id", student.id)
      .order("due_date", { ascending: false }).order("id", { ascending: false }).limit(500),
    db.schema("fees").from("fee_payment").select(PAYMENT_COLS).eq("student_id", student.id)
      .order("paid_on", { ascending: false }).order("id", { ascending: false }).limit(500),
  ]);
  check(inv.error); check(pay.error);
  const invRows = ((inv.data ?? []) as InvoiceRow[]).filter((r) => opts.includeCancelled || r.status !== "cancelled");
  const [lines, payments] = await Promise.all([
    getLines(invRows.map((r) => r.id)),
    toPaymentViews((pay.data ?? []) as unknown as PaymentRow[], student),
  ]);
  const today = todayIST();
  return { invoices: invRows.map((r) => toInvoiceView(r, lines.get(r.id) ?? [], today)), payments };
}

// Find students by name or admission number (office). RLS-scoped.
export async function searchStudents(query: string, yearId: number): Promise<StudentBrief[]> {
  // Keep only what a name or admission number can hold; the rest could break the filter.
  const q = query.replace(/[^\p{L}\p{N} .'/-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 60);
  if (q.length < 2) return [];
  const supabase = await createClient();
  const { data } = await supabase.from("student").select("id, full_name, admission_no")
    .or(`full_name.ilike.%${q}%,admission_no.ilike.%${q}%`).order("full_name").limit(25);
  const students = data ?? [];
  if (!students.length) return [];
  const { data: enr } = await supabase.from("student_enrollment")
    .select("student_id, section:section_id(name, class:class_id(name))")
    .eq("academic_year_id", yearId).in("student_id", students.map((s) => s.id));
  const label = new Map<number, string>();
  for (const e of enr ?? []) {
    const sec = e.section as unknown as { name: string; class: { name: string } | null } | null;
    if (sec) label.set(e.student_id, sec.class ? `${sec.class.name}-${sec.name}` : sec.name);
  }
  return students.map((s) => ({ id: s.id, name: s.full_name, admissionNo: s.admission_no, classLabel: label.get(s.id) ?? "" }));
}

// ---------------------------------------------------------------------------
// Whole-school figures for a year (office / principal)
// ---------------------------------------------------------------------------
type SlimInvoice = { id: number; student_id: number; section_id: number | null; title: string; amount: number | string; paid_amount: number | string; due_date: string; status: InvoiceStatus };
const SLIM_COLS = "id, student_id, section_id, title, amount, paid_amount, due_date, status";

export async function getFeeOverview(yearId: number, sections: SectionOpt[]): Promise<FeeOverview> {
  const db = await untyped();
  const [invoices, payments] = await Promise.all([
    fetchAll<SlimInvoice>((c) =>
      db.schema("fees").from("fee_invoice").select(SLIM_COLS, countOpt(c)).eq("academic_year_id", yearId).neq("status", "cancelled").order("id")),
    fetchAll<{ amount: number | string; mode: FeeMode; is_refund: boolean }>((c) =>
      db.schema("fees").from("fee_payment").select("amount, mode, is_refund, fee_invoice!inner(academic_year_id)", countOpt(c))
        .eq("fee_invoice.academic_year_id", yearId).order("id")),
  ]);

  const today = todayIST();
  const secClass = new Map(sections.map((s) => [s.id, s]));
  const classes = new Map<number | null, { classId: number | null; name: string; level: number; billed: number; collected: number; pending: number }>();
  let billed = 0, pending = 0, overdueCount = 0, overdueAmount = 0;

  for (const r of invoices) {
    const amount = Number(r.amount), paid = Number(r.paid_amount);
    const bal = isOpen(r.status) ? Math.max(0, amount - paid) : 0;
    billed += amount; pending += bal;
    if (bal > 0 && r.due_date < today) { overdueCount++; overdueAmount += bal; }
    const sec = r.section_id ? secClass.get(r.section_id) : undefined;
    const key = sec?.class_id ?? null;
    const row = classes.get(key) ?? { classId: key, name: sec?.class_name ?? "Other", level: sec?.class_level ?? 999, billed: 0, collected: 0, pending: 0 };
    row.billed += amount; row.collected += paid; row.pending += bal;
    classes.set(key, row);
  }

  const modes = new Map<FeeMode, { amount: number; count: number }>();
  let collected = 0;
  for (const p of payments) {
    const signed = p.is_refund ? -Number(p.amount) : Number(p.amount);
    collected += signed;
    const m = modes.get(p.mode) ?? { amount: 0, count: 0 };
    m.amount += signed; m.count += 1;
    modes.set(p.mode, m);
  }

  return {
    collected: round2(collected), pending: round2(pending), billed: round2(billed),
    overdueCount, overdueAmount: round2(overdueAmount),
    byMode: FEE_MODES.filter((m) => modes.has(m)).map((m) => ({ mode: m, amount: round2(modes.get(m)!.amount), count: modes.get(m)!.count })),
    byClass: [...classes.values()].sort((a, b) => a.level - b.level)
      .map((c) => ({ classId: c.classId, name: c.name, billed: round2(c.billed), collected: round2(c.collected), pending: round2(c.pending) })),
  };
}

// Students with money outstanding this year. `sectionIds` narrows the list to
// a class or one section (the section the invoice was raised in).
export async function getDues(yearId: number, sectionIds: number[] | null): Promise<DueRow[]> {
  if (sectionIds && !sectionIds.length) return [];
  const db = await untyped();
  const supabase = await createClient();
  // this year's bills and any still open from earlier years (arrears stay on the list after the new year starts)
  const { data: yrs } = await supabase.from("academic_year").select("id, start_date").order("start_date");
  const all = (yrs ?? []) as { id: number; start_date: string }[];
  const cur = all.find((y) => y.id === yearId);
  const yearIds = cur ? all.filter((y) => y.start_date <= cur.start_date).map((y) => y.id) : [yearId];
  const invoices = await fetchAll<SlimInvoice>((c) => {
    let q = db.schema("fees").from("fee_invoice").select(SLIM_COLS, countOpt(c)).in("academic_year_id", yearIds).in("status", ["due", "part"]);
    if (sectionIds) q = q.in("section_id", sectionIds);
    return q.order("id");
  });
  if (!invoices.length) return [];

  const today = todayIST();
  const agg = new Map<number, { pending: number; oldest: string; invoices: number; sectionId: number | null; items: DueRow["items"] }>();
  for (const r of invoices) {
    const bal = Math.max(0, Number(r.amount) - Number(r.paid_amount));
    if (bal <= 0) continue;
    const a = agg.get(r.student_id) ?? { pending: 0, oldest: r.due_date, invoices: 0, sectionId: r.section_id, items: [] };
    a.pending += bal; a.invoices += 1;
    a.items.push({ title: r.title, dueDate: r.due_date, balance: round2(bal) });
    if (r.due_date < a.oldest) a.oldest = r.due_date;
    agg.set(r.student_id, a);
  }

  const ids = [...agg.keys()];
  const [students, names, parents] = await Promise.all([
    inChunks<{ id: number; full_name: string; admission_no: string }>(ids, (chunk) =>
      supabase.from("student").select("id, full_name, admission_no").in("id", chunk)),
    getNames({ sectionIds: [...agg.values()].map((a) => a.sectionId) }),
    // the primary parent's phone, read with the viewer's own row rules: a role that can't see parent contacts gets none
    inChunks<{ student_id: number; guardian: { phone: string | null } | null }>(ids, (chunk) =>
      supabase.from("guardian_student").select("student_id, guardian:guardian_id(phone)").eq("is_primary", true).in("student_id", chunk)).catch(() => []),
  ]);
  const byId = new Map(students.map((s) => [s.id, s]));
  const phoneOf = new Map<number, string>();
  for (const p of parents) { const ph = p.guardian?.phone?.trim(); if (ph && !phoneOf.has(p.student_id)) phoneOf.set(p.student_id, ph); }

  return ids.map((id) => {
    const a = agg.get(id)!;
    const s = byId.get(id);
    return {
      studentId: id, name: s?.full_name ?? "Student", admissionNo: s?.admission_no ?? "",
      classLabel: (a.sectionId ? names.section.get(a.sectionId) : undefined) ?? "",
      invoices: a.invoices, pending: round2(a.pending), oldestDue: a.oldest, overdue: a.oldest < today,
      daysOverdue: a.oldest < today ? Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${a.oldest}T00:00:00Z`)) / 86_400_000) : 0,
      items: a.items.sort((x, y) => x.dueDate.localeCompare(y.dueDate)),
      parentPhone: phoneOf.get(id) ?? null,
    };
  }).sort((x, y) => x.classLabel.localeCompare(y.classLabel, undefined, { numeric: true }) || x.name.localeCompare(y.name));
}

type LetterRow = {
  id: number; student_id: number; purpose: FeeLetterPurpose; addressed_to: string | null; note: string | null; requested_name: string | null;
  status: FeeLetterRequest["status"]; office_note: string | null; letter_no: string | null; content: FeeLetterContent | null; created_at: string; decided_at: string | null;
  student: { full_name: string } | null;
};
// Fee letter requests: the office sees the school's; a family sees its own (row rules).
export async function getFeeLetters(opts: { studentId?: number; limit?: number } = {}): Promise<FeeLetterRequest[]> {
  const db = await untyped();
  let q = db.schema("fees").from("fee_letter_request").select("id, student_id, purpose, addressed_to, note, requested_name, status, office_note, letter_no, content, created_at, decided_at")
    .order("created_at", { ascending: false }).limit(opts.limit ?? 200);
  if (opts.studentId) q = q.eq("student_id", opts.studentId);
  const { data, error } = await q;
  check(error);
  const rows = (data ?? []) as unknown as LetterRow[];
  const sids = [...new Set(rows.map((r) => r.student_id))];
  // Letters live in the fees schema and students in public: names are read separately (no cross-schema embed).
  const [{ data: en }, { data: st }] = rows.length
    ? await Promise.all([
      db.from("student_enrollment").select("student_id, section(name, class(name))").in("student_id", sids).neq("status", "transferred"),
      db.from("student").select("id, full_name").in("id", sids),
    ])
    : [{ data: [] }, { data: [] }];
  const nameOf = new Map(((st ?? []) as { id: number; full_name: string }[]).map((x) => [x.id, x.full_name]));
  for (const r of rows) r.student = nameOf.has(r.student_id) ? { full_name: nameOf.get(r.student_id)! } : null;
  const cls = new Map(((en ?? []) as unknown as { student_id: number; section: { name: string; class: { name: string } | null } | null }[])
    .map((e) => [e.student_id, e.section ? `${e.section.class?.name ?? ""}-${e.section.name}` : ""]));
  return rows.map((r) => ({
    id: r.id, studentId: r.student_id, studentName: r.student?.full_name ?? "Student", classLabel: cls.get(r.student_id) ?? "",
    purpose: r.purpose, addressedTo: r.addressed_to, note: r.note, requestedName: r.requested_name, status: r.status,
    officeNote: r.office_note, letterNo: r.letter_no, content: r.content, createdAt: r.created_at, decidedAt: r.decided_at,
  }));
}

/** Requests waiting for the principal or finance head (refunds, receipt cancellations, waivers, concessions). */
export async function getFeeApprovals(limit = 50): Promise<FeeApproval[]> {
  const db = await untyped();
  const { data, error } = await db.schema("fees").from("fee_approval")
    .select("id, kind, summary, reason, amount, status, maker_uid, created_at, checker_note")
    .eq("status", "pending").order("created_at", { ascending: true }).limit(limit);
  if (error) return [];
  return ((data ?? []) as { id: number; kind: string; summary: string; reason: string; amount: number | string | null; status: string; maker_uid: string | null; created_at: string; checker_note: string | null }[])
    .map((r) => ({ id: r.id, kind: r.kind, summary: r.summary, reason: r.reason, amount: r.amount === null ? null : Number(r.amount), status: r.status,
      makerUid: r.maker_uid, createdAt: r.created_at, checkerNote: r.checker_note }));
}

/** Money paid on a student's bills beyond what they now ask (a later concession or waiver). */
export async function getStudentCredit(studentId: number): Promise<number> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("fee_student_credit" as never, { p_student: studentId } as never);
  if (error) return 0;
  return Number(data ?? 0);
}

export type SponsorShare = { id: number; invoiceId: number; sponsor: string; scheme: string | null; amount: number; claimRef: string | null; status: string; note: string | null };
/** Sponsor and scholarship shares on a student's bills (0647). */
export async function getSponsorShares(studentId: number): Promise<SponsorShare[]> {
  const db = await untyped();
  const { data, error } = await db.schema("fees").from("invoice_sponsor").select("id, invoice_id, sponsor, scheme, amount, claim_ref, status, note")
    .eq("student_id", studentId).order("id", { ascending: false }).limit(50);
  if (error) return [];
  return ((data ?? []) as { id: number; invoice_id: number; sponsor: string; scheme: string | null; amount: number | string; claim_ref: string | null; status: string; note: string | null }[])
    .map((r) => ({ id: r.id, invoiceId: r.invoice_id, sponsor: r.sponsor, scheme: r.scheme, amount: Number(r.amount), claimRef: r.claim_ref, status: r.status, note: r.note }));
}

export type MyDay = { day: string; cash: number; other: number; receipts: number; closed: boolean; counted: number | null; difference: number | null; closeId: number | null };
/** What the signed-in cashier entered on a day, and whether they closed it (0648). */
export async function getMyDay(day: string): Promise<MyDay | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("fee_my_day" as never, { p_day: day } as never);
  if (error || !data) return null;
  const j = data as unknown as { day: string; cash: number; other: number; receipts: number; closed: boolean | null; counted: number | null; difference: number | null; close_id: number | null };
  return { day: j.day, cash: Number(j.cash), other: Number(j.other), receipts: j.receipts, closed: !!j.closed, counted: j.counted === null ? null : Number(j.counted), difference: j.difference === null ? null : Number(j.difference), closeId: j.close_id };
}

export type DayClose = { id: number; staffName: string; systemCash: number; counted: number; difference: number; status: string; note: string | null };
/** Every cashier's close for a day (office, principal, finance head). */
export async function getDayCloses(day: string): Promise<DayClose[]> {
  const db = await untyped();
  const { data, error } = await db.schema("fees").from("cash_day").select("id, staff_id, system_cash, counted_cash, difference, status, note").eq("day", day);
  if (error || !data?.length) return [];
  const rows = data as { id: number; staff_id: number; system_cash: number | string; counted_cash: number | string; difference: number | string; status: string; note: string | null }[];
  const supabase = await createClient();
  const { data: st } = await supabase.from("staff").select("id, full_name").in("id", rows.map((r) => r.staff_id));
  const names = new Map(((st ?? []) as { id: number; full_name: string }[]).map((s) => [s.id, s.full_name]));
  return rows.map((r) => ({ id: r.id, staffName: names.get(r.staff_id) ?? "Staff", systemCash: Number(r.system_cash), counted: Number(r.counted_cash), difference: Number(r.difference), status: r.status, note: r.note }));
}

export type FeeControls = {
  lastAdmissionDate: string | null; office: { id: number; name: string; cashierOnly: boolean }[];
  hostels: { id: number; name: string }[]; rents: { hostelId: number | null; monthly: number }[];
};
/** Refund policy, "collects only" staff and hostel rent rates for this year. */
export async function getFeeControls(yearId: number): Promise<FeeControls> {
  const db = await untyped();
  const supabase = await createClient();
  const [pol, cash, staff, hostels, rents] = await Promise.all([
    db.schema("fees").from("refund_policy").select("last_admission_date").eq("academic_year_id", yearId).maybeSingle(),
    db.schema("fees").from("fee_cashier").select("staff_id"),
    supabase.from("staff").select("id, full_name").eq("role", "office").order("full_name").limit(100),
    db.schema("ops").from("hostel").select("id, name").order("name").limit(50),
    db.schema("fees").from("hostel_rent").select("hostel_id, monthly").eq("academic_year_id", yearId),
  ]);
  const cashiers = new Set(((cash.data ?? []) as { staff_id: number }[]).map((c) => c.staff_id));
  return {
    lastAdmissionDate: (pol.data as { last_admission_date: string } | null)?.last_admission_date ?? null,
    office: ((staff.data ?? []) as { id: number; full_name: string }[]).map((s) => ({ id: s.id, name: s.full_name, cashierOnly: cashiers.has(s.id) })),
    hostels: (hostels.data ?? []) as { id: number; name: string }[],
    rents: ((rents.data ?? []) as { hostel_id: number | null; monthly: number | string }[]).map((r) => ({ hostelId: r.hostel_id, monthly: Number(r.monthly) })),
  };
}
