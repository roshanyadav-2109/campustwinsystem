"use server";
import { revalidatePath } from "next/cache";
import { getOpsCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { dbError, intOrNull, isDay, numOrNull, str } from "@/lib/act";
import type { ActionResult } from "@/components/action-form";

// Hostel booking (0909). Each action calls one database function in the person's own session; the database decides who may do
// what (the hostel head or office: windows and room types; hostel staff: allotment in their hostels). Checks here only give clearer messages.
async function call(fn: string, args: Record<string, unknown>, ok: string | ((d: unknown) => string), fail: string, go?: (d: unknown) => string): Promise<ActionResult> {
  const ctx = await getOpsCtx();
  if (ctx.readOnly) return { error: "You can look here, but not change anything." };
  const { data, error } = await loose(ctx.db).rpc(fn, args);
  if (error) return { error: dbError(error, fail) };
  revalidatePath("/hostel/booking", "layout");
  return { ok: typeof ok === "function" ? ok(data) : ok, ...(go ? { go: go(data) } : {}) };
}
const id = (f: FormData, k: string) => intOrNull(str(f, k));
// a date and time typed in India time (datetime-local) as an ISO time
const istTime = (v: string) => (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v) ? `${v}:00+05:30` : null);

export async function switchBooking(_: ActionResult, f: FormData): Promise<ActionResult> {
  const on = str(f, "on") === "yes";
  return call("ops_hostel_booking_switch", { p_on: on }, on ? "Hostel booking is on." : "Hostel booking is off.", "Could not save.");
}

export async function saveWindow(_: ActionResult, f: FormData): Promise<ActionResult> {
  const opens = istTime(str(f, "opens")); const closes = istTime(str(f, "closes"));
  if (str(f, "name").length < 2) return { error: "Give the booking a name." };
  if (!opens || !closes) return { error: "Give when booking opens and closes." };
  if (closes <= opens) return { error: "Booking must close after it opens." };
  const checkIn = str(f, "check_in");
  if (checkIn && !isDay(checkIn)) return { error: "Give the check-in day." };
  const fee = numOrNull(str(f, "booking_fee")) ?? 0;
  if (fee < 0) return { error: "Give the booking fee in rupees (0 for none)." };
  const years = str(f, "years").split(/[\s,]+/).filter(Boolean).map(Number);
  if (years.some((y) => !Number.isInteger(y) || y < 1 || y > 12)) return { error: "Years are numbers such as 1, 2." };
  const existing = id(f, "id");
  return call("ops_hostel_booking_window_save", {
    p_id: existing, p_name: str(f, "name"), p_opens: opens, p_closes: closes, p_check_in: checkIn || null, p_max_choices: id(f, "max_choices") ?? 3,
    p_roommates: str(f, "roommates") === "on", p_allot_by: str(f, "allot_by") === "merit" ? "merit" : "first_come", p_booking_fee: fee,
    p_pay_first: str(f, "pay_first") === "on", p_years: years, p_genders: f.getAll("genders").map(String), p_programmes: f.getAll("programmes").map(Number).filter((n) => n > 0),
    p_note: str(f, "note") || null,
  }, "Booking saved.", "Could not save the booking.", existing ? undefined : (d) => `/hostel/booking/${d}`);
}

export async function windowStep(_: ActionResult, f: FormData): Promise<ActionResult> {
  const step = str(f, "step");
  const words: Record<string, string> = { open: "Booking is open to students.", close: "Closed to new applications.", done: "Booking finished.", delete: "Deleted." };
  return call("ops_hostel_booking_window_step", { p_id: id(f, "id"), p_step: step }, words[step] ?? "Saved.", "Could not do that.", step === "delete" ? () => "/hostel/booking" : undefined);
}

export async function saveOption(_: ActionResult, f: FormData): Promise<ActionResult> {
  return call("ops_hostel_booking_option_save", { p_id: id(f, "id"), p_window: id(f, "window"), p_hostel: id(f, "hostel"), p_sharing: id(f, "sharing"),
    p_label: str(f, "label"), p_fee: numOrNull(str(f, "fee")) ?? 0, p_seats: id(f, "seats") }, "Room type saved.", "Could not save the room type.");
}
export async function removeOption(_: ActionResult, f: FormData): Promise<ActionResult> {
  return call("ops_hostel_booking_option_remove", { p_id: id(f, "id") }, "Removed.", "Could not remove.");
}

export async function autoAllot(_: ActionResult, f: FormData): Promise<ActionResult> {
  return call("ops_hostel_booking_auto", { p_window: id(f, "window") }, (d) => {
    const r = (d ?? {}) as { allotted?: number; waitlisted?: number; left?: number };
    return `${r.allotted ?? 0} rooms offered, ${r.waitlisted ?? 0} put on the waiting list.${r.left ? ` ${r.left} left: run again.` : ""}`;
  }, "Could not allot.");
}
export async function confirmRooms(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getOpsCtx();
  if (ctx.readOnly) return { error: "You can look here, but not change anything." };
  const { data, error } = await loose(ctx.db).rpc("ops_hostel_booking_confirm", { p_window: id(f, "window"), p_app: id(f, "app") });
  if (error) return { error: dbError(error, "Could not confirm.") };
  revalidatePath("/hostel/booking", "layout");
  const r = (data ?? {}) as { confirmed?: number; failed?: { student: string; error: string }[] };
  const failed = r.failed ?? [];
  if (failed.length) return { error: `${r.confirmed ?? 0} confirmed. Not confirmed: ${failed.slice(0, 5).map((x) => `${x.student} (${x.error})`).join("; ")}${failed.length > 5 ? "..." : ""}` };
  return { ok: `${r.confirmed ?? 0} rooms confirmed; students are told and the hostel fee is billed.` };
}
export async function placeApp(_: ActionResult, f: FormData): Promise<ActionResult> {
  const [room, bed] = str(f, "bed").split(":").map(Number);
  if (!room || !bed) return { error: "Choose a bed." };
  return call("ops_hostel_booking_place", { p_app: id(f, "app"), p_room: room, p_bed: bed }, "Room offered.", "Could not place.");
}
export async function decideApp(_: ActionResult, f: FormData): Promise<ActionResult> {
  if (str(f, "reason").length < 3) return { error: "Give the reason the student will see." };
  const step = str(f, "step") === "waitlist" ? "waitlist" : "reject";
  return call("ops_hostel_booking_decide", { p_app: id(f, "app"), p_step: step, p_reason: str(f, "reason") },
    step === "reject" ? "Rejected; the student is told." : "Put on the waiting list; the student is told.", "Could not save.");
}
export async function checkIn(_: ActionResult, f: FormData): Promise<ActionResult> {
  return call("ops_hostel_booking_checkin", { p_app: id(f, "app") }, "Checked in.", "Could not check in.");
}
export async function saveMerit(_: ActionResult, f: FormData): Promise<ActionResult> {
  const students: number[] = []; const scores: (number | null)[] = [];
  for (const [k, v] of f.entries()) {
    const m = /^merit_(\d+)$/.exec(k);
    if (!m) continue;
    const t = String(v).trim();
    if (t && (Number.isNaN(Number(t)) || Number(t) < 0)) return { error: "Scores are numbers of 0 or more." };
    students.push(Number(m[1])); scores.push(t ? Number(t) : null);
  }
  return call("ops_hostel_booking_merit", { p_window: id(f, "window"), p_students: students, p_scores: scores }, (n) => `${n} scores saved.`, "Could not save the scores.");
}
