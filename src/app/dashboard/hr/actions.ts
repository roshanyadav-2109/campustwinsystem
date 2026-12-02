"use server";
import { revalidatePath } from "next/cache";
import { getSession, getCurrentYear } from "@/lib/session";
import { untyped } from "@/lib/data/schedule";
import { higherWords } from "@/i18n/translate";
import {
  isIsoDate, spanDays, workingDaysBetween,
  type LeaveType, type StaffLeave,
} from "@/lib/data/hr";

export type Result = { ok: true } | { ok: false; error: string };

const PATH = "/dashboard/hr";
const fail = (error: string): Result => ({ ok: false, error });
const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ").slice(0, max) : "");
const posInt = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v > 0 ? v : null);
const num = (v: unknown) => { const x = Number(v); return Number.isFinite(x) ? x : 0; };
const trimDays = (d: number) => String(Math.round(d * 10) / 10);

// ---------------------------------------------------------------------------
// Leave
// ---------------------------------------------------------------------------

// Days of this type the staff member has already used up this year.
async function usedDays(staffId: number, yearId: number, typeId: number, statuses: string[], exceptId?: number): Promise<number | null> {
  const db = await untyped();
  const { data, error } = await db.from("staff_leave").select("id, days")
    .eq("staff_id", staffId).eq("academic_year_id", yearId).eq("leave_type_id", typeId).in("status", statuses);
  if (error) return null;
  return ((data ?? []) as { id: number; days: number }[]).filter((r) => r.id !== exceptId).reduce((s, r) => s + num(r.days), 0);
}

export async function applyStaffLeave(input: { typeId: number; fromDate: string; toDate: string; halfDay: boolean; reason: string }): Promise<Result> {
  const session = await getSession();
  if (!session?.staffId) return fail("Only staff can apply for leave.");
  const year = await getCurrentYear();
  if (!year) return fail(higherWords("No school year is open yet.", session.school.edition));

  const typeId = posInt(input?.typeId);
  if (!typeId) return fail("Choose a leave type.");
  const from = input?.fromDate, to = input?.toDate;
  if (!isIsoDate(from) || !isIsoDate(to)) return fail("Enter the first and last day of the leave.");
  if (to < from) return fail("The last day cannot be before the first day.");
  if (spanDays(from, to) > 90) return fail("A single request can cover at most 90 days.");
  const halfDay = input?.halfDay === true;
  if (halfDay && from !== to) return fail("A half day can only be taken on a single date.");
  const reason = text(input?.reason, 500);
  if (reason.length < 3) return fail("Give a short reason for the leave.");

  // Sundays and whole-school holidays on the calendar are not counted as leave.
  const db = await untyped();
  const { data: hols } = await db.from("event").select("start_date, end_date")
    .eq("event_type", "holiday").is("class_id", null).is("section_id", null)
    .lte("start_date", to).gte("end_date", from);
  const holidays = new Set<string>();
  for (const h of (hols ?? []) as { start_date: string; end_date: string | null }[]) {
    for (let t = Date.parse(`${h.start_date}T00:00:00Z`), e = Date.parse(`${h.end_date ?? h.start_date}T00:00:00Z`); t <= e; t += 86_400_000) {
      holidays.add(new Date(t).toISOString().slice(0, 10));
    }
  }
  const working = workingDaysBetween(from, to, holidays);
  if (working === 0) return fail("Those dates are Sundays or holidays, so no leave is needed.");
  const days = halfDay ? 0.5 : working;

  const { data: typeRow } = await db.from("staff_leave_type").select("id, code, name, days_per_year, is_paid, active").eq("id", typeId).maybeSingle();
  const type = typeRow as LeaveType | null;
  if (!type) return fail("That leave type was not found.");
  if ((typeRow as { active?: boolean } | null)?.active === false) return fail(`${type.name} is no longer offered. Choose another leave type.`);

  const { data: clash, error: clashErr } = await db.from("staff_leave").select("id")
    .eq("staff_id", session.staffId).in("status", ["pending", "approved"])
    .lte("from_date", to).gte("to_date", from).limit(1);
  if (clashErr) return fail("Your leave could not be checked. Please try again.");
  if (clash?.length) return fail("You already have a pending or approved leave on these dates.");

  if (type.is_paid) {
    // Requests still waiting count too, so the balance cannot be over-booked.
    const used = await usedDays(session.staffId, year.id, type.id, ["pending", "approved"]);
    if (used === null) return fail("Your leave balance could not be checked. Please try again.");
    const left = Math.max(0, num(type.days_per_year) - used);
    if (days > left) {
      return fail(`You have ${trimDays(left)} ${type.name.toLowerCase()} day(s) left, counting requests still waiting. This request needs ${trimDays(days)}.`);
    }
  }

  const { error } = await db.from("staff_leave").insert({
    staff_id: session.staffId,
    academic_year_id: year.id,
    leave_type_id: type.id,
    from_date: from,
    to_date: to,
    days,
    reason,
    status: "pending",
  });
  if (error) return fail("The leave request could not be saved. Please try again.");
  revalidatePath(PATH);
  return { ok: true };
}

