"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

// Students and families on the Hostel page (Eternity Operations 0315/0316): skip a mess meal, ask for sick meals,
// raise a hostel complaint or a room-change request. The database functions check the student is theirs.
type R = { ok: true; message?: string } | { ok: false; error: string };
const clean = (e: { message: string; code?: string } | null, f: string) =>
  e && (e.code === "P0001" || (e.message.length < 160 && !/violates|function|relation|column|permission/.test(e.message)))
    ? e.message
    : `${f} Try again; if it keeps failing, ask the warden or your office (see Who to contact).`;
const PATH = "/dashboard/hostel";
const isId = (n: number) => Number.isInteger(n) && n > 0;
const isDay = (s: string) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
const MEALS = ["breakfast", "lunch", "snacks", "dinner"];

async function rpc(name: string, args: Record<string, unknown>, ok: string, fail: string): Promise<R> {
  const supabase = await createClient();
  const { error } = await supabase.rpc(name as never, args as never);
  if (error) return { ok: false, error: clean(error, fail) };
  revalidatePath(PATH);
  return { ok: true, message: ok };
}

export async function skipMeal(studentId: number, day: string, meal: string, skip: boolean): Promise<R> {
  if (!isId(studentId) || !isDay(day) || !MEALS.includes(meal)) return { ok: false, error: "Choose the day and the meal." };
  return rpc("mess_skip_meal", { p_student: studentId, p_day: day, p_meal: meal, p_skip: skip },
    skip ? "Meal skipped." : "Skip undone.", "Could not change the meal.");
}

export async function askSickMeals(studentId: number, from: string, to: string, meals: number, service: string): Promise<R> {
  if (!isId(studentId) || !isDay(from) || !isDay(to)) return { ok: false, error: "Choose the days." };
  if (!Number.isInteger(meals) || meals < 1 || meals > 15) return { ok: false, error: "Choose the meals." };
  if (!["room_delivery", "light_diet", "both"].includes(service)) return { ok: false, error: "Choose what is needed." };
  return rpc("ops_mess_sick_request", { p_student: studentId, p_from: from, p_to: to, p_meals: meals, p_service: service },
    "Sent to the mess. You can follow it here.", "Could not send the request.");
}

export const cancelSickMeals = async (id: number): Promise<R> =>
  isId(id) ? rpc("ops_mess_sick_step", { p_id: id, p_step: "cancel" }, "Cancelled.", "Could not cancel.") : { ok: false, error: "Not found." };

const CATS = ["room", "electrical", "plumbing", "cleaning", "furniture", "internet", "water", "security", "mess", "roommate", "noise", "other"];
export async function raiseComplaint(studentId: number, kind: string, category: string, title: string, detail: string): Promise<R> {
  if (!isId(studentId)) return { ok: false, error: "Choose the student." };
  if (!["complaint", "room_change"].includes(kind)) return { ok: false, error: "Choose a complaint or a room change." };
  if (!CATS.includes(category)) return { ok: false, error: "Choose what it is about." };
  if (String(title ?? "").trim().length < 3) return { ok: false, error: "Give a short title." };
  return rpc("ops_hostel_complaint_raise", {
    p_kind: kind, p_category: category, p_title: String(title).trim().slice(0, 120), p_detail: String(detail ?? "").trim().slice(0, 1000) || null,
    p_student: studentId, p_room: null,
  }, kind === "room_change" ? "Room change asked. The warden is told." : "Complaint sent to the warden.", "Could not send it.");
}
