import { createClient } from "@/lib/supabase/server";
import { FeesNotReady } from "@/lib/data/fees";
import {
  round2, todayIST,
  type FeeLetterRequest, type FeeMode, type InvoiceStatus, type InvoiceView, type PaymentView, type StudentBrief,
} from "@/components/fees/shared";

// The family side of fees (fee merge P3, migration 0865): the student's or parent's own bills, payments, receipts, letters and
// the home cards. Everything goes through the database's family functions, which read CampusTwin's own fees or, once a school is
// cut over, Eternity Finance (fees.school_source). The office side stays in src/lib/data/fees.ts until P5/P7.

type PgError = { code?: string; message?: string } | null;

function check(error: PgError) {
  if (!error) return;
  // the functions are not there yet (migration 0865 not applied): the page says fees are being set up
  if (error.code === "PGRST202" || error.code === "42883") throw new FeesNotReady();
  throw new Error(error.message ?? "Fees query failed");
}

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc(fn as never, args as never);
  check(error);
  return data as T;
}

type Num = number | string;
type LineRow = { name: string; amount: Num };
type BillRow = { id: number; student_id: number; title: string; amount: Num; paid: Num; due_date: string; status: InvoiceStatus; lines: LineRow[] | null };
type PayRow = {
  id: number; invoice_id: number | null; student_id: number; receipt_no: string; paid_on: string; amount: Num; mode: FeeMode;
  reference: string | null; note: string | null; is_refund: boolean; kind: PaymentView["kind"] | null; status: PaymentView["status"] | null;
  cheque_status: PaymentView["chequeStatus"]; group_id: number | null; group_no: string | null; invoice_title: string | null; invoice_amount: Num | null;
  class_label: string | null; student_name: string | null; admission_no: string | null; lines: LineRow[] | null;
};

const lines = (rows: LineRow[] | null) => (rows ?? []).map((l) => ({ name: l.name, amount: Number(l.amount) }));
const isOpen = (s: InvoiceStatus) => s === "due" || s === "part";

function toInvoice(r: BillRow, today: string): InvoiceView {
  const amount = Number(r.amount), paid = Number(r.paid);
  return {
    id: r.id, studentId: r.student_id, title: r.title, amount, paid,
    balance: r.status === "cancelled" ? 0 : round2(Math.max(0, amount - paid)),
    dueDate: r.due_date, status: r.status,
    overdue: isOpen(r.status) && r.due_date < today,
    lines: lines(r.lines),
  };
}

function toPayment(r: PayRow, known?: StudentBrief): PaymentView {
  return {
    id: r.id, invoiceId: r.invoice_id ?? 0, studentId: r.student_id,
    receiptNo: r.receipt_no, paidOn: r.paid_on,
    studentName: known?.name ?? r.student_name ?? "Student",
    admissionNo: known?.admissionNo ?? r.admission_no ?? "",
    classLabel: r.class_label || known?.classLabel || "",
    invoiceTitle: r.invoice_title ?? "Fees",
    invoiceAmount: Number(r.invoice_amount ?? 0),
    lines: lines(r.lines),
    amount: Number(r.amount), mode: r.mode, reference: r.reference, note: r.note, isRefund: r.is_refund,
    kind: r.kind ?? (r.is_refund ? "refund" : "payment"), status: r.status ?? "valid", chequeStatus: r.cheque_status ?? null,
    groupId: r.group_id ?? null, groupNo: r.group_no ?? null,
  };
}

/** One student's bills (cancelled ones too) and payments, newest first. The family owns the student, or the database refuses. */
export async function getFamilyLedger(student: StudentBrief): Promise<{ source: "ct" | "fin"; invoices: InvoiceView[]; payments: PaymentView[] }> {
  const j = await rpc<{ source: "ct" | "fin"; invoices: BillRow[] | null; payments: PayRow[] | null }>("my_fee_ledger", { p_student: student.id });
  const today = todayIST();
  return {
    source: j?.source ?? "ct",
    invoices: (j?.invoices ?? []).map((r) => toInvoice(r, today)),
    payments: (j?.payments ?? []).map((r) => toPayment(r, student)),
  };
}

export type FamilySummary = { studentId: number; due: number; nextDue: string | null; latestReceipt: PaymentView | null };

/** Each child's money owed now, next due date and latest receipt (the parent's and student's home). Children not the family's are left out. */
export async function getFamilySummary(studentIds: number[]): Promise<Record<number, FamilySummary>> {
  const ids = [...new Set(studentIds)].slice(0, 50);
  if (!ids.length) return {};
  const rows = await rpc<{ student_id: number; due: Num; next_due: string | null; latest_receipt: PayRow | null }[] | null>("my_fee_summary", { p_students: ids });
  return Object.fromEntries((rows ?? []).map((r) => [r.student_id, {
    studentId: r.student_id, due: Number(r.due ?? 0), nextDue: r.next_due ?? null,
    latestReceipt: r.latest_receipt ? toPayment(r.latest_receipt) : null,
  }]));
}

/** Each child's latest fee receipt (not refunds), for the home cards. */
export async function getLatestReceipts(studentIds: number[]): Promise<Record<number, PaymentView>> {
  const all = await getFamilySummary(studentIds);
  return Object.fromEntries(Object.values(all).filter((s) => s.latestReceipt).map((s) => [s.studentId, s.latestReceipt!]));
}

/** One receipt of the family, printable. */
export async function getFamilyReceipt(receiptId: number): Promise<PaymentView | null> {
  const r = await rpc<PayRow | null>("my_fee_receipt", { p_receipt: receiptId });
  return r ? toPayment(r) : null;
}

type LetterRow = {
  id: number; student_id: number | null; purpose: FeeLetterRequest["purpose"]; addressed_to: string | null; note: string | null; requested_name: string | null;
  status: FeeLetterRequest["status"]; office_note: string | null; letter_no: string | null; content: FeeLetterRequest["content"]; created_at: string; decided_at: string | null;
};
/** The student's fee letter requests (colleges and universities). */
export async function getFamilyLetters(student: StudentBrief): Promise<FeeLetterRequest[]> {
  const rows = await rpc<LetterRow[] | null>("my_fee_letters", { p_student: student.id });
  return (rows ?? []).map((r) => ({
    id: r.id, studentId: r.student_id ?? student.id, studentName: student.name, classLabel: student.classLabel,
    purpose: r.purpose, addressedTo: r.addressed_to, note: r.note, requestedName: r.requested_name, status: r.status,
    officeNote: r.office_note, letterNo: r.letter_no, content: r.content, createdAt: r.created_at, decidedAt: r.decided_at,
  }));
}
