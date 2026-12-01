// Words for drives, rounds, jobs, applications and companies (package C). Pure, used by office and student pages.

export const COMPANY_STATUS: Record<string, string> = { prospect: "Prospect", invited: "Invited", active: "Active", blacklisted: "Blacklisted" };
export const COMPANY_TIER: Record<string, string> = { regular: "Regular", dream: "Dream", super_dream: "Super dream" };
export const COMPANY_SIZE: Record<string, string> = { startup: "Startup", small: "Small", medium: "Medium", large: "Large", enterprise: "Enterprise" };
export const INTERACTION_KIND: Record<string, string> = { call: "Call", mail: "Mail", visit: "Visit", meeting: "Meeting", note: "Note" };
export const FILE_KIND: Record<string, string> = { mou: "MoU", jd: "Job description", brochure: "Brochure", other: "Other" };

export const JOB_KIND: Record<string, string> = { job: "Job", internship: "Internship", ppo_conversion: "PPO conversion" };
export const JOB_STATUS: Record<string, string> = { draft: "Draft", pending: "Waiting for approval", open: "Open", closed: "Closed" };
export const WORK_MODE: Record<string, string> = { onsite: "On site", remote: "Remote", hybrid: "Hybrid" };

export const DRIVE_KIND: Record<string, string> = { on_campus: "On campus", off_campus: "Off campus", pool: "Pool campus", virtual: "Virtual" };
export const DRIVE_STATUS: Record<string, string> = {
  planned: "Planned", registration_open: "Registration open", in_progress: "In progress", completed: "Completed", cancelled: "Cancelled",
};
export const PUBLIC_MODE: Record<string, string> = { off: "No public page", info: "Public page (details only)", open: "Public page with outside registration" };

export const ROUND_KIND: Record<string, string> = { aptitude: "Aptitude", gd: "Group discussion", technical: "Technical", hr: "HR", coding: "Coding", other: "Other" };
export const ROUND_MODE: Record<string, string> = { in_person: "In person", online: "Online" };
export const MEET_LABEL: Record<string, string> = { google: "Google Meet", teams: "Microsoft Teams", own: "Own link" };

export const APP_STATUS: Record<string, string> = {
  registered: "Registered", shortlisted: "Shortlisted", rejected: "Not selected", offered: "Offered", joined: "Joined", withdrawn: "Withdrawn", no_show: "Did not attend",
};
export const RESULT_LABEL: Record<string, string> = { pass: "Cleared", fail: "Not cleared", absent: "Absent", hold: "On hold" };

export type Tone = "ok" | "warn" | "bad" | "off";
export const driveTone = (s: string): Tone => (s === "registration_open" || s === "in_progress" ? "ok" : s === "cancelled" ? "bad" : s === "planned" ? "warn" : "off");
export const appTone = (s: string): Tone => (s === "offered" || s === "joined" || s === "shortlisted" ? "ok" : s === "registered" ? "warn" : s === "rejected" || s === "no_show" ? "bad" : "off");
export const jobTone = (s: string): Tone => (s === "open" ? "ok" : s === "pending" ? "warn" : "off");
export const companyTone = (s: string): Tone => (s === "active" ? "ok" : s === "blacklisted" ? "bad" : s === "invited" ? "warn" : "off");

/** CTC range in lakhs for lists: "6-9 LPA", "12 LPA", or the stipend for internships. */
export function ctcText(j: { kind?: string; ctc_min?: number | string | null; ctc_max?: number | string | null; stipend?: number | string | null }): string {
  const l = (v: number | string | null | undefined) => (v == null || v === "" ? null : Math.round((Number(v) / 100000) * 100) / 100);
  const a = l(j.ctc_min), b = l(j.ctc_max);
  if (a != null || b != null) return a != null && b != null && a !== b ? `${a}-${b} LPA` : `${b ?? a} LPA`;
  if (j.stipend != null && j.stipend !== "") return `Stipend ${Number(j.stipend).toLocaleString("en-IN")} a month`;
  return "Not stated";
}

/** "2026-12-03T10:30" (datetime-local, India time) -> ISO with +05:30, or null. */
export function istInput(v: FormDataEntryValue | null): string | null {
  const s = typeof v === "string" ? v.trim() : "";
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s)) return null;
  return `${s}:00+05:30`;
}
/** ISO timestamp -> datetime-local value in India time ("YYYY-MM-DDTHH:MM"). */
export function istValue(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(new Date(iso).getTime() + 330 * 60000);
  return d.toISOString().slice(0, 16);
}
/** India time "3 Dec, 10:30" for lists. */
export function istShort(iso: string | null | undefined): string {
  if (!iso) return "";
  return new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });
}
export const str = (f: FormData, k: string) => (typeof f.get(k) === "string" ? String(f.get(k)).trim() : "");
