// Words for the enquiries CRM (package B). The database (1041) holds the same lists in its checks.
export const STAGES: [string, string][] = [
  ["new", "New"], ["contacted", "Contacted"], ["interested", "Interested"], ["visit_booked", "Visit booked"], ["visited", "Visited"],
  ["applied", "Applied"], ["offered", "Offered"], ["admitted", "Admitted"], ["lost", "Lost"],
];
export const STAGE_NAME: Record<string, string> = Object.fromEntries(STAGES);
/** Stages a counsellor moves by hand (applied, offered and admitted come from later packages; heads may set them meanwhile). */
export const COUNSELLOR_STAGES = ["new", "contacted", "interested", "visit_booked", "visited", "lost"];

export const LOST_REASONS: [string, string][] = [
  ["not_reachable", "Not reachable"], ["not_interested", "Not interested"], ["fees", "Fees too high"], ["joined_elsewhere", "Joined another college"],
  ["not_eligible", "Not eligible"], ["distance", "Too far"], ["duplicate", "Duplicate"], ["other", "Other"],
];
export const LOST_NAME: Record<string, string> = Object.fromEntries(LOST_REASONS);

export const ACTIVITY_KINDS: [string, string][] = [["call", "Call"], ["whatsapp", "WhatsApp"], ["sms", "SMS"], ["email", "Email"], ["visit", "Campus visit"], ["note", "Note"]];
export const ACTIVITY_NAME: Record<string, string> = {
  ...Object.fromEntries(ACTIVITY_KINDS), stage: "Stage changed", assign: "Assigned", merge: "Merged", enquiry: "Enquiry", system: "System", task: "Task", message: "Message",
};
export const OUTCOMES: [string, string][] = [
  ["connected", "Connected"], ["no_answer", "No answer"], ["busy", "Busy"], ["switched_off", "Switched off"], ["wrong_number", "Wrong number"],
  ["call_back", "Asked to call back"], ["not_interested", "Not interested"],
];
export const OUTCOME_NAME: Record<string, string> = Object.fromEntries(OUTCOMES);

export const TEMPERATURES: [string, string][] = [["hot", "Hot"], ["warm", "Warm"], ["cold", "Cold"]];

export const SOURCE_KINDS: [string, string][] = [
  ["web_form", "Website form"], ["landing", "Landing page"], ["walk_in", "Walk-in"], ["phone", "Phone call"], ["whatsapp", "WhatsApp"], ["email", "Email"],
  ["fair", "Education fair"], ["school_visit", "School visit"], ["aggregator", "Aggregator (Shiksha, CollegeDekho ...)"], ["ad_google", "Google ads"],
  ["ad_meta", "Meta ads"], ["referral", "Referral"], ["agent", "Agent / consultant"], ["import", "File import"], ["legacy", "CampusTwin (before Admissions)"], ["other", "Other"],
];
export const SOURCE_KIND_NAME: Record<string, string> = Object.fromEntries(SOURCE_KINDS);

export const LEVELS: [string, string][] = [["ug", "Undergraduate"], ["pg", "Postgraduate"], ["diploma", "Diploma"], ["doctoral", "Doctoral"], ["certificate", "Certificate"], ["lateral", "Lateral entry"]];

export type Programme = { id: number; code: string; name: string; level: string; campus: string | null; department: string | null; intake: number | null; app_fee: number | null; is_open: boolean; duration_years: number | null; eligibility: string | null; sort: number };
export type Source = { id: number; kind: string; name: string; campaign: string | null; utm_source: string | null; utm_medium: string | null; utm_campaign: string | null; cost: number | null; starts_on: string | null; ends_on: string | null; is_active: boolean };
export type Person = { user_id: string; email: string; name: string; roles: string[]; photo?: string | null };

/** India time "YYYY-MM-DDTHH:mm" for a datetime-local field, from a timestamp. */
export function localInput(ts: string | null | undefined): string {
  if (!ts) return "";
  const d = new Date(new Date(ts).getTime() + 330 * 60000);
  return d.toISOString().slice(0, 16);
}
/** A datetime-local value typed in India time, as a timestamp the database reads. */
export function fromLocalInput(v: string): string | null {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v) ? `${v}:00+05:30` : null;
}
export function when(ts: string | null | undefined): string {
  if (!ts) return "";
  return new Date(ts).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" });
}
/** "+91 98765 43210" for a stored 10-digit Indian number; other lengths as stored. */
export function phoneText(p: string | null | undefined): string {
  if (!p) return "";
  return p.length === 10 ? `+91 ${p.slice(0, 5)} ${p.slice(5)}` : p;
}
/** The follow-up time has passed (server render time). */
export function isPast(ts: string | null | undefined): boolean {
  return !!ts && new Date(ts).getTime() < Date.now();
}
