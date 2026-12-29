"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fr } from "@/lib/time";
import type { ActionResult } from "@/components/action-form";

// Phase 2 actions: attendance, shifts, leave rules, holidays, approvals. They run
// in the signed-in person's own database session, so row security and the
// database functions decide what is allowed; checks here only give clearer
// messages. Actions never redirect: they return { go } or { ok } / { error }.

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + "T00:00:00Z"));
const intOrNull = (s: string) => (s && /^\d+$/.test(s) ? Number(s) : null);
const numOrNull = (s: string) => (s !== "" && Number.isFinite(Number(s)) ? Number(s) : null);
const done = (ok: string): ActionResult => {
  revalidatePath("/", "layout");
  return { ok };
};
const fail = (e: { message: string }): ActionResult => ({ error: fr(e.message) });
const ids = (f: FormData, k: string) => f.getAll(k).map((v) => intOrNull(String(v))).filter((v): v is number => v !== null);

// ------------------------------------------------------------ attendance fixes, gate scan
export async function requestFix(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const day = str(f, "day");
  if (!isDay(day)) return { error: "Choose the day." };
  const status = str(f, "status") || "present";
  const { error } = await db.rpc("request_regularisation", {
    p_org: org.id, p_day: day, p_in: str(f, "in_time"), p_out: str(f, "out_time"),
    p_status: status, p_reason: str(f, "reason"),
  });
  return error ? fail(error) : done("Sent for approval.");
}

export async function cancelFix(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const id = intOrNull(str(f, "id"));
  if (!id) return { error: "Request not found." };
  const { error } = await db.rpc("cancel_regularisation", { p_request: id });
  return error ? fail(error) : done("Cancelled.");
}

// Posted from the scan page's confirm button: a scan never records a punch by itself.
export async function confirmScan(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const point = intOrNull(str(f, "p"));
  const orgId = str(f, "o");
  if (!point || orgId !== org.id) return { error: "This code belongs to another organisation. Switch to it and scan again." };
  const { data, error } = await db.rpc("qr_punch", { p_org: org.id, p_point: point, p_code: str(f, "c") });
  if (error) return fail(error);
  revalidatePath("/", "layout");
  return { ok: data === "in" ? "Checked in." : data === "out" ? "Checked out." : "Already recorded a moment ago.", go: "/attendance" };
}

export async function requestCompOff(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const day = str(f, "day");
  const days = Number(str(f, "days") || "1");
  if (!isDay(day)) return { error: "Choose the day you worked." };
  const { error } = await db.rpc("request_comp_off", { p_org: org.id, p_day: day, p_days: days, p_reason: str(f, "reason") });
  return error ? fail(error) : done("Day off for extra work request sent.");
}

export async function cancelCompOff(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const id = intOrNull(str(f, "id"));
  if (!id) return { error: "Request not found." };
  const { error } = await db.rpc("cancel_comp_off", { p_request: id });
  return error ? fail(error) : done("Cancelled.");
}

// ------------------------------------------------------------ approvals
export async function decideFix(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const id = intOrNull(str(f, "id"));
  const decision = str(f, "decision");
  if (!id || !["approve", "reject"].includes(decision)) return { error: "Choose approve or decline." };
  const { error } = await db.rpc("decide_regularisation", { p_request: id, p_approve: decision === "approve", p_note: str(f, "note") || undefined });
  return error ? fail(error) : done(decision === "approve" ? "Approved." : "Declined.");
}

export async function decideCompOff(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const id = intOrNull(str(f, "id"));
  const decision = str(f, "decision");
  if (!id || !["approve", "reject"].includes(decision)) return { error: "Choose approve or decline." };
  const { error } = await db.rpc("decide_comp_off", { p_request: id, p_approve: decision === "approve", p_note: str(f, "note") || undefined });
  return error ? fail(error) : done(decision === "approve" ? "Approved. The day is added to the balance." : "Declined.");
}

