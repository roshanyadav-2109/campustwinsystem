import { untyped, isMissingTable } from "@/lib/data/schedule";

// Staff leave data (migration 0044). Salaries and payroll are not part of
// CampusTwin: they belong to the Eternity HR product.
// The generated database types do not know these tables yet, so queries go
// through the untyped client and results are cast to the row types below.
// What each person gets back is decided by the database's row rules: a teacher
// only ever receives their own leave.

export type LeaveStatus = "pending" | "approved" | "rejected" | "cancelled";

export type LeaveType = { id: number; code: string; name: string; days_per_year: number; is_paid: boolean; active: boolean };

export type StaffLeave = {
  id: number;
  staff_id: number;
  academic_year_id: number;
  leave_type_id: number;
  from_date: string;
  to_date: string;
  days: number;
  reason: string;
  status: LeaveStatus;
  decided_by: number | null;
  decided_at: string | null;
  decision_note: string | null;
  created_at: string;
  step?: string | null;
  step_log?: { step: string; name?: string; ok: boolean; note?: string; at: string; override?: boolean }[] | null;
};

export type StaffRef = { id: number; full_name: string; role: string; employee_code: string | null };

const LEAVE_COLS = "id, staff_id, academic_year_id, leave_type_id, from_date, to_date, days, reason, status, decided_by, decided_at, decision_note, created_at, step, step_log";

const n = (v: unknown): number => { const x = Number(v); return Number.isFinite(x) ? x : 0; };

const asLeave = (r: StaffLeave): StaffLeave => ({ ...r, days: n(r.days) });

// ---------------------------------------------------------------------------
// Dates. Everything works on plain "YYYY-MM-DD" strings in UTC so the server's
// own time zone never shifts a day.
// ---------------------------------------------------------------------------
const DAY_MS = 86_400_000;
const utc = (d: string) => Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)));
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** A real calendar date written as YYYY-MM-DD. */
export function isIsoDate(s: unknown): s is string {
  return typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && iso(utc(s)) === s;
}

/** Today's date at the school (India time). */
export function schoolDate(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

/** Calendar days from `from` to `to`, both included. */
export function spanDays(from: string, to: string): number {
  return Math.round((utc(to) - utc(from)) / DAY_MS) + 1;
}

/** Days from `from` to `to` (both included) that are not Sundays. */
/** Days between two dates that are neither Sundays nor school holidays. */
export function workingDaysBetween(from: string, to: string, holidays?: Set<string>): number {
  let count = 0;
  for (let t = utc(from), end = utc(to); t <= end; t += DAY_MS) {
    const d = new Date(t);
    if (d.getUTCDay() !== 0 && !holidays?.has(d.toISOString().slice(0, 10))) count++;
  }
  return count;
}

/** "YYYY-MM" -> first day, last day and number of days of that month. */
export function monthBounds(ym: string): { start: string; end: string; days: number } | null {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(ym)) return null;
  const y = Number(ym.slice(0, 4)), m = Number(ym.slice(5, 7));
  if (y < 2000 || y > 2100) return null;
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { start: `${ym}-01`, end: `${ym}-${String(days).padStart(2, "0")}`, days };
}

/** How many of a leave's days fall inside [start, end]. */
export function leaveDaysWithin(l: { from_date: string; to_date: string; days: number }, start: string, end: string): number {
  if (l.to_date < start || l.from_date > end) return 0;
  // One-day leave: its own figure (a half day stays a half day).
  if (l.from_date === l.to_date) return l.days;
  return workingDaysBetween(l.from_date > start ? l.from_date : start, l.to_date < end ? l.to_date : end);
}

// ---------------------------------------------------------------------------
// Leave
// ---------------------------------------------------------------------------

// The leave types. `missing` = migration 0044 has not been applied yet.
export async function getLeaveTypes(): Promise<{ missing: true } | { missing: false; types: LeaveType[] }> {
  const db = await untyped();
  const { data, error } = await db.from("staff_leave_type").select("id, code, name, days_per_year, is_paid, active, chain").order("id");
  if (error) {
    if (isMissingTable(error) || /staff_leave_type/i.test(error.message ?? "")) return { missing: true };
    throw new Error(error.message);
  }
  return { missing: false, types: ((data ?? []) as LeaveType[]).map((t) => ({ ...t, days_per_year: n(t.days_per_year), active: t.active !== false })) };
}

// One staff member's leave for a school year, newest first.
export async function getStaffLeave(staffId: number, yearId: number): Promise<StaffLeave[]> {
  const db = await untyped();
  const { data, error } = await db.from("staff_leave").select(LEAVE_COLS)
    .eq("staff_id", staffId).eq("academic_year_id", yearId)
    .order("from_date", { ascending: false }).order("id", { ascending: false });
  if (error) throw new Error(error.message);
  return ((data ?? []) as StaffLeave[]).map(asLeave);
}

// Every leave request of the year (principal/office; others only get their own).
export async function getLeaveRequests(yearId: number, status: LeaveStatus | "all"): Promise<StaffLeave[]> {
  const db = await untyped();
  let q = db.from("staff_leave").select(LEAVE_COLS).eq("academic_year_id", yearId);
  if (status !== "all") q = q.eq("status", status);
  const { data, error } = await q.order("created_at", { ascending: false }).limit(500);
  if (error) throw new Error(error.message);
  const rows = ((data ?? []) as StaffLeave[]).map(asLeave);
  // Pending first, then the newest.
  return rows.sort((a, b) => Number(b.status === "pending") - Number(a.status === "pending"));
}

// Approved days so far this year, keyed "staffId:typeId".
export async function getApprovedDays(yearId: number): Promise<Map<string, number>> {
  const db = await untyped();
  const { data, error } = await db.from("staff_leave").select("staff_id, leave_type_id, days")
    .eq("academic_year_id", yearId).eq("status", "approved");
  if (error) throw new Error(error.message);
  const out = new Map<string, number>();
  for (const r of (data ?? []) as { staff_id: number; leave_type_id: number; days: number }[]) {
    const k = `${r.staff_id}:${r.leave_type_id}`;
    out.set(k, (out.get(k) ?? 0) + n(r.days));
  }
  return out;
}

// Approved leave that covers the given day.
export async function getOnLeave(date: string): Promise<StaffLeave[]> {
  const db = await untyped();
  const { data, error } = await db.from("staff_leave").select(LEAVE_COLS)
    .eq("status", "approved").lte("from_date", date).gte("to_date", date).order("from_date");
  if (error) throw new Error(error.message);
  return ((data ?? []) as StaffLeave[]).map(asLeave);
}

// ---------------------------------------------------------------------------
// Staff
// ---------------------------------------------------------------------------
export async function getStaffList(): Promise<StaffRef[]> {
  const db = await untyped();
  const { data, error } = await db.from("staff").select("id, full_name, role, employee_code").order("full_name");
  if (error) throw new Error(error.message);
  return (data ?? []) as StaffRef[];
}
