// The documents returned by alum.receipt_view, alum.receipt_by_payment and alum.membership_receipt (package D).
export type Entity = { name?: string; address?: string | null; pan?: string | null; reg_80g?: string | null; reg_80g_valid_until?: string | null; kind?: string };

export type DonationReceipt = {
  kind?: "donation"; id: number; receipt_number: string | null; status: string; eligible_80g: boolean; not_eligible_why: string | null;
  donated_on: string; amount: number; mode: string; reference: string | null; is_test: boolean; donor_name: string; donor_citizenship: string;
  donor_pan: string | null; donor_address: string | null; cancel_reason: string | null; receipt_void_reason: string | null;
  campaign: { title: string; fund_type: string }; entity: Entity; org_name: string; full: boolean;
};

export type MembershipReceipt = {
  kind?: "membership"; id: number; receipt_number: string | null; status: string; plan: string; kind_of?: string; amount: number;
  starts_on: string | null; ends_on: string | null; mode?: string | null; reference?: string | null; is_test: boolean; void_reason?: string | null;
  member_name: string; entity: Entity | null; org_name?: string;
};
