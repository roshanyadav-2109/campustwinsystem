// Facilities, maintenance and assets (package E, 0320): labels and small helpers shared by the pages.
export const FACILITY_KINDS: [string, string][] = [
  ["classroom", "Classroom"], ["lab", "Lab"], ["hall", "Hall"], ["auditorium", "Auditorium"], ["seminar", "Seminar room"], ["meeting", "Meeting room"],
  ["sports", "Sports"], ["library", "Library"], ["office", "Office"], ["hostel", "Hostel"], ["other", "Other"],
];
// equipment (1129) is kept as kind "other" with its own mark, so the database kinds stay as they were
export const EQUIPMENT: [string, string] = ["equipment", "Equipment"];
export const kindLabel = (k: string) => FACILITY_KINDS.find(([v]) => v === k)?.[1] ?? k;

export const CATEGORIES: [string, string][] = [
  ["electrical", "Electrical"], ["plumbing", "Plumbing"], ["carpentry", "Carpentry"], ["furniture", "Furniture"], ["ac", "Air conditioning"],
  ["it", "Computers and IT"], ["civil", "Civil (walls, floor, roof)"], ["cleaning", "Cleaning"], ["pest", "Pest control"], ["security", "Locks and security"], ["other", "Other"],
];
export const catLabel = (k: string) => CATEGORIES.find(([v]) => v === k)?.[1] ?? k;

export const PRIORITIES: [string, string][] = [["low", "Low"], ["normal", "Normal"], ["high", "High"], ["urgent", "Urgent"]];
export const prioLabel = (k: string) => PRIORITIES.find(([v]) => v === k)?.[1] ?? k;

export const REQ_STATUS: Record<string, string> = { new: "New", assigned: "Assigned", in_progress: "In progress", on_hold: "On hold", done: "Done", closed: "Closed", cancelled: "Withdrawn" };
export const WO_STATUS: Record<string, string> = { open: "Not assigned", assigned: "Assigned", in_progress: "In progress", on_hold: "On hold", done: "Done", cancelled: "Cancelled" };
export const BOOK_STATUS: Record<string, string> = { requested: "Waiting", approved: "Approved", declined: "Declined", cancelled: "Cancelled" };
export const ASSET_STATUS: [string, string][] = [["in_use", "In use"], ["in_store", "In store"], ["under_repair", "Under repair"], ["written_off", "Written off"], ["disposed", "Disposed"], ["lost", "Lost"]];
export const assetStatusLabel = (k: string) => ASSET_STATUS.find(([v]) => v === k)?.[1] ?? k;
export const ASSET_EVENTS: [string, string][] = [["service", "Service"], ["repair", "Repair"], ["amc_visit", "AMC visit"], ["move", "Moved"], ["assign", "Issued to a person"], ["return", "Returned"], ["status", "Status changed"], ["write_off", "Written off"], ["note", "Note"]];
export const eventLabel = (k: string) => ASSET_EVENTS.find(([v]) => v === k)?.[1] ?? k;

export const OPEN_REQ = ["new", "assigned", "in_progress", "on_hold"];
export const OPEN_WO = ["open", "assigned", "in_progress", "on_hold"];

export type Tone = "ok" | "warn" | "bad" | "off";
export const isPast = (ts: string | null | undefined) => !!ts && new Date(ts).getTime() < Date.now();
export const reqTone = (status: string, due: string | null): Tone =>
  OPEN_REQ.includes(status) && due && new Date(due).getTime() < Date.now() ? "bad" : status === "new" ? "warn" : OPEN_REQ.includes(status) ? "warn" : status === "done" || status === "closed" ? "ok" : "off";
export const prioTone = (p: string): Tone => (p === "urgent" ? "bad" : p === "high" ? "warn" : "off");

const IST = "Asia/Kolkata";
export const fmtWhen = (ts: string | null | undefined) =>
  ts ? new Date(ts).toLocaleString("en-IN", { timeZone: IST, day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true }) : "";
/** "in 5 h" / "3 h late" for an SLA due time. */
export function dueIn(ts: string | null | undefined): string {
  if (!ts) return "";
  const h = (new Date(ts).getTime() - Date.now()) / 3600000;
  const v = Math.abs(h) >= 48 ? `${Math.round(Math.abs(h) / 24)} d` : `${Math.max(1, Math.round(Math.abs(h)))} h`;
  return h < 0 ? `${v} late` : `in ${v}`;
}
/** Day (YYYY-MM-DD) and time (HH:MM) in India time to an ISO timestamp. */
export const istIso = (day: string, hm: string) => new Date(`${day}T${hm}:00+05:30`).toISOString();
export const isHm = (s: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
export const money = (n: number | null | undefined) => (n == null ? "" : `₹${Number(n).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`);
