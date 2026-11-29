"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

type R = { ok: true; message?: string } | { ok: false; error: string };
const PATH = "/dashboard/courses";
const clean = (e: { message: string; code?: string } | null, f: string) => (e && (e.code === "P0001" || (e.message.length < 160 && !/violates|function|relation|column/.test(e.message))) ? e.message : `${f} Try again; if it keeps failing, ask your office (see Who to contact).`);

export async function openRegistration(semesterId: number, opens: string | null, closes: string, lateUntil: string | null, fine: number | null): Promise<R> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("open_semester_registration" as never, { p_semester: semesterId, p_opens: opens, p_closes: closes, p_late_until: lateUntil, p_late_fine: fine } as never);
  if (error) return { ok: false, error: clean(error, "Could not open registration.") };
  revalidatePath(PATH);
  return { ok: true, message: `Registration is open; ${Number(data ?? 0)} students on the list.` };
}
export async function registerForSemester(studentId: number, semesterId: number): Promise<R> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("register_for_semester" as never, { p_student: studentId, p_semester: semesterId } as never);
  if (error) return { ok: false, error: clean(error, "Could not register.") };
  revalidatePath(PATH);
  const d = data as { status: string; holds?: string[]; late?: boolean; late_fine?: number | null };
  if (d.status === "held") return { ok: false, error: `On hold: ${(d.holds ?? []).join("; ")}` };
  return { ok: true, message: `Registered for the semester${d.late ? ` (late${d.late_fine ? `: a late fee of Rs ${Number(d.late_fine)} is billed in Fees` : ""})` : ""}. Core courses are added; choose the electives.` };
}
export async function setHold(semesterId: number, studentId: number, reason: string | null): Promise<R> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_registration_hold" as never, { p_semester: semesterId, p_student: studentId, p_reason: reason } as never);
  if (error) return { ok: false, error: clean(error, "Could not save. Check what you entered and try again; if it keeps failing, ask your office (see Who to contact).") };
  revalidatePath(PATH);
  return { ok: true, message: reason ? "Held." : "Hold released." };
}
export async function approveSlips(semesterId: number, students: number[]): Promise<R> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("approve_semester_registrations" as never, { p_semester: semesterId, p_students: students.slice(0, 2000) } as never);
  if (error) return { ok: false, error: clean(error, "Could not approve.") };
  revalidatePath(PATH);
  return { ok: true, message: `${Number(data ?? 0)} approved (with their courses).` };
}