export async function cancelStaffLeave(id: number): Promise<Result> {
  const session = await getSession();
  if (!session?.staffId) return fail("Not permitted.");
  const leaveId = posInt(id);
  if (!leaveId) return fail("That request was not found.");
  const db = await untyped();
  const { data, error } = await db.from("staff_leave").update({ status: "cancelled" })
    .eq("id", leaveId).eq("staff_id", session.staffId).eq("status", "pending").select("id");
  if (error) return fail("The request could not be cancelled. Please try again.");
  if (!data?.length) return fail("Only a request that is still pending can be cancelled.");
  revalidatePath(PATH);
  return { ok: true };
}

export async function decideStaffLeave(id: number, status: "approved" | "rejected", note?: string): Promise<Result> {
  const session = await getSession();
  if (!session?.staffId || !session.isAdminScope) return fail("Only the principal or office can decide leave.");
  const leaveId = posInt(id);
  if (!leaveId) return fail("That request was not found.");
  if (status !== "approved" && status !== "rejected") return fail("Choose approve or reject.");
  const decisionNote = text(note, 500) || null;

  const db = await untyped();
  const { data: row } = await db.from("staff_leave")
    .select("id, staff_id, academic_year_id, leave_type_id, days, status").eq("id", leaveId).maybeSingle();
  const leave = row as Pick<StaffLeave, "id" | "staff_id" | "academic_year_id" | "leave_type_id" | "days" | "status"> | null;
  if (!leave) return fail("That request was not found.");
  if (leave.staff_id === session.staffId) return fail("You cannot decide your own leave. Someone else must do it.");
  if (leave.status !== "pending") return fail("This request has already been decided or cancelled.");

  if (status === "approved") {
    const { data: typeRow } = await db.from("staff_leave_type").select("id, code, name, days_per_year, is_paid").eq("id", leave.leave_type_id).maybeSingle();
    const type = typeRow as LeaveType | null;
    if (!type) return fail("That leave type was not found.");
    if (type.is_paid) {
      const taken = await usedDays(leave.staff_id, leave.academic_year_id, type.id, ["approved"], leave.id);
      if (taken === null) return fail("The leave balance could not be checked. Please try again.");
      const left = Math.max(0, num(type.days_per_year) - taken);
      if (num(leave.days) > left) return fail(`Only ${trimDays(left)} ${type.name.toLowerCase()} day(s) are left, so this cannot be approved.`);
    }
  }

  const { data, error } = await db.from("staff_leave")
    .update({ status, decided_by: session.staffId, decided_at: new Date().toISOString(), decision_note: decisionNote })
    .eq("id", leaveId).eq("status", "pending").neq("staff_id", session.staffId).select("id");
  if (error) return fail(/waiting for the/.test(error.message) ? error.message : "The decision could not be saved. Please try again.");
  if (!data?.length) return fail("This request has already been decided or cancelled.");
  revalidatePath(PATH);
  return { ok: true };
}

