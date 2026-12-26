// Labels and small helpers for claims, loans, exits and settlements (phase 5). Safe to import anywhere.
export const CLAIM_STATUS: Record<string, string> = {
  draft: "Draft", submitted: "Waiting for approval", review: "Waiting for HR review", approved: "Approved", rejected: "Declined",
  cancelled: "Cancelled", queued: "Going with salary", settled: "Paid in final settlement",
};
export const PAY_STATE: Record<string, string> = { waiting: "Waiting for salary", in_run: "Going with salary", approved: "Salary approved", paid: "Paid", settled: "Final settlement" };
export const claimTone = (s: string): "ok" | "warn" | "bad" | "off" =>
  s === "approved" || s === "queued" || s === "settled" ? "ok" : s === "rejected" ? "bad" : s === "submitted" || s === "review" ? "warn" : "off";

export const LOAN_STATUS: Record<string, string> = {
  requested: "Waiting for approval", active: "Being paid back", closed: "Paid back", foreclosed: "Closed early", rejected: "Refused", cancelled: "Cancelled",
};
export const INSTALMENT_STATE: Record<string, string> = { scheduled: "To come", in_run: "Going with salary", recovered: "Paid", cancelled: "Cancelled" };

export const SEP_KIND: [string, string][] = [
  ["resignation", "Resignation"], ["termination", "Termination"], ["retirement", "Retirement"], ["contract_end", "End of contract"], ["death", "Death"], ["other", "Other"],
];
export const sepKindLabel = (k: string) => SEP_KIND.find(([v]) => v === k)?.[1] ?? k;
export const SEP_STATUS: Record<string, string> = {
  submitted: "Waiting for HR", accepted: "On notice", completed: "Left", withdrawn: "Withdrawn", rejected: "Not accepted",
};
export const FF_STATUS: Record<string, string> = {
  not_started: "Not started", draft: "Being prepared", submitted: "Waiting for approval", approved: "Approved", paid: "Paid",
};
export const EXIT_REASONS: [string, string][] = [
  ["better_offer", "Better offer"], ["pay", "Pay"], ["growth", "Growth"], ["manager", "Manager or team"], ["relocation", "Relocation"],
  ["studies", "Studies"], ["health", "Health"], ["personal", "Personal"], ["retirement", "Retirement"], ["other", "Other"],
];
export const EXIT_QUESTIONS = [
  "What made you decide to leave?", "What did you value most here?", "What should we change?", "Would you have stayed if something were different?",
];

export type ClaimRow = {
  id: number; employee_id: number; employee: string; code: string; status: string; purpose: string; total: number; submitted_at: string | null;
  queued_month: string | null; pay_state: string | null; created_at: string; reject_note: string | null; lines: number;
};
export type ClaimType = {
  id: number; code: string; name: string; limit_per_claim: number | null; limit_per_month: number | null; limit_per_year: number | null;
  needs_receipt: boolean; receipt_above: number; taxable: boolean; active: boolean;
};
export type SepRow = {
  id: number; employee_id: number; employee: string; code: string; kind: string; initiated_by: string; status: string; resignation_date: string; reason: string | null;
  requested_last_day: string | null; notice_days: number; last_working_day: string | null; notice_shortfall: number; notice_action: string | null;
  waiver_reason: string | null; decision_note: string | null; department: string | null; designation: string | null; clearance_open: number; clearance_total: number;
  relieving_letter_id: number | null; experience_letter_id: number | null; ff_status?: string | null; ff_id?: number | null;
};