// Several inbox items at once: each still goes through the single-decision rules in the database,
// so anything this person may not decide is skipped and named here.
export async function decideMany(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const decision = str(f, "decision");
  if (!["approve", "reject"].includes(decision)) return { error: "Choose approve or decline." };
  const items = f.getAll("item").map(String).map((v) => /^(leave|fix|comp_off):(\d{1,18})$/.exec(v)).filter((m): m is RegExpExecArray => !!m)
    .map((m) => ({ kind: m[1], id: m[2] }));
  if (!items.length) return { error: "Tick the requests first." };
  if (items.length > 100) return { error: "Choose up to 100 requests at a time." };
  const note = str(f, "note");
  if (note.length > 500) return { error: "Keep the note under 500 characters." };
  const { data, error } = await loose(db).rpc("decide_many", { p_items: items, p_approve: decision === "approve", p_note: note || null });
  if (error) return fail(error);
  const r = data as { done: number; failed: { kind: string; id: number; error: string }[] };
  revalidatePath("/", "layout");
  const verb = decision === "approve" ? "Approved" : "Declined";
  const ok = r.done ? `${verb} ${r.done} request${r.done === 1 ? "" : "s"}.` : undefined;
  if (!r.failed.length) return { ok };
  const why = [...new Set(r.failed.map((x) => fr(x.error)))].slice(0, 2).join(" ");
  return { ok, error: `${r.failed.length} could not be decided and are still waiting. ${why}` };
}

export async function setDelegate(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const delegate = intOrNull(str(f, "delegate"));
  const from = str(f, "from_date");
  const to = str(f, "to_date");
  if (!delegate) return { error: "Choose who will approve while you are away." };
  if (!isDay(from) || !isDay(to)) return { error: "Choose the dates you will be away." };
  const { error } = await db.rpc("set_delegate", { p_org: org.id, p_delegate: delegate, p_from: from, p_to: to });
  return error ? fail(error) : done("Done. They can approve for your team on those dates.");
}

export async function removeDelegate(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const id = intOrNull(str(f, "id"));
  if (!id) return { error: "Not found." };
  const { error } = await db.rpc("remove_delegate", { p_id: id });
  return error ? fail(error) : done("Removed.");
}

export async function saveEscalation(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org, isAdmin } = await getCtx();
  if (!isAdmin) return { error: "Only the HR office can change this." };
  const days = intOrNull(str(f, "days"));
  if (days === null || days > 30) return { error: "Enter 0 to 30 days. 0 turns it off." };
  const { error } = await db.from("approval_setting").upsert({ org_id: org.id, escalate_after_days: days }, { onConflict: "org_id" });
  return error ? fail(error) : done("Saved.");
}

// ------------------------------------------------------------ shifts and rosters
export async function saveShift(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org, isAdmin } = await getCtx();
  if (!isAdmin) return { error: "Only the HR office can change shifts." };
  const id = intOrNull(str(f, "id"));
  const name = str(f, "name");
  const start = str(f, "start_time");
  const end = str(f, "end_time");
  const grace = intOrNull(str(f, "grace_minutes") || "10");
  const half = Number(str(f, "half_hours") || "4");
  const full = Number(str(f, "full_hours") || "8");
  if (!name || name.length > 60) return { error: "Add a name for the shift." };
  if (!/^\d{2}:\d{2}/.test(start) || !/^\d{2}:\d{2}/.test(end)) return { error: "Add the start and end times." };
  if (grace === null || grace > 120) return { error: "Late allowed must be 0 to 120 minutes." };
  if (!(half > 0 && full >= half && full <= 24)) return { error: "Hours for a full day must be at least the hours for a half day." };
  const week_offs = f.getAll("week_off").map((v) => Number(v)).filter((v) => v >= 0 && v <= 6);
  const wantDefault = f.get("is_default") === "on";
  const row = {
    org_id: org.id, name, start_time: start, end_time: end, grace_minutes: grace,
    half_day_minutes: Math.round(half * 60), full_day_minutes: Math.round(full * 60), week_offs, active: id ? f.get("active") === "1" : true,
    is_default: wantDefault,
  };
  if (wantDefault) {
    const prev = db.from("shift").update({ is_default: false }).eq("org_id", org.id).eq("is_default", true);
    await (id ? prev.neq("id", id) : prev);
  }
  const { error } = id
    ? await db.from("shift").update(row).eq("org_id", org.id).eq("id", id)
    : await db.from("shift").insert(row);
  return error ? fail(error) : done("Shift saved.");
}

export async function assignShift(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org, isAdmin } = await getCtx();
  if (!isAdmin) return { error: "Only the HR office can assign shifts." };
  const employees = ids(f, "employee");
  const shift = intOrNull(str(f, "shift_id"));
  const from = str(f, "from_date");
  if (!employees.length || !shift) return { error: "Choose the people and the shift." };
  if (!isDay(from)) return { error: "Choose the first day." };
  if (employees.length > 500) return { error: "Choose up to 500 people at a time." };
  const { error } = await db.from("shift_assignment").upsert(
    employees.map((e) => ({ org_id: org.id, employee_id: e, shift_id: shift, from_date: from })),
    { onConflict: "employee_id,from_date" },
  );
  return error ? fail(error) : done(`Shift assigned to ${employees.length} ${employees.length === 1 ? "person" : "people"} from ${from}.`);
}