// Approve several at once: each one goes through decideStaffLeave (balance, not your own, step order),
// one after the other; the ones that could not be approved come back with the reason.
export async function approveStaffLeaves(ids: number[]): Promise<{ done: number; failed: { id: number; error: string }[] }> {
  const list = (Array.isArray(ids) ? ids : []).filter((x) => Number.isInteger(x) && x > 0).slice(0, 100);
  const failed: { id: number; error: string }[] = [];
  let done = 0;
  for (const id of list) {
    const r = await decideStaffLeave(id, "approved");
    if (r.ok) done++; else failed.push({ id, error: r.error });
  }
  return { done, failed };
}

// Head of Department or Dean: recommend several at once, each through advance_staff_leave (same checks as one by one).
export async function recommendStaffLeaves(ids: number[]): Promise<{ done: number; failed: { id: number; error: string }[] }> {
  const list = (Array.isArray(ids) ? ids : []).filter((x) => Number.isInteger(x) && x > 0).slice(0, 100);
  const failed: { id: number; error: string }[] = [];
  let done = 0;
  for (const id of list) {
    const r = await advanceStaffLeave(id, true, "");
    if (r.ok) done++; else failed.push({ id, error: r.error });
  }
  return { done, failed };
}

// Head of Department or Dean: pass a teacher's leave on to the next step, or refuse it.
export async function advanceStaffLeave(id: number, approve: boolean, note: string): Promise<Result> {
  const db = await untyped();
  const { error } = await db.rpc("advance_staff_leave", { p_id: id, p_approve: approve, p_note: note || null });
  if (error) return fail(error.message.length < 160 ? error.message : "Could not save. Check what you entered and try again; if it keeps failing, ask your office (see Who to contact).");
  revalidatePath("/dashboard");
  revalidatePath(PATH);
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Leave types (office)
// ---------------------------------------------------------------------------

export type LeaveTypeInput = { id: number | null; code: string; name: string; daysPerYear: number; isPaid: boolean; chain?: string };

export async function saveLeaveType(input: LeaveTypeInput): Promise<Result> {
  const session = await getSession();
  if (session?.staffRole !== "office") return fail(higherWords("Only the school office can change leave types.", session?.school.edition));
  const name = text(input?.name, 60);
  const code = text(input?.code, 8).toUpperCase().replace(/[^A-Z0-9]/g, "");
  const days = Number(input?.daysPerYear);
  if (!name) return fail("Give the leave type a name, like Casual leave.");
  if (!code) return fail("Give it a short code, like CL.");
  if (!Number.isFinite(days) || days < 0 || days > 366) return fail("Days per year should be a number from 0 to 366.");
  const row = { name, code, days_per_year: Math.round(days * 2) / 2, is_paid: input?.isPaid !== false, ...(input?.chain && ["hod_dean", "hod", "office"].includes(input.chain) ? { chain: input.chain } : {}) };
  const db = await untyped();
  const { data: clash } = await db.from("staff_leave_type").select("id").eq("code", code);
  if ((clash ?? []).some((c: { id: number }) => c.id !== input?.id)) return fail(`The code ${code} is already used by another leave type.`);
  const res = input?.id
    ? await db.from("staff_leave_type").update(row).eq("id", input.id).select("id")
    : await db.from("staff_leave_type").insert(row).select("id");
  if (res.error || !res.data?.length) return fail("The leave type could not be saved. Please try again.");
  revalidatePath(PATH);
  return { ok: true };
}

// Switched-off types stay on past requests but can no longer be applied for.
export async function setLeaveTypeActive(id: number, active: boolean): Promise<Result> {
  const session = await getSession();
  if (session?.staffRole !== "office") return fail(higherWords("Only the school office can change leave types.", session?.school.edition));
  const typeId = posInt(id);
  if (!typeId) return fail("That leave type was not found.");
  const db = await untyped();
  const { data, error } = await db.from("staff_leave_type").update({ active: active === true }).eq("id", typeId).select("id");
  if (error || !data?.length) return fail("This could not be saved. Please try again.");
  revalidatePath(PATH);
  return { ok: true };
}
