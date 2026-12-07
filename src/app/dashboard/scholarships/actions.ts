"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getSession } from "@/lib/session";
import { isFinance } from "@/lib/roles";

// Every write on the Scholarships page goes through a database function (0846) that checks who may do it and keeps the
// rules (seats, fund, never paying out more than the award). These only check the shape of what was typed.
type R = { ok: true; message?: string; id?: number } | { ok: false; error: string };
const PATH = "/dashboard/scholarships";
const NOT_ALLOWED = "Only the office can change scholarships.";
const clean = (e: { message: string }, f: string) => (e.message.length < 200 && !e.message.includes("violates") ? e.message : `${f} Try again; if it keeps failing, ask your office (see Who to contact).`);
const isId = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n > 0;
const day = (s: unknown) => (typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : "");
const amountOk = (s: string) => /^\d{1,9}(\.\d{1,2})?$/.test(s.trim());

async function office() {
  const s = await getSession();
  return s?.staffId && isFinance(s) ? s : null;
}
async function rpc(fn: string, args: Record<string, unknown>, fail: string): Promise<{ data: unknown } | { error: string }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc(fn as never, args as never);
  if (error) return { error: clean(error, fail) };
  revalidatePath(PATH);
  return { data };
}

export async function saveSponsor(input: { id?: number; name: string; kind: string; contact: string; note: string; active?: boolean }): Promise<R> {
  if (!(await office())) return { ok: false, error: NOT_ALLOWED };
  const res = await rpc("scholarship_sponsor_save", { p: { id: input.id ?? null, name: input.name, kind: input.kind, contact: input.contact, note: input.note, active: input.active } }, "Could not save the sponsor.");
  return "error" in res ? { ok: false, error: res.error } : { ok: true, id: Number(res.data), message: "Saved." };
}

export type SchemeInput = {
  id?: number; name: string; kind: string; sponsorId: string; yearId: string; amountKind: string; amount: string; seats: string; fund: string;
  eligibility: string; docs: string; opensOn: string; closesOn: string;
};
export async function saveScheme(input: SchemeInput): Promise<R> {
  if (!(await office())) return { ok: false, error: NOT_ALLOWED };
  if (!amountOk(input.amount)) return { ok: false, error: input.amountKind === "percent" ? "Enter the percent of fee, for example 25." : "Enter the amount in rupees." };
  if (input.seats.trim() && !/^\d{1,6}$/.test(input.seats.trim())) return { ok: false, error: "Seats is a whole number." };
  if (input.fund.trim() && !amountOk(input.fund)) return { ok: false, error: "The fund is an amount in rupees." };
  if ((input.opensOn && !day(input.opensOn)) || (input.closesOn && !day(input.closesOn))) return { ok: false, error: "Check the dates." };
  const res = await rpc("scholarship_scheme_save", { p: {
    id: input.id ?? null, name: input.name, kind: input.kind, sponsor_id: input.sponsorId || null, academic_year_id: input.yearId || null, amount_kind: input.amountKind,
    amount: input.amount.trim(), seats: input.seats.trim() || null, fund_total: input.fund.trim() || null, eligibility: input.eligibility,
    docs_required: input.docs.split(/\n|,/).map((x) => x.trim()).filter(Boolean).slice(0, 12), opens_on: input.opensOn || null, closes_on: input.closesOn || null,
  } }, "Could not save the scheme.");
  return "error" in res ? { ok: false, error: res.error } : { ok: true, id: Number(res.data), message: "Saved." };
}

export async function setSchemeStatus(id: number, status: "draft" | "open" | "closed"): Promise<R> {
  if (!(await office())) return { ok: false, error: NOT_ALLOWED };
  if (!isId(id)) return { ok: false, error: "Choose a scheme." };
  const res = await rpc("scholarship_scheme_status", { p_id: id, p_status: status }, "Could not change the scheme.");
  return "error" in res ? { ok: false, error: res.error } : { ok: true };
}

/** A student, a parent for a child, or the office for a student. */
export async function applyScholarship(input: { schemeId: number; studentId: number; statement: string; docsNote: string }): Promise<R> {
  const s = await getSession();
  if (!s) return { ok: false, error: "Sign in again." };
  if (!isId(input.schemeId) || !isId(input.studentId)) return { ok: false, error: "Choose a scholarship." };
  const res = await rpc("scholarship_apply", { p_scheme: input.schemeId, p_student: input.studentId, p_statement: input.statement.trim().slice(0, 1000) || null, p_docs_note: input.docsNote.trim().slice(0, 500) || null }, "Could not send the application.");
  return "error" in res ? { ok: false, error: res.error } : { ok: true, message: "Applied. The office will look at it and the answer appears here." };
}

