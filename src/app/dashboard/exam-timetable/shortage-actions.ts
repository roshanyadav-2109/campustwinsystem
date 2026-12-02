"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

// Attendance shortage and an exam: the rule (withhold, allow, approve some) and the students the exam department allows.
type R = { ok: true; message?: string } | { ok: false; error: string };
const clean = (e: { message: string; code?: string } | null, f: string) => (e && (e.code === "P0001" || (e.message.length < 160 && !/violates|function|relation|column/.test(e.message))) ? e.message : `${f} Try again; if it keeps failing, ask your office (see Who to contact).`);
export type ShortRow = { student_id: number; student_name: string; admission_no: string; class_label: string; short_in: string; allowed: boolean; reason: string | null; barred: string | null; whole: boolean | null };
const PATH = "/dashboard/exam-timetable";

export async function shortList(sessionId: number): Promise<{ ok: true; rows: ShortRow[] } | { ok: false; error: string }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("exam_short_list" as never, { p_session: sessionId } as never);
  if (error) return { ok: false, error: clean(error, "Could not load the short list.") };
  return { ok: true, rows: (data ?? []) as unknown as ShortRow[] };
}

export async function setShortageRule(sessionId: number, rule: "withhold" | "allow" | "approve"): Promise<R> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_shortage_rule" as never, { p_session: sessionId, p_rule: rule } as never);
  if (error) return { ok: false, error: clean(error, "Could not save. Check what you entered and try again; if it keeps failing, ask your office (see Who to contact).") };
  revalidatePath(PATH);
  return { ok: true, message: rule === "allow" ? "Saved: everyone sits, short or not." : rule === "withhold" ? "Saved: students short of attendance get no hall ticket or seat." : "Saved: short students sit only when you allow them." };
}

export async function allowShort(sessionId: number, studentId: number, reason: string): Promise<R> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("allow_short_student" as never, { p_session: sessionId, p_student: studentId, p_reason: reason.trim() } as never);
  if (error) return { ok: false, error: clean(error, "Could not allow.") };
  revalidatePath(PATH);
  return { ok: true, message: "Allowed. Plan the seating again if it is already done." };
}

export async function revokeShort(sessionId: number, studentId: number): Promise<R> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("revoke_short_student" as never, { p_session: sessionId, p_student: studentId } as never);
  if (error) return { ok: false, error: clean(error, "Could not change it.") };
  revalidatePath(PATH);
  return { ok: true, message: "Held back again. Plan the seating again if it is already done." };
}