export async function setRoster(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org, isAdmin } = await getCtx();
  if (!isAdmin) return { error: "Only the HR office can change the roster." };
  const employees = ids(f, "employee");
  const from = str(f, "from_date");
  const to = str(f, "to_date");
  const shiftRaw = str(f, "shift_id");
  if (!employees.length) return { error: "Choose the people." };
  if (!isDay(from) || !isDay(to) || to < from) return { error: "Choose the first and last day." };
  if (str(f, "mode") === "clear") {
    const { error } = await db.from("roster_entry").delete().eq("org_id", org.id).in("employee_id", employees).gte("day", from).lte("day", to);
    return error ? fail(error) : done("Cleared. The usual shift applies again.");
  }
  const span = (Date.parse(to) - Date.parse(from)) / 86400000 + 1;
  if (span > 62 || span * employees.length > 3000) return { error: "That is too many at once. Choose fewer people or days." };
  const shift = shiftRaw === "off" ? null : intOrNull(shiftRaw);
  if (shiftRaw !== "off" && !shift) return { error: "Choose a shift, or a day off." };
  const rows: { org_id: string; employee_id: number; day: string; shift_id: number | null }[] = [];
  for (const e of employees) {
    for (let i = 0; i < span; i++) {
      rows.push({ org_id: org.id, employee_id: e, day: new Date(Date.parse(from) + i * 86400000).toISOString().slice(0, 10), shift_id: shift });
    }
  }
  const { error } = await db.from("roster_entry").upsert(rows, { onConflict: "employee_id,day" });
  return error ? fail(error) : done("Roster saved.");
}

export async function saveEmployeeWork(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org, isAdmin } = await getCtx();
  if (!isAdmin) return { error: "Only the HR office can change this." };
  const employee = intOrNull(str(f, "employee_id"));
  if (!employee) return { error: "Choose a staff member." };
  const device = str(f, "device_code");
  if (device.length > 40) return { error: "The machine code is too long." };
  const { error } = await db.from("employee_work").upsert({
    org_id: org.id, employee_id: employee, vacation_staff: f.get("vacation_staff") === "on",
    holiday_calendar_id: intOrNull(str(f, "calendar_id")), leave_approver_id: intOrNull(str(f, "approver_id")),
    device_code: device || null,
  }, { onConflict: "org_id,employee_id" });
  return error ? fail(error) : done("Saved.");
}

// ------------------------------------------------------------ gate codes
export async function addQrPoint(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org, isAdmin } = await getCtx();
  if (!isAdmin) return { error: "Only the HR office can add QR codes." };
  const name = str(f, "name");
  if (!name || name.length > 80) return { error: "Add a name, for example Main gate." };
  const { error } = await db.from("qr_point").insert({ org_id: org.id, name });
  return error ? fail(error) : done("QR code added.");
}

export async function toggleQrPoint(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org, isAdmin } = await getCtx();
  if (!isAdmin) return { error: "Only the HR office can change QR codes." };
  const id = intOrNull(str(f, "id"));
  if (!id) return { error: "Not found." };
  const { error } = await db.from("qr_point").update({ active: str(f, "active") === "1" }).eq("org_id", org.id).eq("id", id);
  return error ? fail(error) : done("Saved.");
}

// ------------------------------------------------------------ device file import (called from the import screen)
export async function startImport(file: string, label: string, mapping: Record<string, string>): Promise<{ id?: number; error?: string }> {
  const { db, org } = await getCtx();
  const { data, error } = await db.rpc("start_import", { p_org: org.id, p_file: file.slice(0, 200), p_label: label.slice(0, 80), p_mapping: mapping });
  return error ? { error: fr(error.message) } : { id: data as number };
}

export async function importChunk(importId: number, rows: { code: string; at: string }[]): Promise<{ rows?: number; matched?: number; added?: number; unknown?: string[]; error?: string }> {
  const { db, org } = await getCtx();
  if (!Array.isArray(rows) || rows.length > 1000) return { error: "Too many rows in one go." };
  const { data, error } = await db.rpc("import_punches", { p_org: org.id, p_import: importId, p_rows: rows });
  if (error) return { error: fr(error.message) };
  const j = data as { rows: number; matched: number; new: number; unmatched_codes: string[] };
  return { rows: j.rows, matched: j.matched, added: j.new, unknown: j.unmatched_codes };
}

