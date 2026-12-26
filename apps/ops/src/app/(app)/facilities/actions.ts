"use server";
import { actor, done, dbError, str, isDay, intOrNull } from "@/lib/act";
import { FACILITY_KINDS, EQUIPMENT, istIso, isHm } from "@/lib/facilities/labels";
import type { ActionResult } from "@/components/action-form";

// Rooms and halls, and their bookings (0320). Row rules and the database functions decide who may do what:
// zone heads keep the register; zone staff book for others and approve; nobody approves their own booking.

export async function saveFacility(_: ActionResult, f: FormData): Promise<ActionResult> {
  const a = await actor();
  const id = intOrNull(str(f, "id"));
  const name = str(f, "name");
  if (!name || name.length > 120) return { error: "Give the room a name of up to 120 letters." };
  const kind = str(f, "kind");
  const equipment = kind === EQUIPMENT[0];
  if (!equipment && !FACILITY_KINDS.some(([k]) => k === kind)) return { error: "Choose what kind of room it is." };
  const unit = intOrNull(str(f, "zone"));
  if (!unit) return { error: "Choose the zone it belongs to." };
  const cap = str(f, "capacity");
  if (cap && !/^\d{1,6}$/.test(cap)) return { error: "Capacity is a number of people." };
  const from = str(f, "open_from"), to = str(f, "open_to");
  if ((from || to) && !(isHm(from) && isHm(to) && to > from)) return { error: "Give both opening times, the closing one later." };
  const row = {
    is_equipment: equipment, open_from: from || null, open_to: to || null,
    zone_unit_id: unit, name, kind: equipment ? "other" : kind, code: str(f, "code").slice(0, 30) || null, building: str(f, "building").slice(0, 120) || null,
    floor: str(f, "floor").slice(0, 30) || null, capacity: cap ? Number(cap) : null, features: str(f, "features").slice(0, 500) || null,
    bookable: f.get("bookable") === "on", needs_approval: f.get("needs_approval") === "on", active: str(f, "active") !== "off",
  };
  const q = id ? a.ldb.schema("ops").from("facility").update(row).eq("id", id) : a.ldb.schema("ops").from("facility").insert(row);
  const { error } = await q;
  if (error) return { error: /duplicate|unique/i.test(error.message ?? "") ? "A room with that name is already in the register." : dbError(error) };
  return id ? done("Saved.") : { ...done("Room added."), go: "/facilities" };
}

export async function importExamRooms(_: ActionResult, f: FormData): Promise<ActionResult> {
  const a = await actor();
  const unit = intOrNull(str(f, "zone"));
  if (!unit) return { error: "Choose the zone." };
  const { data, error } = await a.ldb.rpc("fac_import_exam_rooms", { p_unit: unit });
  if (error) return { error: dbError(error) };
  return done(data ? `${data} exam room${data === 1 ? "" : "s"} added.` : "No new exam rooms to add.");
}

export async function bookFor(_: ActionResult, f: FormData): Promise<ActionResult> {
  const a = await actor();
  const fac = intOrNull(str(f, "facility"));
  const day = str(f, "day"), from = str(f, "from"), to = str(f, "to");
  if (!fac) return { error: "Choose a room or hall." };
  if (!isDay(day) || !isHm(from) || !isHm(to)) return { error: "Choose the day and times." };
  if (to <= from) return { error: "The end must be after the start." };
  const rep = str(f, "weeks") || "0";
  const monthly = /^m\d{1,2}$/.test(rep);
  const weeks = monthly ? 0 : Number(rep);
  const months = monthly ? Number(rep.slice(1)) : 0;
  const people = intOrNull(str(f, "people"));
  const common = { p_facility: fac, p_starts: istIso(day, from), p_ends: istIso(day, to), p_purpose: str(f, "purpose").slice(0, 300), p_attendees: people, p_for_staff: intOrNull(str(f, "for")) };
  // 0424: monthly repeats through opsg_book_facility_monthly (same rules, one series)
  const { data, error } = monthly
    ? await a.ldb.rpc("opsg_book_facility_monthly", { ...common, p_repeat_months: months >= 1 && months <= 12 ? months : 0 })
    : await a.ldb.rpc("book_facility", { ...common, p_repeat_weeks: Number.isInteger(weeks) && weeks >= 0 && weeks <= 26 ? weeks : 0 });
  if (error) return { error: dbError(error) };
  const d = (data ?? {}) as { status?: string; count?: number };
  return done(`${d.status === "requested" ? "Requested" : "Booked"}${(d.count ?? 1) > 1 ? ` (${d.count} ${monthly ? "months" : "weeks"})` : ""}.`);
}

export async function decideBooking(_: ActionResult, f: FormData): Promise<ActionResult> {
  const a = await actor();
  const id = intOrNull(str(f, "id"));
  const approve = str(f, "decision") === "approve";
  const note = str(f, "note").slice(0, 300);
  if (!id) return { error: "Not found." };
  if (!approve && note.length < 3) return { error: "Say why it is declined (the teacher sees this)." };
  const { data, error } = await a.ldb.rpc("decide_booking", { p_booking: id, p_approve: approve, p_note: note || null, p_series: str(f, "series") === "on" });
  if (error) return { error: dbError(error) };
  return done(`${approve ? "Approved" : "Declined"}${Number(data) > 1 ? ` (${data} dates)` : ""}; they are told.`);
}

export async function cancelBookingOps(_: ActionResult, f: FormData): Promise<ActionResult> {
  const a = await actor();
  const id = intOrNull(str(f, "id"));
  if (!id) return { error: "Not found." };
  const { data, error } = await a.ldb.rpc("cancel_booking", { p_booking: id, p_series: str(f, "series") === "on" });
  if (error) return { error: dbError(error) };
  return done(`Cancelled${Number(data) > 1 ? ` (${data} dates)` : ""}.`);
}

// equipment (1129): given out and taken back, with a note
export async function moveEquipment(_: ActionResult, f: FormData): Promise<ActionResult> {
  const a = await actor();
  const id = intOrNull(str(f, "id"));
  const step = str(f, "step");
  if (!id || (step !== "issue" && step !== "return")) return { error: "Not found." };
  const { error } = await a.ldb.rpc(step === "issue" ? "ops_booking_issue" : "ops_booking_return", { p_id: id, p_note: str(f, "note").slice(0, 300) || null });
  if (error) return { error: dbError(error) };
  return done(step === "issue" ? "Given out." : "Taken back.");
}

// a short message on a booking (1138): the person who asked and the facilities desk
export async function messageBooking(_: ActionResult, f: FormData): Promise<ActionResult> {
  const a = await actor();
  const id = intOrNull(str(f, "id"));
  const body = str(f, "body").slice(0, 600);
  if (!id || !body) return { error: "Write the message first." };
  const { error } = await a.ldb.rpc("ops_booking_message_add", { p_booking: id, p_body: body });
  if (error) return { error: dbError(error) };
  return done("Sent.");
}
