"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

// Sign-up for an event of the calendar (1112). The database takes the person from the session and decides who may do what.
type Res = { ok: true; message?: string } | { ok: false; error: string };
type Mine = { reg: number | null; came?: boolean | null; said?: boolean };
/** The sign-up of one event as the signed-in person sees it. `people`: self or children who may join; `parent`: the parent themself. */
export type SignUp = { place: string | null; starts: string | null; ends: string | null; seats: number | null; taken: number | null; join_by: string | null; students: boolean; parents: boolean;
  open: boolean; is_open: boolean; over: boolean; begun: boolean; organiser: string | null; organiser_id: number | null; organiser_staff?: number | null; runs: boolean; keeper: boolean; people: (Mine & { student_id: number; name: string })[]; parent: Mine | null };
export type SignUps = Record<string, SignUp>;
export type SignUpInput = { place: string; starts: string; ends: string; seats: string; joinBy: string; students: boolean; parents: boolean; open: boolean; organiser: number | null };
export type Guest = { id: number; name: string; number: string | null; class_label: string | null; parent: string | null; gender: string | null; joined_at: string; came: boolean | null };
export type EventReport = { title: string; about: string | null; from: string; to: string; place: string | null; starts: string | null; ends: string | null; organiser: string | null; organiser_id?: number | null; guests: string | null; summary: string | null; seats: number | null;
  for: string | null; signed: number; came: number; parents_came: number; marked: number; answers: number; rating: number | null; /** 5 first */ ratings: number[]; comments: string[] };

async function call(fn: string, args: object, message: string): Promise<Res> {
  const { error } = await (await createClient()).rpc(fn as never, args as never);
  if (error) return { ok: false, error: error.code === "P0001" && error.message.length < 200 ? error.message : "Something went wrong. Try again." };
  revalidatePath("/dashboard/calendar", "layout");
  return { ok: true, message };
}

export async function saveSignUp(event: number, i: SignUpInput): Promise<Res> {
  const seats = i.seats.trim() ? Number(i.seats) : null;
  if (seats !== null && !Number.isInteger(seats)) return { ok: false, error: "Enter seats as a whole number. Leave it empty for no limit." };
  return call("event_sign_up_save", { p_event: event, p_place: i.place, p_starts: i.starts || null, p_ends: i.ends || null, p_seats: seats, p_join_by: i.joinBy || null, p_students: i.students, p_parents: i.parents, p_open: i.open, p_organiser: i.organiser }, "Saved");
}
export async function joinEvent(event: number, student: number | null, parent: boolean): Promise<Res> { return call("event_join", { p_event: event, p_student: student, p_parent: parent }, "Signed up"); }
export async function leaveEvent(guest: number): Promise<Res> { return call("event_leave", { p_guest: guest }, "Cancelled"); }
export async function sayEvent(guest: number, rating: number, comment: string): Promise<Res> { return call("event_say", { p_guest: guest, p_rating: rating, p_comment: comment || null }, "Thank you"); }
export async function markGuests(event: number, guests: number[], came: boolean | null): Promise<Res> { return call("event_mark", { p_event: event, p_guests: guests, p_came: came }, "Marked"); }
export async function saveEventReport(event: number, guests: string, summary: string): Promise<Res> { return call("event_report_save", { p_event: event, p_guests: guests, p_summary: summary }, "Saved"); }