// One step of finishing a file: works out the next few days. The screen calls this until done.
export async function finishImportStep(importId: number): Promise<{ done?: boolean; rows?: number; daysDone?: number; daysTotal?: number; error?: string }> {
  const { db, org } = await getCtx();
  const { data, error } = await loose(db).rpc("finish_import_step", { p_org: org.id, p_import: importId });
  if (error) return { error: fr(error.message) };
  const j = data as { done: boolean; rows: number; days_done: number; days_total: number };
  if (j.done) revalidatePath("/", "layout");
  return { done: j.done, rows: j.rows, daysDone: j.days_done, daysTotal: j.days_total };
}

// ------------------------------------------------------------ leave rules
export async function saveLeaveType(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org, isAdmin } = await getCtx();
  if (!isAdmin) return { error: "Only the HR office can change leave types." };
  const id = intOrNull(str(f, "id"));
  const code = str(f, "code").toUpperCase();
  const name = str(f, "name");
  const quota = Number(str(f, "annual_quota") || "0");
  const paid = f.get("is_paid") === "on";
  const accrual = str(f, "accrual") || "yearly";
  const perDays = intOrNull(str(f, "accrual_per_days"));
  const perAmount = numOrNull(str(f, "accrual_days"));
  const cap = numOrNull(str(f, "carry_forward_cap"));
  const carry = f.get("carry_forward") === "on";
  const gender = str(f, "only_gender");
  const applies = str(f, "applies_to") || "all";
  const startMonth = intOrNull(str(f, "cycle_start_month") || "1") ?? 1;
  if (!/^[A-Z][A-Z0-9]{0,9}$/.test(code)) return { error: "Use a short code of letters and digits, for example ML." };
  if (!name) return { error: "Add a name." };
  if (!Number.isFinite(quota) || quota < 0 || quota > 366 || Math.round(quota * 4) !== quota * 4) return { error: "Days per year must be 0 to 366." };
  if (!["yearly", "monthly", "per_days_worked"].includes(accrual)) return { error: "Choose how the days are given." };
  if (accrual === "per_days_worked" && (!perDays || !perAmount || perAmount <= 0)) return { error: "Say how many days of work earn how many days of leave." };
  if (!["", "female", "male"].includes(gender) || !["all", "vacation", "non_vacation"].includes(applies)) return { error: "Check who the leave applies to." };
  if (startMonth < 1 || startMonth > 12) return { error: "Choose the month the leave year starts." };
  if (cap !== null && (cap < 0 || cap > 366)) return { error: "The carry-forward limit must be 0 to 366 days." };
  const expiry = intOrNull(str(f, "comp_off_expiry_days"));
  if (expiry !== null && (expiry < 1 || expiry > 730)) return { error: "Day off for extra work can last 1 to 730 days. Leave it empty if it never ends." };
  const employment = f.getAll("only_employment").map(String).filter(Boolean);
  const row = {
    code, name, annual_quota: quota, is_paid: paid, allow_negative: f.get("allow_negative") === "on" || !paid,
    accrual, accrual_per_days: accrual === "per_days_worked" ? perDays : null, accrual_days: accrual === "per_days_worked" ? perAmount : null,
    carry_forward: carry, carry_forward_cap: carry ? cap : null, encashable: f.get("encashable") === "on",
    half_day_allowed: f.get("half_day_allowed") === "on", sandwich_rule: f.get("sandwich_rule") === "on",
    only_gender: gender || null, only_employment: employment.length ? employment : null, applies_to: applies,
    is_comp_off: f.get("is_comp_off") === "on", cycle_start_month: startMonth,
    comp_off_expiry_days: f.get("is_comp_off") === "on" ? expiry : null, prorate_joiners: f.get("prorate_joiners") === "on",
  };
  const lt = loose(db).from("leave_type");
  const { error } = id
    ? await lt.update(row).eq("org_id", org.id).eq("id", id)
    : await lt.insert({ org_id: org.id, ...row });
  return error ? fail(error) : done(id ? "Leave type saved." : "Leave type added.");
}

export async function runAccrual(): Promise<ActionResult> {
  const { db, org, isAdmin } = await getCtx();
  if (!isAdmin) return { error: "Only the HR office can add earned leave." };
  const { data, error } = await db.rpc("run_accrual", { p_org: org.id });
  if (error) return fail(error);
  return done(data ? `Credited ${data} entr${data === 1 ? "y" : "ies"}.` : "Everyone is up to date.");
}

export async function expireCompOff(): Promise<ActionResult> {
  const { db, org, isAdmin } = await getCtx();
  if (!isAdmin) return { error: "Only the HR office can expire day off for extra work." };
  const { data, error } = await loose(db).rpc("expire_comp_off", { p_org: org.id });
  if (error) return fail(error);
  return done(data ? `${data} old comp-off day${data === 1 ? "" : "s"} taken off.` : "No day off for extra work is too old.");
}

