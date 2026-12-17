// Shared words and shapes for selection (1045): tests and interviews, merit rules, seats, rounds, state counselling.
export const SLOT_KINDS: [string, string][] = [["test", "Entrance test"], ["interview", "Interview"], ["gd", "Group discussion"]];
export const SLOT_KIND: Record<string, string> = Object.fromEntries(SLOT_KINDS);
export const BOOKING_STATE: Record<string, string> = { booked: "Booked", attended: "Present", absent: "Absent", cancelled: "Cancelled" };
export const QUOTAS: [string, string][] = [["institute", "Institute"], ["management", "Management"], ["nri", "NRI"], ["state", "State"], ["tfws", "TFWS (fee waiver)"], ["other", "Other"]];
export const QUOTA: Record<string, string> = Object.fromEntries(QUOTAS);
export const SEAT_CATS: [string, string][] = [["open", "Open"], ["obc", "OBC"], ["sc", "SC"], ["st", "ST"], ["ews", "EWS"], ["pwd", "Person with disability"]];
export const SEAT_CAT: Record<string, string> = Object.fromEntries(SEAT_CATS);
export const ROUND_STATUS: Record<string, string> = { draft: "Draft", published: "Published", closed: "Closed" };
export const ROUND_KIND: Record<string, string> = { merit: "Merit list", spot: "Spot round" };
export const RESULT: Record<string, string> = { allotted: "Seat given", waitlist: "Waiting list", not_eligible: "Not eligible" };
export const CAP_STATUS: Record<string, string> = { allotted: "Allotted", reported: "Reported at the institute", not_reported: "Did not report", cancelled: "Cancelled" };
export const TIE_BREAKS: [string, string][] = [
  ["entrance", "Higher entrance score"], ["last_exam", "Higher last-exam marks"], ["test", "Higher test mark"], ["interview", "Higher interview mark"],
  ["gd", "Higher group discussion mark"], ["older", "Older applicant"], ["earlier_applied", "Applied earlier"],
];
export const MERIT_PARTS: [string, string][] = [["last_exam", "Last exam"], ["entrance", "Entrance"], ["test", "Test"], ["interview", "Interview"], ["gd", "Group discussion"]];

export type Criterion = { key: string; label: string; max: number };
export type Slot = { id: number; kind: string; programme_id: number | null; title: string; starts_at: string; ends_at: string | null; venue: string | null; online_link: string | null;
  capacity: number; panel: string[]; criteria: Criterion[]; is_open: boolean };
export type RosterRow = { booking_id: number; application_id: number; app_no: string; full_name: string; status: string; my_total: number | null; panel_avg: number | null; scored_by: number };
export type MeritRule = { programme_id: number; w_last_exam: number; w_entrance: number; w_test: number; w_interview: number; w_gd: number; entrance_max: number | null;
  min_last_exam: number | null; min_by_category: Record<string, number>; only_verified: boolean; needs_fee: boolean; needs_docs: boolean; tie_breaks: string[] };
export type SeatRow = { seat_id: number; programme_id: number; programme: string; quota: string; category: string; seats: number; supernumerary: boolean; taken: number; vacant: number; note: string | null };
export type Round = { id: number; programme_id: number; quota: string; no: number; kind: string; status: string; computed_at: string | null; published_at: string | null; cutoffs: Record<string, { last_score: number | null; last_rank: number | null; allotted: number }> | null };
export type RoundEntry = { entry_id: number; application_id: number; app_no: string; full_name: string; category: string | null; pwd: boolean; rank: number | null; category_rank: number | null; score: number | null;
  parts: Record<string, number | null> | null; result: string; seat_category: string | null; reason: string | null; released: boolean };
export type CapRow = { id: number; programme_id: number; round_label: string; cap_ref: string; full_name: string; email: string | null; phone: string | null; category: string | null; seat_category: string; quota: string;
  score: string | null; application_id: number | null; lead_id: number | null; status: string; reported_at: string | null };

export type SelectionOf = {
  bookings: { id: number; kind: string; status: string; slot_id: number; title: string; starts_at: string; venue: string | null; online_link: string | null; criteria: Criterion[]; panel: string[]; on_panel: boolean }[];
  scores: { kind: string; panelist: string; name: string | null; marks: Record<string, number>; total: number; max: number; remarks: string | null; at: string }[];
  marks: Record<string, number>;
  merit: { round_id: number; programme: string; no: number; quota: string; status: string; rank: number | null; category_rank: number | null; score: number | null; result: string; seat_category: string | null; reason: string | null; released: boolean }[];
  cap: { id: number; round_label: string; cap_ref: string; status: string; seat_category: string; quota: string }[];
};
export type PortalSelection = {
  bookings: { id: number; kind: string; status: string; title: string; starts_at: string; ends_at: string | null; venue: string | null; online_link: string | null }[];
  open_slots: { id: number; kind: string; title: string; starts_at: string; ends_at: string | null; venue: string | null; online: boolean; left: number }[];
  merit: { programme: string; round: number; kind: string; rank: number | null; category_rank: number | null; result: string; seat_category: string | null; published_at: string | null }[];
};
