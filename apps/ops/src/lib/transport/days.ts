// Day helpers for transport pages (dates as YYYY-MM-DD, India time).
export { addDays, todayIST } from "@/lib/format";

/** "Mon 1 Dec" */
export function fmtShort(day: string): string {
  return new Date(day + "T00:00:00Z").toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}
/** 1 = Monday … 7 = Sunday */
export function isoWeekday(day: string): number {
  const d = new Date(day + "T00:00:00Z").getUTCDay();
  return d === 0 ? 7 : d;
}
