import "server-only";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { createAdminClient } from "@/lib/supabase/admin";

// Sales in the company console (migration 1000): the rate card, leads, fee lookups and quotes. The database checks on every
// call that the console person is a platform owner or an active support officer (core.sales_*), and that a CSM only reaches
// leads assigned to them. The price itself is computed in the database (sales.calc); nothing here does arithmetic on money.
const core = () => (createAdminClient() as any).schema("core");
async function call<T>(fn: string, args: Record<string, unknown>): Promise<T & { error?: string }> {
  const { data, error } = await core().rpc(fn, args);
  if (error) return { error: error.message.slice(0, 240) } as T & { error?: string };
  return (data ?? { error: "Not available." }) as T & { error?: string };
}

export type Card = {
  college: { pct: number; min: number; max: number };
  school: { base_month: number; tiers: { name: string; max_fee: number | null; mult: number }[] };
  volume_bands: { from: number; pct: number }[];
  commitment: Record<"1" | "2" | "3", number>;
  yearly_increase_pct: number;
  payment: Record<"yearly" | "quarterly" | "monthly" | "batch", number>;
  setup: Record<"school" | "college" | "university", { up_to: number | null; fee: number }[]>;
  gst_pct: number;
  cost_per_student_year: number;
  discount_limit: { csm: number; owner: number };
};
export type CardRow = { id: number; version: number; effective_from: string; config: Card; note: string | null; created_by: string; created_at: string };

export type InstType = "school" | "college" | "university";
export type Lead = {
  id: number; institution: string; type: InstType; city: string | null; state: string | null; campuses: number; students: number | null;
  contact_name: string | null; contact_email: string | null; contact_phone: string | null; products: string[]; current_erp: string | null; current_erp_spend: number | null;
  owner_officer_id: number | null; owner_name: string | null; status: string; lost_reason: string | null; next_follow_up: string | null; source: string;
  consent_at: string | null; avg_fee: number | null; avg_fee_by: string | null; avg_fee_at: string | null; created_at: string; updated_at: string; dup_count: number;
};
export type LeadEvent = { id: number; kind: string; body: string; by: string | null; at: string };
export type Lookup = { id: number; value: number | null; detail: Record<string, unknown> | null; sources: { title?: string; url: string }[]; confidence: string | null;
  model: string | null; status: string; error: string | null; found_at: string; confirmed_value: number | null; confirmed_by: string | null; confirmed_at: string | null };
export type QuoteRow = { id: number; number: string; revision: number; lead_id: number; status: string; approval: string; discount_pct: number; discount_reason: string | null;
  total_ex_gst: number; total: number; valid_until: string; lost_reason: string | null; created_by: string; created_at: string; sent_at: string | null;
  card_version: number; latest: boolean; institution?: string };

export type CalcInput = {
  type?: InstType; avg_fee?: number; years: number; payment_plan: string; discount_pct: number; discount_reason?: string; lock_price?: boolean; course_years?: number;
  current_erp_spend?: number | null; include_setup: boolean; campuses: { name: string; students: number; growth_pct: number }[];
};
export type CalcYear = { year: number; students: number; price_per_student: number; volume_pct: number; commit_pct: number; surcharge_pct: number; discount_pct: number; amount: number;
  lines: { campus: string; students: number; amount: number }[] };
export type CalcResult = {
  type: InstType; tier: string | null; avg_fee: number; base_price: number; years: number; payment_plan: string; discount_pct: number; yearly: CalcYear[];
  subtotal: number; setup_fee: number; taxable: number; gst_pct: number; gst: number; total: number; per_student_year_one: number;
  per_student_whole_course: number | null; course_years: number | null;
  erp: { yearly: number; contract_total: number; saving: number; saving_pct: number | null } | null;
  margin: { cost_per_student_year: number; cost: number; revenue: number; margin: number; margin_pct: number | null };
  limit_csm: number; limit_owner: number; warnings: string[];
};

export const me = (email: string) => call<{ role?: "owner" | "officer"; officer_id?: number }>("sales_me", { p_email: email });
export const cardList = (email: string) => call<{ cards?: CardRow[]; current_id?: number }>("sales_card_list", { p_email: email });
export const cardCreate = (email: string, config: Card, effective: string, note: string) => call<{ ok?: boolean; version?: number }>("sales_card_create", { p_email: email, p_config: config, p_effective: effective, p_note: note });
export const officers = (email: string) => call<{ officers?: { id: number; name: string }[] }>("sales_officers", { p_email: email });
export const preview = (email: string, card: number | null, inputs: CalcInput | Record<string, unknown>) =>
  call<{ ok?: boolean; card_version?: number; result?: CalcResult }>("sales_preview", { p_email: email, p_card: card, p_inputs: inputs });

export type LeadFilter = { status?: string; owner?: number | null; type?: string; due?: boolean; q?: string };
export const leadList = (email: string, f: LeadFilter) =>
  call<{ rows?: Lead[] }>("sales_lead_list", { p_email: email, p_status: f.status || null, p_owner: f.owner ?? null, p_type: f.type || null, p_due: !!f.due, p_q: f.q || null });
