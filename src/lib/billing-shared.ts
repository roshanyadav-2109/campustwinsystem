// Billing display helpers and types (migration 1003), safe for client components. src/lib/billing.ts is server-only.
export type Money = { total: number; charges: number; cleared: number; pending: number; due: number; outstanding: number };
export type Payment = {
  id: number; invoice_id: number; method: "online" | "test" | "cheque" | "dd" | "transfer"; amount: number; tds: number;
  status: "received" | "deposited" | "cleared" | "bounced" | "submitted" | "rejected";
  instrument_no: string | null; bank: string | null; instrument_date: string | null; received_by: string | null; received_on: string | null;
  deposit_date: string | null; cleared_on: string | null; bounced_on: string | null; bounce_reason: string | null; bounce_charge: number | null;
  replaces_payment_id: number | null; utr: string | null; transfer_date: string | null; proof_key: string | null; provider: string | null;
  provider_payment_id: string | null; receipt_no: string | null; receipt_at: string | null; note: string | null; recorded_at: string; decided_at: string | null;
};
export type PO = { id: number; invoice_id: number; po_number: string; po_date: string; amount: number; file_key: string | null; terms_days: number; due_date: string;
  status: "received" | "accepted" | "rejected"; note: string | null; recorded_at: string; decided_at: string | null };
export type InvoiceLine = { description: string; detail: string | null; amount: number };
export type Company = Partial<Record<"legal_name" | "trade_name" | "address" | "state_code" | "gstin" | "pan" | "email" | "phone" | "sac" | "bank_name" | "bank_account_name"
  | "bank_account_no" | "bank_ifsc" | "bank_branch", string>> & { payment_days?: number; restrict_after_days?: number };
export type Buyer = { name: string; gstin: string | null; address: string | null; state: string | null; state_code: string | null; email: string | null; contact: string | null };
export type Invoice = {
  id: number; customer_id: number; quote_id: number; kind: "proforma" | "tax"; number: string; proforma_number: string | null; issue_date: string; due_date: string;
  lines: InvoiceLine[]; taxable: number; gst_pct: number; intra: boolean | null; cgst: number; sgst: number; igst: number; gst: number; total: number; charges: number;
  place_of_supply: string | null; status: "open" | "paid" | "cancelled"; company: Company; buyer: Buyer; po_number: string | null; created_at: string; finalised_at: string | null;
  money: Money; customer_name: string; quote: string; payments: Payment[]; pos: PO[];
};
export type Ready = { ready: boolean; by: string | null; rule: string[] };
export type Customer = {
  id: number; lead_id: number; quote_id: number; name: string; legal_name: string | null; gstin: string | null; address: string | null; state: string | null; state_code: string | null;
  billing_email: string | null; contact_name: string | null; contact_designation: string | null; inst_type: "school" | "college" | "university";
  latest_instrument_date: string | null; latest_set_by: string | null; live_at: string | null; live_by: string | null; live_override: string | null;
  school_id: number | null; university_id: number | null; web_address: string | null; plan_code: string | null; main_admin_email: string | null;
  restricted: boolean; restricted_at: string | null; restricted_by: string | null; restricted_reason: string | null; created_at: string;
  quote: { id: number; number: string; revision: number; golive_on: string[]; result: { years: number; payment_plan: string; total: number; campuses: { name: string; students: number }[] } };
  lead: { id: number; institution: string; contact_name: string | null; contact_email: string | null; city: string | null; state: string | null; products: string[]; owner_name: string | null };
  money: { total: number; cleared: number; pending: number; due: number };
  ready: Ready;
  institution: { kind: "school" | "university"; id: number; name: string; slug: string } | null;
};
export type Pending = { kind: string; customer_id: number; customer: string; live: boolean; restricted: boolean; invoice_id: number; invoice: string; ref: string; what: string;
  amount: number; when: string | null; reminder_due: boolean; overdue_days: number };

export const METHOD: Record<string, string> = { online: "Online", test: "Online (TEST)", cheque: "Cheque", dd: "Demand draft", transfer: "Bank transfer" };
export const PSTATUS: Record<string, string> = { received: "Received", deposited: "Deposited", cleared: "Cleared", bounced: "Bounced", submitted: "Waiting to confirm", rejected: "Rejected" };
export const RULE: Record<string, string> = { online: "Online payment succeeds", instrument: "Cheque or DD recorded (within the latest allowed date)", transfer: "Bank transfer confirmed", po: "Purchase order accepted" };
