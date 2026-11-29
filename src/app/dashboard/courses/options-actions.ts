"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

// Electives by preference: students rank; the office or examinations department sets the mode, allots and confirms.
type R = { ok: true; message?: string } | { ok: false; error: string };
export type Unallotted = { student_id: number; name: string; admission_no: string; group: string; ranked: boolean };
const PATH = "/dashboard/courses";
const clean = (e: { message: string; code?: string } | null, f: string) => (e && (e.code === "P0001" || (e.message.length < 160 && !/violates|function|relation|column/.test(e.message))) ? e.message : `${f} Try again; if it keeps failing, ask your office (see Who to contact).`);

export async function savePreferences(semesterId: number, studentId: number, group: string, pcs: number[]): Promise<R> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_elective_preferences" as never, { p_semester: semesterId, p_student: studentId, p_group: group, p_pcs: pcs.slice(0, 20) } as never);
  if (error) return { ok: false, error: clean(error, "Could not save the ranking.") };
  revalidatePath(PATH);
  return { ok: true, message: `Ranking saved (${Number(data ?? 0)} courses). Seats are allotted by the office after registration closes.` };
}
export async function setElectiveMode(semesterId: number, mode: "choose" | "preference"): Promise<R> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_elective_mode" as never, { p_semester: semesterId, p_mode: mode } as never);
  if (error) return { ok: false, error: clean(error, "Could not save. Check what you entered and try again; if it keeps failing, ask your office (see Who to contact).") };
  revalidatePath(PATH);
  return { ok: true, message: mode === "preference" ? "Students now rank electives; you allot the seats." : "Students now choose electives directly." };
}
export async function allotElectives(semesterId: number, method: "cgpa" | "first_come"): Promise<{ ok: true; message: string; unallotted: Unallotted[]; count: number } | { ok: false; error: string }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("allot_electives" as never, { p_semester: semesterId, p_programme: null, p_method: method } as never);
  if (error) return { ok: false, error: clean(error, "Could not allot.") };
  revalidatePath(PATH);
  const d = data as { allotted: number; unallotted_count: number; unallotted: Unallotted[] };
  return { ok: true, message: `${d.allotted} seats allotted${d.unallotted_count ? `; ${d.unallotted_count} choice${d.unallotted_count > 1 ? "s" : ""} still without a course` : ""}. Run it again after changes, then confirm.`, unallotted: d.unallotted ?? [], count: d.unallotted_count };
}
export async function confirmAllotment(semesterId: number, confirm: boolean): Promise<R> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("confirm_elective_allotment" as never, { p_semester: semesterId, p_confirm: confirm } as never);
  if (error) return { ok: false, error: clean(error, "Could not save. Check what you entered and try again; if it keeps failing, ask your office (see Who to contact).") };
  revalidatePath(PATH);
  return { ok: true, message: confirm ? "Allotment confirmed. Change single students by choosing for them." : "Allotment reopened." };
}
export async function waivePrerequisites(semesterId: number, studentId: number, reason: string): Promise<R> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("waive_missing_prerequisites" as never, { p_semester: semesterId, p_student: studentId, p_reason: reason.trim() } as never);
  if (error) return { ok: false, error: clean(error, "Could not waive.") };
  revalidatePath(PATH);
  return { ok: true, message: `${Number(data ?? 0)} prerequisite${Number(data ?? 0) === 1 ? "" : "s"} waived; the slip can be approved.` };
}