export async function withdrawApplication(id: number): Promise<R> {
  const s = await getSession();
  if (!s || !isId(id)) return { ok: false, error: "Sign in again." };
  const res = await rpc("scholarship_withdraw", { p_id: id }, "Could not withdraw.");
  return "error" in res ? { ok: false, error: res.error } : { ok: true, message: "Withdrawn." };
}

export async function decideApplication(input: { id: number; status: "shortlisted" | "approved" | "rejected"; reason: string; amount: string; docsOk: boolean }): Promise<R> {
  if (!(await office())) return { ok: false, error: NOT_ALLOWED };
  if (!isId(input.id)) return { ok: false, error: "Choose an application." };
  if (input.status === "approved" && !amountOk(input.amount)) return { ok: false, error: "Enter the amount awarded in rupees." };
  const res = await rpc("scholarship_decide", { p_id: input.id, p_status: input.status, p_reason: input.reason.trim().slice(0, 500) || null, p_amount: input.status === "approved" ? Number(input.amount) : null, p_docs_ok: input.docsOk }, "Could not save the decision.");
  return "error" in res ? { ok: false, error: res.error } : { ok: true, message: input.status === "approved" ? "Approved." : input.status === "rejected" ? "Recorded." : "Shortlisted." };
}

export async function disburseApplication(input: { applicationId: number; mode: "fee_credit" | "paid_out"; amount: string; invoiceId: string; reference: string; paidOn: string; note: string }): Promise<R> {
  if (!(await office())) return { ok: false, error: NOT_ALLOWED };
  if (!isId(input.applicationId) || !amountOk(input.amount)) return { ok: false, error: "Enter the amount in rupees." };
  if (input.mode === "fee_credit" && !input.invoiceId) return { ok: false, error: "Choose the fee bill to credit." };
  const res = await rpc("scholarship_disburse", {
    p_application: input.applicationId, p_mode: input.mode, p_amount: Number(input.amount), p_invoice: input.mode === "fee_credit" ? Number(input.invoiceId) : null,
    p_reference: input.reference.trim().slice(0, 80) || null, p_paid_on: input.mode === "paid_out" ? day(input.paidOn) || null : null, p_note: input.note.trim().slice(0, 300) || null,
  }, "Could not record the payment.");
  revalidatePath("/dashboard/fees");
  return "error" in res ? { ok: false, error: res.error } : { ok: true, message: input.mode === "fee_credit" ? "Credited to the fee bill." : "Recorded." };
}

export async function saveGovt(input: { id?: number; studentId: number; yearId: string; portal: string; schemeName: string; portalAppId: string; status: string; sanctioned: string; creditedOn: string; note: string }): Promise<R> {
  if (!(await office())) return { ok: false, error: NOT_ALLOWED };
  if (input.sanctioned.trim() && !amountOk(input.sanctioned)) return { ok: false, error: "The amount sanctioned is in rupees." };
  if (input.creditedOn && !day(input.creditedOn)) return { ok: false, error: "Check the date." };
  const res = await rpc("scholarship_govt_save", { p: {
    id: input.id ?? null, student_id: input.id ? null : input.studentId, academic_year_id: input.yearId || null, portal: input.portal, scheme_name: input.schemeName, portal_app_id: input.portalAppId,
    status: input.status, sanctioned: input.sanctioned.trim() || null, credited_on: input.creditedOn || null, note: input.note,
  } }, "Could not save the record.");
  return "error" in res ? { ok: false, error: res.error } : { ok: true, message: "Saved." };
}

/** Find a student by name or admission number, for the portal record. */
export async function findStudents(q: string): Promise<{ id: number; name: string; admissionNo: string }[]> {
  if (!(await office())) return [];
  const t = q.replace(/[%,()]/g, " ").trim().slice(0, 40);
  if (t.length < 2) return [];
  const supabase = await createClient();
  const { data } = await supabase.from("student").select("id, full_name, admission_no").or(`full_name.ilike.%${t}%,admission_no.ilike.%${t}%`).order("full_name").limit(8);
  return ((data ?? []) as { id: number; full_name: string; admission_no: string }[]).map((s) => ({ id: s.id, name: s.full_name, admissionNo: s.admission_no }));
}
