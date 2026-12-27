import "server-only";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { createAdminClient } from "@/lib/supabase/admin";
import type { Company, Customer, Invoice, Pending } from "@/lib/billing-shared";

// Quote acceptance and billing (migration 1003). Every call names the console person; the database checks the permission
// (money.view / money.manage / golive, or the lead for Sales) itself. The customer's calls carry the link token and proof instead.
const core = () => (createAdminClient() as any).schema("core");
async function call<T>(fn: string, args: Record<string, unknown>): Promise<T & { error?: string }> {
  const { data, error } = await core().rpc(fn, args);
  if (error) return { error: error.message.slice(0, 240) } as T & { error?: string };
  return (data ?? { error: "Not available." }) as T & { error?: string };
}
type Ok = { ok?: boolean };

// ---- Sales: send, track
export type Track = {
  golive_on: string[];
  link: { token: string; emails: string[]; expires_at: string; views: number; last_view_at: string | null; created_by: string; created_at: string } | null;
  history: { kind: string; email: string | null; name: string | null; designation: string | null; note: string | null; ip: string | null; user_agent: string | null; by_staff: string | null; at: string }[];
  customer: { id: number; live_at: string | null; restricted: boolean; invoices: { id: number; number: string; kind: string; status: string; total: number; money: { due: number; pending: number } }[] } | null;
};
export const quoteSend = (email: string, id: number, emails: string[]) => call<Ok & { token?: string; emails?: string[] }>("sales_quote_send", { p_email: email, p_id: id, p_emails: emails });
export const quoteLinkRevoke = (email: string, id: number) => call<Ok>("sales_quote_link_revoke", { p_email: email, p_quote: id });
export const quoteTrack = (email: string, id: number) => call<Ok & Track>("sales_quote_track", { p_email: email, p_id: id });
export const goliveRule = (email: string, quote: number, on: string[]) => call<Ok>("billing_golive_rule", { p_email: email, p_quote: quote, p_on: on });

// ---- console billing
export const settings = (email: string) => call<Ok & { company?: Company; terms?: string; ready?: boolean; states?: { code: string; name: string }[]; updated_by?: string | null; updated_at?: string | null }>("billing_settings", { p_email: email });
export const settingsSet = (email: string, company: Record<string, string>, terms: string) => call<Ok & { ready?: boolean }>("billing_settings_set", { p_email: email, p_company: company, p_terms: terms });
export const customers = (email: string) => call<Ok & { rows?: Customer[] }>("billing_customers", { p_email: email });
export const customerGet = (email: string, id: number) =>
  call<Ok & { customer?: Customer; invoices?: Invoice[]; reminders?: { ref: string; note: string | null; by: string; at: string }[]; can_money?: boolean; can_golive?: boolean; can_override?: boolean; plans?: string[] }>("billing_customer_get", { p_email: email, p_id: id });
export const customerDetails = (email: string, id: number, input: Record<string, string>) => call<Ok>("billing_customer_details", { p_email: email, p_id: id, p_in: input });
export const allowedDate = (email: string, id: number, date: string) => call<Ok>("billing_allowed_date", { p_email: email, p_id: id, p_date: date || null });
export const invoices = (email: string, status: string | null) => call<Ok & { rows?: (Pick<Invoice, "id" | "number" | "kind" | "status" | "issue_date" | "due_date" | "total" | "customer_id" | "money"> & { customer: string })[]; company_ready?: boolean }>("billing_invoices", { p_email: email, p_status: status });
export const invoiceGet = (email: string, id: number) => call<Ok & { invoice?: Invoice; can_money?: boolean; latest_instrument_date?: string | null }>("billing_invoice_get", { p_email: email, p_id: id });
export const invoiceFinalise = (email: string, id: number) => call<Ok & { number?: string }>("billing_invoice_finalise", { p_email: email, p_id: id });
export const paymentAdd = (email: string, invoice: number, input: Record<string, unknown>) => call<Ok & { id?: number }>("billing_payment_add", { p_email: email, p_invoice: invoice, p_in: input });
export const paymentStep = (email: string, id: number, step: string, input: Record<string, unknown>) => call<Ok & { receipt_no?: string }>("billing_payment_step", { p_email: email, p_id: id, p_step: step, p_in: input });
export const poAdd = (email: string, invoice: number, input: Record<string, unknown>) => call<Ok>("billing_po_add", { p_email: email, p_invoice: invoice, p_in: input });
export const poDecide = (email: string, id: number, accept: boolean, note: string) => call<Ok>("billing_po_decide", { p_email: email, p_id: id, p_accept: accept, p_note: note });
export const golive = (email: string, id: number, input: Record<string, unknown>) => call<Ok & { school_id?: number; university_id?: number; web_address?: string; main_admin?: string }>("billing_golive", { p_email: email, p_id: id, p_in: input });
export const pending = (email: string) => call<Ok & { rows?: Pending[]; last_reminders?: Record<string, string>; restrict_after_days?: number }>("billing_pending", { p_email: email });
export const reminderDone = (email: string, customer: number, ref: string, note: string) => call<Ok>("billing_reminder_done", { p_email: email, p_customer: customer, p_ref: ref, p_note: note });
export const restrict = (email: string, customer: number, on: boolean, reason: string) => call<Ok>("billing_restrict", { p_email: email, p_customer: customer, p_on: on, p_reason: reason });
export const fileOk = async (email: string, key: string) => (await core().rpc("billing_file_ok", { p_email: email, p_key: key })).data === true;

