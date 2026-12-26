"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

// Facilities (0320): book a room or hall, report a problem. The database functions decide who may do what
// (a teacher books for themselves and never approves; a student reports only for their own hostel room).
type R = { ok: true; message?: string } | { ok: false; error: string };
const clean = (e: { message: string; code?: string } | null, f: string) =>
  e && (e.code === "P0001" || (e.message.length < 160 && !/violates|function|relation|column|permission/.test(e.message)))
    ? e.message
    : `${f} Try again; if it keeps failing, ask your office (see Who to contact).`;
const PATH = "/dashboard/facilities";

async function rpc(name: string, args: Record<string, unknown>, ok: string, fail: string): Promise<R & { data?: unknown }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc(name as never, args as never);
  if (error) return { ok: false, error: clean(error, fail) };
  revalidatePath(PATH);
  return { ok: true, message: ok, data };
}

const isId = (n: number) => Number.isInteger(n) && n > 0;
const isIso = (s: string) => typeof s === "string" && !Number.isNaN(Date.parse(s));

export async function bookRoom(facilityId: number, startsIso: string, endsIso: string, purpose: string, repeatWeeks: number, attendees: number | null): Promise<R> {
  if (!isId(facilityId)) return { ok: false, error: "Choose a room or hall." };
  if (!isIso(startsIso) || !isIso(endsIso)) return { ok: false, error: "Choose the date and times." };
  const weeks = Number.isInteger(repeatWeeks) && repeatWeeks >= 0 && repeatWeeks <= 26 ? repeatWeeks : 0;
  const r = await rpc("book_facility", {
    p_facility: facilityId, p_starts: startsIso, p_ends: endsIso, p_purpose: String(purpose ?? "").slice(0, 300),
    p_repeat_weeks: weeks, p_attendees: attendees && attendees > 0 ? Math.floor(attendees) : null,
  }, "", "Could not book.");
  if (!r.ok) return r;
  const d = (r.data ?? {}) as { status?: string; count?: number };
  const many = (d.count ?? 1) > 1 ? ` (${d.count} weeks)` : "";
  return { ok: true, message: d.status === "requested" ? `Sent to the facilities desk for approval${many}. You will be told.` : `Booked${many}.` };
}

export const cancelBooking = async (id: number, series: boolean): Promise<R> =>
  isId(id) ? rpc("cancel_booking", { p_booking: id, p_series: series }, series ? "Cancelled this and the later dates." : "Cancelled.", "Could not cancel.") : { ok: false, error: "Not found." };

const CATS = ["electrical", "plumbing", "carpentry", "civil", "cleaning", "it", "ac", "furniture", "pest", "security", "other"];
const PRIOS = ["low", "normal", "high", "urgent"];

// returns the new request's id, so the form can add the photo to it (src/app/api/facilities/photo)
export async function reportProblem(f: { title: string; category: string; priority: string; description: string; facilityId: number | null; hostelRoomId: number | null; location: string }): Promise<R & { id?: number }> {
  if (!CATS.includes(f.category)) return { ok: false, error: "Choose what kind of problem it is." };
  if (!PRIOS.includes(f.priority)) return { ok: false, error: "Choose how urgent it is." };
  const r = await rpc("raise_maintenance", {
    p_title: String(f.title ?? "").slice(0, 160), p_category: f.category, p_priority: f.priority,
    p_description: String(f.description ?? "").slice(0, 2000) || null,
    p_facility: f.facilityId && isId(f.facilityId) ? f.facilityId : null,
    p_hostel_room: f.hostelRoomId && isId(f.hostelRoomId) ? f.hostelRoomId : null,
    p_location: String(f.location ?? "").slice(0, 200) || null,
  }, "Reported. The facilities team is told; you can follow it here.", "Could not report the problem.");
  return r.ok ? { ok: true, message: r.message, id: Number(r.data) || undefined } : r;
}

export async function requestStep(id: number, action: "close" | "reopen" | "withdraw", note: string): Promise<R> {
  if (!isId(id) || !["close", "reopen", "withdraw"].includes(action)) return { ok: false, error: "Not found." };
  if (action === "reopen" && String(note ?? "").trim().length < 3) return { ok: false, error: "Say what is still wrong." };
  return rpc("close_maintenance", { p_request: id, p_action: action, p_note: String(note ?? "").slice(0, 1000) || null },
    action === "close" ? "Thanks; closed." : action === "reopen" ? "Reopened; the facilities team is told." : "Withdrawn.", "Could not save.");
}

// a short message on one's own booking (1138)
export async function sendBookingMessage(id: number, body: string): Promise<R> {
  const text = String(body ?? "").trim().slice(0, 600);
  if (!isId(id) || !text) return { ok: false, error: "Write the message first." };
  return rpc("ops_booking_message_add", { p_booking: id, p_body: text }, "Sent.", "Could not send.");
}
