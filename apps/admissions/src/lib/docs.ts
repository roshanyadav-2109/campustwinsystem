// Shapes of the documents and fees data returned by the database (1044), shared by the portal and the office pages.
export type ChecklistItem = { kind: string; label: string; required: boolean; needs_original: boolean };
export type DocRow = {
  id: number; kind: string; label: string; file_name: string | null; content_type: string; size: number; status: "pending" | "approved" | "returned" | "replaced";
  note: string | null; added_by_kind: "applicant" | "office"; created_at: string; checked_at: string | null; original_seen: boolean; valid_until: string | null; checked_by?: string | null;
};
export type DocsView = { checklist: ChecklistItem[]; docs: DocRow[]; docs_ok: boolean };
export type PortalDocs = DocsView & { org_id: string; status: string; can_upload: boolean };
export type PaymentRow = {
  id: number; purpose: string; amount: number; how: "online" | "office" | "waived"; status: string; mode: "live" | "test" | null; receipt_no: string | null;
  reference: string | null; paid_on: string | null; note: string | null; public_id: string | null; created_at: string;
};
export type FeesView = { application_fee: number | null; fee_status: "unpaid" | "paid" | "waived" | "none"; online: boolean; offline_note: string | null; payments: PaymentRow[] };

export const DOC_STATE: Record<string, string> = { pending: "Waiting to be checked", approved: "Approved", returned: "Returned", replaced: "Replaced" };
export const PAY_STATUS: Record<string, string> = {
  started: "Not completed", created: "Not completed", paid: "Paid", failed: "Failed", waived: "Waived", refunded: "Refunded", pending: "Being confirmed by the bank", review: "Being confirmed by the bank",
  cancelled: "Cancelled", expired: "Expired",
};
export const feeText = (s: string | undefined, due: number | null | undefined) =>
  s === "paid" ? "Paid" : s === "waived" ? "Waived" : s === "none" || !due ? "No fee" : "Unpaid";