// ---- contract schedule, renewals, student growth (1021)
export type Period = { year: number; period: number; periods: number; on: string; state: "invoiced" | "to issue" | "later"; students: number | null; amount: number | null;
  invoice: { id: number; number: string; status: string; total: number; kind: string } | null };
export type Calc = { students: number; pps: number; amount: number; how: string; contracted?: number; counted?: number | null; allowance?: number; band_pct?: number; quote_band_pct?: number };
export type Count = { id: number; on: string; year: number; total: number; per_campus: { school_id: number; name: string; students: number; staff?: number }[]; by: string };
export type Trueup = { id: number; count_id: number; contract_year: number; base: number; allowance: number; earlier: number; counted: number; extra: number; pps: number; months_left: number;
  amount: number; status: "draft" | "told" | "invoiced" | "waived"; told_at: string | null; told_by: string | null; told_note: string | null; invoice: string | null; invoice_id: number | null;
  waive_reason: string | null; created_at: string; can_issue_on: string | null };
export type Contract = { unit?: "user" | "student"; years: number; plan: string; periods: number; start: string; renewal_on: string; allowance_pct: number; count_md: string; count_every: "year" | "term";
  start_set: string | null; year_now: number; next_count: string | null; next_year_calc: Calc | null;
  yearly: { year: number; students: number; pps: number; volume_pct: number; amount: number }[] };
export const schedule = (email: string, customer: number) =>
  call<Ok & { contract?: Contract; schedule?: Period[]; counts?: Count[]; active_now?: { school_id: number; name: string; students: number; staff?: number }[] | null; trueups?: Trueup[]; can_manage?: boolean }>("billing_schedule", { p_email: email, p_customer: customer });
export const contractSet = (email: string, customer: number, input: Record<string, string>) => call<Ok>("billing_contract_set", { p_email: email, p_customer: customer, p_in: input });
export const countNow = (email: string, customer: number) => call<Ok & { total?: number; trueup?: number | null; note?: string }>("billing_count_now", { p_email: email, p_customer: customer });
export const periodIssue = (email: string, customer: number, year: number, period: number) => call<Ok & { number?: string }>("billing_period_issue", { p_email: email, p_customer: customer, p_year: year, p_period: period });
export const trueupTold = (email: string, id: number, note: string) => call<Ok>("billing_trueup_told", { p_email: email, p_id: id, p_note: note });
export const trueupIssue = (email: string, id: number) => call<Ok & { number?: string }>("billing_trueup_issue", { p_email: email, p_id: id });
export const trueupWaive = (email: string, id: number, reason: string) => call<Ok>("billing_trueup_waive", { p_email: email, p_id: id, p_reason: reason });
export type Renewal = { customer_id: number; customer: string; live: boolean; restricted: boolean; renewal_on: string; days: number; years: number; due: 90 | 60 | 30 | null; reminded: Record<string, string> | null };
export type Over = { customer_id: number; customer: string; counted_on: string; counted: number; year: number; base: number; allowance: number; over: number;
  trueup: { id: number; status: string; amount: number; told_at: string | null } | null };
