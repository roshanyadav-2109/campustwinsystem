"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import type { Club, Picker, Post, Register, Report } from "@/components/clubs/types";

// Clubs (1147). The database takes the person from the session and decides who may do what.
type R = { ok: true; message: string; id?: number } | { ok: false; error: string };
const said = (e: { message: string; code?: string }) => (e.code === "P0001" && e.message.length < 200 ? e.message : "That did not work. Try again.");
async function call(fn: string, args: object, message: string): Promise<R> {
  const { data, error } = await (await createClient()).rpc(fn as never, args as never);
  if (error) return { ok: false, error: said(error) };
  revalidatePath("/dashboard/clubs");
  return { ok: true, message, id: typeof data === "number" ? data : undefined };
}

export async function addClub(name: string, about: string, teachers: number[]): Promise<R> { return call("club_add", { p_name: name, p_about: about, p_teachers: teachers }, "Club added"); }
export async function saveTeachers(club: number, teachers: number[]): Promise<R> { return call("club_teachers_save", { p_club: club, p_teachers: teachers }, "Saved"); }
export async function closeClub(club: number): Promise<R> { return call("club_close", { p_club: club }, "Club closed"); }
export type ClubInput = { name: string; about: string; meets: string; open: boolean; seats: string; classes: number[]; programmes: number[]; years: number[] };
export async function saveClub(club: number, i: ClubInput): Promise<R> {
  const seats = i.seats.trim() ? Number(i.seats) : null;
  if (seats !== null && !Number.isInteger(seats)) return { ok: false, error: "Enter seats as a whole number. Leave it empty for no limit." };
  return call("club_save", { p_club: club, p_name: i.name, p_about: i.about, p_meets: i.meets, p_open: i.open, p_seats: seats, p_classes: i.classes, p_programmes: i.programmes, p_years: i.years }, "Saved");
}
export async function decideRequests(club: number, members: number[], accept: boolean, reason: string): Promise<R> {
  return call("club_decide", { p_club: club, p_members: members, p_accept: accept, p_reason: reason || null }, accept ? "Accepted" : "Refused");
}
export async function findStudents(club: number, choice: number | null, higherEd: boolean, q: string): Promise<{ ok: true; picker: Picker } | { ok: false; error: string }> {
  const { data, error } = await (await createClient()).rpc("club_students" as never, { p_club: club, p_class: higherEd ? null : choice, p_programme: higherEd ? choice : null, p_q: q || null } as never);
  return error || !data ? { ok: false, error: error ? said(error) : "Something went wrong. Try again." } : { ok: true, picker: data as unknown as Picker };
}
export async function addMembers(club: number, students: number[]): Promise<R> { return call("club_add_members", { p_club: club, p_students: students }, "Added"); }
export async function reopenClub(club: number): Promise<R> { return call("club_reopen", { p_club: club }, "Club opened again"); }
export async function removeMember(member: number, reason: string): Promise<R> { return call("club_remove", { p_member: member, p_reason: reason }, "Removed"); }
export async function setTitle(member: number, title: string): Promise<R> { return call("club_title", { p_member: member, p_title: title || null }, "Saved"); }
export async function saveMeeting(club: number, id: number | null, date: string, time: string, place: string, topic: string): Promise<R> {
  return call("club_meeting_save", { p_club: club, p_meeting: id, p_date: date || null, p_starts: time || null, p_place: place, p_topic: topic }, "Meeting saved");
}
export async function removeMeeting(id: number): Promise<R> { return call("club_meeting_remove", { p_meeting: id }, "Meeting removed"); }
export async function register(meeting: number): Promise<{ ok: true; rows: Register[] } | { ok: false; error: string }> {
  const { data, error } = await (await createClient()).rpc("club_register" as never, { p_meeting: meeting } as never);
  return error ? { ok: false, error: said(error) } : { ok: true, rows: (data ?? []) as unknown as Register[] };
}
export async function saveAttendance(meeting: number, present: number[], absent: number[]): Promise<R> { return call("club_attendance_save", { p_meeting: meeting, p_present: present, p_absent: absent }, "Attendance saved"); }
export async function addPost(club: number, body: string): Promise<R> { return call("club_post_add", { p_club: club, p_body: body }, "Posted"); }
/** the messages as they are now, for the open chat; null when they could not be read */
export async function clubPosts(club: number): Promise<Post[] | null> {
  const { data, error } = await (await createClient()).rpc("club_open" as never, { p_club: club } as never);
  return error ? null : (data as unknown as Club | null)?.posts ?? null;
}
export async function removePost(post: number): Promise<R> { return call("club_post_remove", { p_post: post }, "Post removed"); }
export async function linkEvent(club: number, event: number, on: boolean): Promise<R> { return call("club_event_link", { p_club: club, p_event: event, p_on: on }, on ? "Event added" : "Event taken off"); }
export async function askToJoin(club: number): Promise<R> { return call("club_ask", { p_club: club }, "Request sent"); }
export async function leaveClub(club: number): Promise<R> { return call("club_leave", { p_club: club }, "Done"); }
export async function stayInClub(club: number): Promise<R> { return call("club_stay", { p_club: club }, "You are a member this year"); }
export async function proposeClub(name: string, purpose: string, teacher: number): Promise<R> { return call("club_propose", { p_name: name, p_purpose: purpose, p_teacher: teacher || null }, "Sent to the office"); }
export async function decideProposal(id: number, accept: boolean, reason: string): Promise<R> {
  return call("club_proposal_decide", { p_proposal: id, p_accept: accept, p_reason: reason || null }, accept ? "Club added" : "Refused");
}
export async function clubReport(club: number, year: number): Promise<{ ok: true; report: Report } | { ok: false; error: string }> {
  const { data, error } = await (await createClient()).rpc("club_report" as never, { p_club: club, p_year: year } as never);
  return error || !data ? { ok: false, error: error ? said(error) : "Something went wrong. Try again." } : { ok: true, report: data as unknown as Report };
}
