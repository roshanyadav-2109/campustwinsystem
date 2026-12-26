// Committee meetings (migrations 1090, 1091). Years run June to May, as colleges and schools report them. English only for now.
export const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
export const yearOf = (day: string) => Number(day.slice(0, 4)) - (Number(day.slice(5, 7)) < 6 ? 1 : 0);
export const yearLabel = (y: number) => `${y}-${String((y + 1) % 100).padStart(2, "0")}`;
export const yearRange = (y: number) => ({ from: `${y}-06-01`, to: `${y + 1}-05-31` });
// The chosen year from the address, else the running one.
export const pickYear = (v: string | undefined) => (/^20\d\d$/.test(v ?? "") ? Number(v) : yearOf(today()));
export const timeText = (t: string) => t.slice(0, 5);

export type MeetingRow = {
  id: number; committee_id: number; committee: string; title: string; held_on: string; starts_at: string; place: string | null; confidential: boolean; cancelled: boolean;
  approved: boolean; recorded: boolean; quorum: number; members: number; present: number; items: number; decisions: number; actions: number; actions_done: number;
};
export type MeetingCommittee = { id: number; name: string; confidential: boolean; can_call: boolean };
export type MeetingView = {
  meeting: {
    id: number; title: string; held_on: string; starts_at: string; place: string | null; link: string | null; confidential: boolean; quorum: number;
    cancelled_at: string | null; cancel_reason: string | null; attendance_at: string | null; approved_at: string | null; approved_by_name: string | null;
  };
  committee: { id: number; name: string };
  letterhead: { name: string; address: string | null; phone: string | null; logo: string | null };
  people: { id: number; name: string; role: string; present: boolean; sign_in: boolean }[];
  items: { id: number; title: string; minutes: string | null; decision: string | null; actions: { id: number; title: string; due_date: string; status: string; who: string | null }[] }[];
  corrections: { item_id: number | null; body: string; by: string; at: string }[];
  assignable: { user_id: string; name: string }[];
  can_manage: boolean; can_approve: boolean;
};

export function meetingState(m: { cancelled: boolean; approved: boolean; recorded: boolean; held_on: string }): { label: string; tone: "ok" | "warn" | "bad" | "off" } {
  if (m.cancelled) return { label: "Cancelled", tone: "off" };
  if (m.approved) return { label: "Minutes approved", tone: "ok" };
  if (m.recorded || m.held_on < today()) return { label: "Minutes to approve", tone: "warn" };
  return { label: "Coming up", tone: "off" };
}
