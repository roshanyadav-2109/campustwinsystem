// Shared words and shapes for offers and the hand-off into CampusTwin (1046).
export const OFFER_STATUS: Record<string, string> = {
  waiting_approval: "Waiting for approval", offered: "Offered", accepted: "Accepted", declined: "Declined", expired: "Lapsed", withdrawn: "Withdrawn", admitted: "Admitted",
};
export const OFFER_TABS: [string, string][] = [
  ["", "All"], ["waiting_approval", "Waiting for approval"], ["offered", "Offered"], ["accepted", "Accepted"], ["admitted", "Admitted"],
  ["declined", "Declined"], ["expired", "Lapsed"], ["withdrawn", "Withdrawn"],
];
export const OFFER_TONE: Record<string, "ok" | "warn" | "bad" | "off"> = {
  waiting_approval: "warn", offered: "warn", accepted: "ok", admitted: "ok", declined: "bad", expired: "off", withdrawn: "off",
};
export const ACCEPT_VIA: Record<string, string> = { portal: "by the applicant in the portal", office: "at the office", payment: "by paying the seat-acceptance fee" };
export const REQUEST_KIND: Record<string, string> = { withdraw: "Withdraw the application", refund: "Refund of a payment" };
export const REQUEST_STATUS: Record<string, string> = { open: "Open", approved: "Approved", rejected: "Not approved" };

export type OfferRow = {
  id: number; offer_no: string; status: string; application_id: number; app_no: string; full_name: string | null; programme: string; quota: string; seat_category: string;
  expires_on: string; admit_by: string | null; accept_fee: number; fee_paid: boolean; made_by_kind: "office" | "waitlist"; created_at: string;
};
export type OfferFull = {
  id: number; org_id: string; application_id: number; programme_id: number; quota: string; seat_category: string; offer_no: string; status: string; expires_on: string;
  admit_by: string | null; accept_fee: number; scholarship: string | null; concession: number | null; letter_note: string | null; made_by_kind: string;
  approved_at: string | null; accepted_at: string | null; accepted_via: string | null; decided_at: string | null; decision_note: string | null; student_id: number | null; created_at: string;
};
export type AdmitOptions = {
  offer_status: string; class_id: number | null; class: string | null; school_id: number | null; school: string | null; linked: boolean;
  sections: { id: number; name: string }[]; recent_numbers: string[]; missing: string[];
} | null;
export type RequestRow = {
  id: number; application_id: number; kind: "withdraw" | "refund"; payment_id: number | null; reason: string; raised_by_kind: "applicant" | "office";
  status: "open" | "approved" | "rejected"; decision_note: string | null; refund_amount: number | null; created_at: string; decided_at?: string | null;
};
export type HandoverRow = { id: number; item: string; action: "received" | "returned"; note: string | null; by_name: string | null; at: string };
export type PortalOffers = {
  offers: { id: number; offer_no: string; status: string; programme: string; campus: string | null; quota: string; seat_category: string; expires_on: string; admit_by: string | null;
    accept_fee: number; scholarship: string | null; concession: number | null; letter_note: string | null; created_at: string; fee_paid: boolean }[];
  requests: { id: number; kind: "withdraw" | "refund"; status: "open" | "approved" | "rejected"; reason: string; decision_note: string | null; created_at: string }[];
  letter: { name: string | null; address: string | null; signatory: string | null; terms: string | null; applicant: string | null; app_no: string | null; dob: string | null } | null;
};
