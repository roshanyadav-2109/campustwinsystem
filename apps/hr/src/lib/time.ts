// Labels and small helpers for shifts, attendance and leave (phase 2).
import { friendly } from "@/lib/format";

export const DAY_STATUS_LABEL: Record<string, string> = {
  present: "Present", absent: "Absent", half_day: "Half day", on_leave: "On leave", holiday: "Holiday",
  week_off: "Week-off", on_duty: "On duty",
};
export const SOURCE_LABEL: Record<string, string> = {
  self: "Check-in", manual: "Marked by HR", device: "Device", import: "Imported", regularisation: "Approved fix", system: "System",
};
export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;
export const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"] as const;
export const ACCRUAL_LABEL: Record<string, string> = { yearly: "All at the start of the year", monthly: "A little each month", per_days_worked: "For days worked" };
export const APPLIES_LABEL: Record<string, string> = { all: "Everyone", vacation: "Vacation staff only", non_vacation: "Non-vacation staff only" };
export const APPROVAL_KIND: Record<string, string> = { leave: "Leave", fix: "Attendance fix", comp_off: "Comp-off" };

// "09:00:00" -> "9:00 am"
export function fmtClock(t: string | null | undefined): string {
  if (!t) return "";
  const [h, m] = t.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
}
export function fmtMinutes(n: number | null | undefined): string {
  if (n == null) return "";
  const h = Math.floor(n / 60), m = n % 60;
  return h ? `${h} h ${m ? `${m} min` : ""}`.trim() : `${m} min`;
}
// The first day of a month from "YYYY-MM", or this month.
export function monthStart(asked: string | undefined, today: string): string {
  return asked && /^\d{4}-\d{2}$/.test(asked) ? asked + "-01" : today.slice(0, 8) + "01";
}
export function monthEnd(start: string): string {
  const d = new Date(start + "T00:00:00Z");
  d.setUTCMonth(d.getUTCMonth() + 1, 0);
  return d.toISOString().slice(0, 10);
}
export function shiftMonth(start: string, by: number): string {
  const d = new Date(start + "T00:00:00Z");
  d.setUTCMonth(d.getUTCMonth() + by, 1);
  return d.toISOString().slice(0, 10);
}
export function monthLabel(start: string): string {
  return new Date(start + "T00:00:00Z").toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
}
export function daysBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = new Date(from + "T00:00:00Z"); d <= new Date(to + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + 1)) out.push(d.toISOString().slice(0, 10));
  return out;
}
export const dow = (day: string) => new Date(day + "T00:00:00Z").getUTCDay();
export const num = (v: unknown) => Number(v ?? 0);
export const fmtN = (v: unknown) => { const n = Number(v ?? 0); return Number.isInteger(n) ? String(n) : n.toFixed(1); };

// Database messages for the constraints this phase added, then the common ones.
export function fr(message: string | undefined | null): string {
  if (!message) return friendly(message);
  if (/holiday_calendar_id_day_key/.test(message)) return "There is already a holiday on this date in this calendar.";
  if (/holiday_calendar_org_id_name_key/.test(message)) return "A calendar with this name already exists.";
  if (/shift_org_id_name_key/.test(message)) return "A shift with this name already exists.";
  if (/shift_one_default/.test(message)) return "Another shift is already the default.";
  if (/qr_point_org_id_name_key/.test(message)) return "A gate code with this name already exists.";
  if (/employee_work_device/.test(message)) return "Another employee already has this device code.";
  if (/leave_type_accrual_rule/.test(message)) return "For leave earned by days worked, give both the days and the amount.";
  if (/shift_half_day_minutes_check|shift_check/.test(message)) return "A half day cannot be longer than a full day.";
  if (/comp_off_one_per_day/.test(message)) return "You already asked for day off for extra work for this day.";
  return friendly(message);
}

// The leave year a day falls in, named by the calendar year it starts in (the same rule
// as hr.leave_year in the database). startMonth 1 = calendar year, 4 = financial year.
export function leaveYearOf(day: string, startMonth: number): number {
  const y = Number(day.slice(0, 4)), m = Number(day.slice(5, 7));
  return m >= startMonth ? y : y - 1;
}
// The month the organisation's leave year starts in, from its settings row.
export function leaveStartMonth(s: { leave_year?: string | null; fy_start_month?: number | null } | null | undefined): number {
  return s?.leave_year === "financial" ? s.fy_start_month ?? 4 : s?.leave_year === "academic" ? 6 : 1;
}