export async function closeLeaveYear(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org, isAdmin } = await getCtx();
  if (!isAdmin) return { error: "Only the HR office can close a leave year." };
  const year = intOrNull(str(f, "year"));
  if (!year) return { error: "Choose the year to close." };
  const { data, error } = await db.rpc("close_year", { p_org: org.id, p_year: year });
  if (error) return fail(error);
  return done(data ? `Year closed for ${data} balance${data === 1 ? "" : "s"}.` : "Nothing to close. Either it is done, or the leave year has not ended.");
}

export async function encashLeave(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org, isAdmin } = await getCtx();
  if (!isAdmin) return { error: "Only the HR office can encash leave." };
  const employee = intOrNull(str(f, "employee_id"));
  const type = intOrNull(str(f, "leave_type_id"));
  const year = intOrNull(str(f, "year"));
  const days = Number(str(f, "days"));
  if (!employee || !type || !year) return { error: "Choose the person, leave type and year." };
  const { error } = await db.rpc("encash_leave", { p_org: org.id, p_employee: employee, p_type: type, p_year: year, p_days: days, p_note: str(f, "note") || undefined });
  return error ? fail(error) : done("Saved. It is paid with the next salary.");
}

// ------------------------------------------------------------ holiday calendars
export async function addCalendar(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org, isAdmin } = await getCtx();
  if (!isAdmin) return { error: "Only the HR office can change holidays." };
  const name = str(f, "name");
  if (!name || name.length > 80) return { error: "Add a name for the calendar." };
  const { count } = await db.from("holiday_calendar").select("id", { count: "exact", head: true }).eq("org_id", org.id).eq("is_default", true);
  const { error } = await db.from("holiday_calendar").insert({ org_id: org.id, name, location_id: intOrNull(str(f, "location_id")), is_default: !count });
  return error ? fail(error) : done("Calendar added.");
}

export async function removeCalendar(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org, isAdmin } = await getCtx();
  if (!isAdmin) return { error: "Only the HR office can change holidays." };
  const id = intOrNull(str(f, "id"));
  if (!id) return { error: "Not found." };
  const { error } = await db.from("holiday_calendar").delete().eq("org_id", org.id).eq("id", id).eq("is_default", false);
  return error ? fail(error) : done("Calendar removed with its holidays. People on it use the default calendar.");
}

export async function addCalendarHolidays(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org, isAdmin } = await getCtx();
  if (!isAdmin) return { error: "Only the HR office can change holidays." };
  let calendar = intOrNull(str(f, "calendar_id"));
  if (!calendar && str(f, "calendar_id") === "default") {
    // A new organisation has no calendar yet: make the default one.
    const found = await db.from("holiday_calendar").select("id").eq("org_id", org.id).eq("is_default", true).maybeSingle();
    calendar = found.data?.id ?? (await db.from("holiday_calendar").insert({ org_id: org.id, name: "Default", is_default: true }).select("id").single()).data?.id ?? null;
  }
  if (!calendar) return { error: "Choose a calendar." };
  // One holiday per line: "2026-08-15 Independence Day". A line that does not fit stops the save.
  const lines = str(f, "lines").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return { error: "Add at least one holiday." };
  if (lines.length > 100) return { error: "Add up to 100 holidays at a time." };
  const rows: { org_id: string; calendar_id: number; day: string; name: string }[] = [];
  for (const l of lines) {
    const m = /^(\d{4}-\d{2}-\d{2})[\s,:-]+(.{1,120})$/.exec(l);
    if (!m || !isDay(m[1])) return { error: `Could not read "${l.slice(0, 40)}". Write each as 2026-08-15 Independence Day.` };
    rows.push({ org_id: org.id, calendar_id: calendar, day: m[1], name: m[2].trim() });
  }
  const { error } = await db.from("holiday").upsert(rows, { onConflict: "calendar_id,day" });
  return error ? fail(error) : done(`${rows.length} holiday${rows.length === 1 ? "" : "s"} saved.`);
}

export async function removeCalendarHoliday(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org, isAdmin } = await getCtx();
  if (!isAdmin) return { error: "Only the HR office can change holidays." };
  const id = intOrNull(str(f, "id"));
  if (!id) return { error: "Not found." };
  const { error } = await db.from("holiday").delete().eq("org_id", org.id).eq("id", id);
  return error ? fail(error) : done("Removed.");
}
