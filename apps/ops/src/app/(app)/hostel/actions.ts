"use server";
import { revalidatePath } from "next/cache";
import { getOpsCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { dbError, intOrNull, isDay, str } from "@/lib/act";
import type { ActionResult } from "@/components/action-form";
import { localToIso } from "@/lib/hostel/data";

// Hostel actions. Each calls one 0315 function in the person's own session; the database decides who may do what
// (hostel staff: the hostel; block staff: their block; viewers: nothing). Checks here only give clearer messages.

async function call(fn: string, args: Record<string, unknown>, ok: string, fail: string): Promise<ActionResult> {
  const ctx = await getOpsCtx();
  if (ctx.readOnly) return { error: "You can look here, but not change anything." };
  const { data, error } = await loose(ctx.db).rpc(fn, args);
  if (error) return { error: dbError(error, fail) };
  revalidatePath("/hostel", "layout");
  return { ok: typeof data === "number" && ok.includes("{n}") ? ok.replace("{n}", String(data)) : ok };
}
const id = (f: FormData, k: string) => intOrNull(str(f, k));

// ---------- rooms and beds
export async function saveRoom(_: ActionResult, f: FormData): Promise<ActionResult> {
  const beds = intOrNull(str(f, "beds")); const floor = str(f, "floor");
  if (!str(f, "name")) return { error: "Give the room a name or number." };
  if (!beds || beds < 1 || beds > 40) return { error: "A room has 1 to 40 beds." };
  if (floor && !/^-?\d{1,2}$/.test(floor)) return { error: "The floor is a number (0 for the ground floor)." };
  return call("ops_hostel_room_save", { p_id: id(f, "id"), p_hostel: id(f, "hostel"), p_name: str(f, "name"), p_beds: beds,
    p_floor: floor ? Number(floor) : null, p_block: id(f, "block") }, id(f, "id") ? "Room saved." : "Room added.", "Could not save the room.");
}
export async function removeRoom(_: ActionResult, f: FormData): Promise<ActionResult> {
  return call("ops_hostel_room_remove", { p_id: id(f, "id") }, "Room removed.", "Could not remove the room.");
}
export async function allot(_: ActionResult, f: FormData): Promise<ActionResult> {
  const from = str(f, "from");
  if (!id(f, "student")) return { error: "Choose the student." };
  if (from && !isDay(from)) return { error: "Give a valid start date." };
  const m = /^(\d+):(\d+)$/.exec(str(f, "roombed"));
  if (!m) return { error: "Choose a free bed." };
  return call("ops_hostel_allot", { p_room: Number(m[1]), p_bed: Number(m[2]), p_student: id(f, "student"), p_from: from || null }, "Bed given.", "Could not give the bed.");
}
export async function vacate(_: ActionResult, f: FormData): Promise<ActionResult> {
  const on = str(f, "on");
  if (on && !isDay(on)) return { error: "Give a valid date." };
  return call("ops_hostel_vacate", { p_allocation: id(f, "allocation"), p_on: on || null }, "Moved out.", "Could not move the student out.");
}
export async function moveBed(_: ActionResult, f: FormData): Promise<ActionResult> {
  const target = str(f, "target"); const m = /^(\d+):(\d+)$/.exec(target); const on = str(f, "on");
  if (!m) return { error: "Choose the new room and bed." };
  if (on && !isDay(on)) return { error: "Give a valid date." };
  return call("ops_hostel_move", { p_allocation: id(f, "allocation"), p_room: Number(m[1]), p_bed: Number(m[2]), p_on: on || null, p_request: id(f, "request") },
    "Moved to the new bed.", "Could not move the student.");
}
export async function setupHostel(_: ActionResult, f: FormData): Promise<ActionResult> {
  return call("ops_hostel_setup", { p_unit: id(f, "unit"), p_kind: str(f, "kind") }, "Hostel set up.", "Could not set up the hostel.");
}

// ---------- passes
export async function passStep(_: ActionResult, f: FormData): Promise<ActionResult> {
  const step = str(f, "step");
  const msg: Record<string, string> = { approve: "Approved; the family is told.", decline: "Declined; the family is told.", cancel: "Cancelled; the family is told.",
    left: "Marked out; the family is told.", back: "Marked back; the family is told." };
  if (!msg[step]) return { error: "Unknown step." };
  if ((step === "decline" || step === "cancel") && !str(f, "note")) return { error: "Say why." };
  return call("ops_hostel_pass_step", { p_id: id(f, "id"), p_step: step, p_note: str(f, "note") || null }, msg[step], "Could not save.");
}
// Many waiting passes approved together (0760): each one still goes through ops_hostel_pass_step, so the family of
// each is told as before; passes already decided are skipped.
export async function approvePasses(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ids = f.getAll("pass").map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0);
  if (!ids.length) return { error: "Tick the passes to approve." };
  const ctx = await getOpsCtx();
  if (ctx.readOnly) return { error: "You can look here, but not change anything." };
  const { data, error } = await loose(ctx.db).rpc("ops_hostel_pass_approve_many", { p_ids: ids.slice(0, 200) });
  if (error) return { error: dbError(error, "Could not approve the passes.") };
  revalidatePath("/hostel", "layout");
  const r = (data ?? {}) as { approved?: number; skipped?: number };
  return { ok: `${r.approved ?? 0} approved; each family is told.${r.skipped ? ` ${r.skipped} could not be approved (already decided, or not your hostel).` : ""}` };
}
export async function issuePass(_: ActionResult, f: FormData): Promise<ActionResult> {
  const out = localToIso(str(f, "out")); const back = localToIso(str(f, "back"));
  if (!id(f, "student")) return { error: "Choose the student." };
  if (!out || !back) return { error: "Give the leaving and return times." };
  return call("ops_hostel_pass_issue", { p_student: id(f, "student"), p_kind: str(f, "kind"), p_reason: str(f, "reason"), p_out: out, p_back: back },
    "Pass given; the family is told.", "Could not give the pass.");
}