export const leadGet = (email: string, id: number) =>
  call<{ lead?: Lead; events?: LeadEvent[]; lookups?: Lookup[]; duplicates?: { id: number; institution: string; email: string | null; status: string; visible: boolean }[]; quotes?: QuoteRow[] }>("sales_lead_get", { p_email: email, p_id: id });
export const leadCreate = (email: string, input: Record<string, unknown>) => call<{ ok?: boolean; id?: number; dup_count?: number }>("sales_lead_create", { p_email: email, p_in: input });
export const leadUpdate = (email: string, id: number, input: Record<string, unknown>) => call<{ ok?: boolean }>("sales_lead_update", { p_email: email, p_id: id, p_in: input });
export const leadStatus = (email: string, id: number, status: string, reason: string | null) => call<{ ok?: boolean }>("sales_lead_status", { p_email: email, p_id: id, p_status: status, p_reason: reason });
export const leadAssign = (email: string, id: number, officer: number | null) => call<{ ok?: boolean }>("sales_lead_assign", { p_email: email, p_id: id, p_officer: officer });
export const leadNote = (email: string, id: number, body: string) => call<{ ok?: boolean }>("sales_lead_note", { p_email: email, p_id: id, p_body: body });

export const feeGate = (email: string | null, lead: number) => call<{ ok?: boolean; institution?: string; type?: InstType; city?: string | null; state?: string | null }>("sales_fee_gate", { p_email: email, p_lead: lead });
export const feeRecord = (email: string | null, lead: number, r: Record<string, unknown>) => call<{ ok?: boolean; id?: number }>("sales_fee_record", { p_email: email, p_lead: lead, p_r: r });
export const feeConfirm = (email: string, lead: number, lookup: number | null, value: number) => call<{ ok?: boolean }>("sales_fee_confirm", { p_email: email, p_lead: lead, p_lookup: lookup, p_value: value });

export const quoteList = (email: string) => call<{ rows?: QuoteRow[] }>("sales_quote_list", { p_email: email, p_lead: null });
export const quoteGet = (email: string, id: number) =>
  call<{ quote?: QuoteRow & { inputs: CalcInput; result: CalcResult }; lead?: { id: number; institution: string; type: InstType; city: string | null; state: string | null; contact_name: string | null; contact_email: string | null };
    revisions?: { id: number; revision: number; status: string; total: number; created_at: string }[];
    approvals?: { id: number; discount_pct: number; limit_pct: number; reason: string; status: string; requested_by: string; decided_by: string | null; decision_note: string | null; created_at: string }[] }>("sales_quote_get", { p_email: email, p_id: id });
export const quoteSave = (email: string, lead: number, inputs: CalcInput, validUntil: string | null, number: string | null, card: number | null) =>
  call<{ ok?: boolean; id?: number; number?: string; revision?: number; status?: string }>("sales_quote_save", { p_email: email, p_lead: lead, p_inputs: inputs, p_valid_until: validUntil, p_number: number, p_card: card });
export const quoteStatus = (email: string, id: number, status: string, reason: string | null) => call<{ ok?: boolean }>("sales_quote_status", { p_email: email, p_id: id, p_status: status, p_reason: reason });

export type Approval = { id: number; quote_id: number; number: string; revision: number; institution: string; lead_id: number; discount_pct: number; limit_pct: number; reason: string;
  requested_by: string; status: string; total: number; margin_pct: number | null; decided_by: string | null; decision_note: string | null; created_at: string };
export const approvalList = (email: string) => call<{ rows?: Approval[] }>("sales_approval_list", { p_email: email });
export const approvalDecide = (email: string, id: number, approve: boolean, note: string) => call<{ ok?: boolean }>("sales_approval_decide", { p_email: email, p_id: id, p_approve: approve, p_note: note });
export const auditList = (email: string) => call<{ rows?: { id: number; at: string; by: string; area: string; action: string; ref: string | null; detail: unknown }[] }>("sales_audit_list", { p_email: email, p_limit: 300 });

// The public form (no console person): the database applies the limits and the consent rule.
export const intake = (input: Record<string, unknown>, ipHash: string) => call<{ ok?: boolean; id?: number; limited?: boolean }>("sales_intake", { p_in: input, p_ip_hash: ipHash });

// ---- display helpers
export const STATUS: Record<string, string> = { new: "New", contacted: "Contacted", demo_done: "Demo done", quote_sent: "Quote sent", won: "Won", lost: "Lost" };
export const QSTATUS: Record<string, string> = { draft: "Draft", awaiting_approval: "Awaiting approval", sent: "Sent", accepted: "Accepted", expired: "Expired", lost: "Lost" };
export const TYPE_NAME: Record<string, string> = { school: "School", college: "College", university: "University" };
export const PLAN_NAME: Record<string, string> = { yearly: "Yearly upfront", quarterly: "Quarterly", monthly: "Monthly", batch: "Per batch, whole course upfront" };
export const inr = (n: number | null | undefined) => (n == null ? "-" : "₹" + Number(n).toLocaleString("en-IN", { maximumFractionDigits: 2 }));
export const dmy = (iso: string | null | undefined) => {
  if (!iso) return "-";
  const d = new Date(iso.length === 10 ? iso + "T00:00:00+05:30" : iso);
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
};