export const renewals = (email: string) =>
  call<Ok & { renewals?: Renewal[]; to_issue?: (Period & { customer_id: number; customer: string })[]; over?: Over[]; trueups_open?: number; can_manage?: boolean }>("billing_renewals", { p_email: email });

// ---- the customer (link token + proof)
export type PublicQuote = {
  id: number; number: string; revision: number; status: string; valid_until: string; institution: string; type: string; city: string | null; state: string | null; products: string[];
  unit?: "user" | "student";
  years: { year: number; students: number; student_users?: number | null; staff_users?: number | null; price_per_student: number; amount: number; lines: { campus: string; students: number; amount: number }[] }[];
  payment_plan: string; subtotal: number; setup_fee: number; taxable: number; gst_pct: number; gst: number; total: number; per_student_year_one: number;
  per_student_whole_course: number | null; course_years: number | null; discount_pct: number; yearly_total: number; saving: number | null; terms: string | null;
  accepted: { name: string; designation: string; email: string | null; at: string; by_staff: boolean } | null;
};
export type CustomerView = {
  email: string; quote: PublicQuote;
  company: { legal_name?: string; trade_name?: string; bank_name?: string; bank_account_name?: string; bank_account_no?: string; bank_ifsc?: string; bank_branch?: string; email?: string; phone?: string };
  customer: { live: boolean; latest_instrument_date: string | null;
    invoices: { id: number; number: string; kind: string; status: string; total: number; issue_date: string; due_date: string; money: { due: number; pending: number; outstanding: number; cleared: number };
      payments: { method: string; amount: number; tds: number; status: string; receipt_no: string | null; instrument_no: string | null; utr: string | null; at: string }[] }[] } | null;
};
export const qPeek = (token: string) => call<{ state?: string; institution?: string; number?: string; emails?: string[] }>("sales_qlink_peek", { p_token: token });
export const qCode = (token: string, email: string, ip: string | null) => call<Ok & { code?: string; email?: string }>("sales_qlink_code", { p_token: token, p_email: email, p_ip: ip });
export const qVerify = (token: string, email: string, code: string, ip: string | null, ua: string | null) => call<Ok & { secret?: string }>("sales_qlink_verify", { p_token: token, p_email: email, p_code: code, p_ip: ip, p_ua: ua });
export const qProve = (token: string, email: string, method: "google" | "microsoft", ip: string | null, ua: string | null) => call<Ok & { secret?: string }>("sales_qlink_prove", { p_token: token, p_email: email, p_method: method, p_ip: ip, p_ua: ua });
export const qView = (token: string, secret: string, ip: string | null, ua: string | null) => call<Ok & CustomerView>("sales_qlink_view", { p_token: token, p_secret: secret, p_ip: ip, p_ua: ua });
export const qRespond = (token: string, secret: string, kind: string, input: Record<string, unknown>, ip: string | null, ua: string | null) =>
  call<Ok & { invoice_id?: number }>("sales_qlink_respond", { p_token: token, p_secret: secret, p_kind: kind, p_in: input, p_ip: ip, p_ua: ua });
export const qInvoice = (token: string, secret: string, id: number) => call<Ok & { invoice?: Invoice }>("sales_qlink_invoice", { p_token: token, p_secret: secret, p_id: id });
export const onlineStart = (token: string, secret: string, invoice: number, provider: "razorpay" | "test") =>
  call<Ok & { public_id?: string; amount?: number; invoice?: string; email?: string; name?: string }>("billing_online_start", { p_token: token, p_secret: secret, p_invoice: invoice, p_provider: provider });
export type OnlineOrder = { public_id: string; invoice_id: number; amount: number; provider: "razorpay" | "test"; provider_order_id: string | null; status: string; email: string | null; invoice: string; token: string | null };
export const onlineGet = async (publicId: string) => ((await core().rpc("billing_online_get", { p_public_id: publicId })).data ?? null) as OnlineOrder | null;
export const onlineSetRef = (publicId: string, ref: string) => core().rpc("billing_online_set_ref", { p_public_id: publicId, p_ref: ref });
export const onlineComplete = (publicId: string, ref: string, amount: number) => call<Ok & { receipt_no?: string; again?: boolean }>("billing_online_complete", { p_public_id: publicId, p_payment_ref: ref, p_amount: amount });
export const onlineFail = (publicId: string, reason: string) => core().rpc("billing_online_fail", { p_public_id: publicId, p_reason: reason });

export * from "@/lib/billing-shared";