// ---------- roll call
export async function markRoll(_: ActionResult, f: FormData): Promise<ActionResult> {
  const day = str(f, "day");
  if (!isDay(day)) return { error: "Choose the day." };
  const absent = f.getAll("absent").map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0);
  const r = await call("ops_hostel_mark_roll", { p_hostel: id(f, "hostel"), p_block: id(f, "block"), p_day: day, p_absent: absent },
    `Roll saved; ${absent.length} absent${absent.length ? " (their families are told)" : ""}.`, "Could not save the roll.");
  return r;
}

// ---------- desk
export async function checkin(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getOpsCtx();
  if (ctx.readOnly) return { error: "You can look here, but not change anything." };
  const kind = str(f, "kind");
  if (!["in", "out", "visitor_in", "visitor_out"].includes(kind)) return { error: "Choose in, out or visitor." };
  if ((kind === "in" || kind === "out") && !str(f, "code") && !id(f, "student")) return { error: "Scan the ID card or type the admission number." };
  const phone = str(f, "phone");
  if (phone && !/^[0-9+ -]{6,16}$/.test(phone)) return { error: "Give a phone number of 6 to 16 digits." };
  const { data, error } = await loose(ctx.db).rpc("ops_hostel_checkin", {
    p_hostel: id(f, "hostel"), p_kind: kind, p_code: str(f, "code") || null, p_student: id(f, "student"), p_note: str(f, "note") || null,
    p_visitor_name: str(f, "visitor") || null, p_visitor_relation: str(f, "relation") || null, p_visitor_phone: phone || null,
  });
  if (error) return { error: dbError(error, "Could not write it down.") };
  const r = (data ?? [])[0];
  revalidatePath("/hostel", "layout");
  if (!r?.ok) return { error: r?.message ?? "Not written down." };
  return { ok: `${r.student_name ? r.student_name + ": " : ""}${r.message}` };
}

// ---------- complaints
export async function raiseComplaint(_: ActionResult, f: FormData): Promise<ActionResult> {
  if (!id(f, "student") && !id(f, "room")) return { error: "Choose the student or the room." };
  if (str(f, "title").length < 3) return { error: "Give a short title." };
  return call("ops_hostel_complaint_raise", { p_kind: str(f, "kind") || "complaint", p_category: str(f, "category") || "other", p_title: str(f, "title"),
    p_detail: str(f, "detail") || null, p_student: id(f, "student"), p_room: id(f, "student") ? null : id(f, "room") }, "Written down.", "Could not save.");
}
export async function complaintStep(_: ActionResult, f: FormData): Promise<ActionResult> {
  const step = str(f, "step");
  if (step === "resolve" && !str(f, "note")) return { error: "Say what was done." };
  if (step === "assign" && !id(f, "staff")) return { error: "Choose who will handle it." };
  return call("ops_hostel_complaint_step", { p_id: id(f, "id"), p_step: step, p_note: str(f, "note") || null, p_staff: id(f, "staff") },
    step === "assign" ? "Assigned; they are told." : step === "resolve" ? "Resolved." : "Saved.", "Could not save.");
}

export async function setParentGate(_: ActionResult, f: FormData): Promise<ActionResult> {
  return call("ops_hostel_parent_gate", { p_hostel: id(f, "hostel"), p_mode: str(f, "mode") }, "Saved.", "Not saved. Try again.");
}
