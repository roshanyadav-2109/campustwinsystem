// Small pieces shared by the homework screens (server and client).

const dayFmt = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const stampFmt = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

// "2026-02-26" -> "26 Feb 2026"
export function fmtDay(iso: string): string {
  const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? iso : dayFmt.format(d);
}

// A timestamp, shown as the school-time day it fell on.
export function fmtStamp(ts: string): string {
  const d = new Date(ts);
  return Number.isNaN(d.getTime()) ? "" : stampFmt.format(d);
}

// 8 -> "8", 7.5 -> "7.5"
export function fmtMarks(n: number): string {
  return String(Math.round(n * 100) / 100);
}

export type SubmissionState = "none" | "submitted" | "late" | "checked";

export function submissionState(s: { is_late: boolean; checked_at: string | null } | null | undefined): SubmissionState {
  if (!s) return "none";
  if (s.checked_at) return "checked";
  return s.is_late ? "late" : "submitted";
}
