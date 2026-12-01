import { buildIcs } from "@/lib/ics";

// Event helpers shared by the member pages, the office pages and the public page. Pure functions only.
export const KIND_LABEL: Record<string, string> = {
  meetup: "Meetup", reunion: "Reunion", webinar: "Webinar", campus_visit: "Campus visit", association_meeting: "Association meeting", guest_lecture: "Guest lecture",
};
export const KINDS = Object.entries(KIND_LABEL);
export const VIS_LABEL: Record<string, string> = { members: "All alumni", chapter: "Group members only", public: "Public page (guests can register)" };
export const REG_LABEL: Record<string, string> = { pending_payment: "Payment pending", confirmed: "Confirmed", waitlisted: "On the waiting list", cancelled: "Cancelled" };
export const TICKET_PRESETS = ["Alumni", "Guest", "Family"];

/** datetime-local value (India time) from an ISO timestamp, and back. */
export function toLocalInput(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(new Date(iso).getTime() + 5.5 * 3600_000);
  return d.toISOString().slice(0, 16);
}
export function fromLocalInput(v: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v)) return null;
  const t = Date.parse(v + ":00+05:30");
  return Number.isNaN(t) ? null : new Date(t).toISOString();
}

type IcsEvent = { id: number; slug: string; title: string; description: string | null; starts_at: string; ends_at: string | null; venue: string | null; online_url?: string | null; status: string };
const ist = (iso: string) => new Date(new Date(iso).getTime() + 5.5 * 3600_000).toISOString().slice(0, 19);

/** One event as a calendar file. The online link is added only when the caller is allowed to hold it. */
export function eventIcs(e: IcsEvent, orgName: string, withLink: boolean, nowIso: string): string {
  const end = e.ends_at ?? new Date(new Date(e.starts_at).getTime() + 2 * 3600_000).toISOString();
  const desc = [e.description, withLink && e.online_url ? `Join online: ${e.online_url}` : null].filter(Boolean).join("\n\n");
  return buildIcs(`${orgName} alumni events`, [{
    uid: `event-${e.id}-${e.slug}@alumni.eternity`, stamp: nowIso, allday: false, start: ist(e.starts_at), end: ist(end),
    summary: e.status === "cancelled" ? `CANCELLED: ${e.title}` : e.title, desc: desc || null,
  }], nowIso);
}

export const seatsLeft = (capacity: number | null, taken: number) => (capacity == null ? null : Math.max(0, capacity - taken));
