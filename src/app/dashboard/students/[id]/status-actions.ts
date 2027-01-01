"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getSession } from "@/lib/session";

// A student's place on the rolls (0620/0622): suspension, studies over with
// backlogs pending (colleges), and withdrawing a graduation (the head). The
// database decides who may do each; these turn its refusals into plain words.

type Result = { ok: true } | { ok: false; error: string };
const TRY_AGAIN = "Couldn't save your changes. Please try again.";
const isId = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n > 0;
const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);

async function call(fn: string, args: Record<string, unknown>, studentId: number): Promise<Result> {
  const session = await getSession();
  if (!session?.staffId) return { ok: false, error: "Only staff can do this." };
  const supabase = await createClient();
  const { error } = await supabase.rpc(fn as never, args as never);
  if (error) return { ok: false, error: error.code === "P0001" ? error.message : TRY_AGAIN };
  revalidatePath(`/dashboard/students/${studentId}`);
  revalidatePath("/dashboard/students/manage");
  return { ok: true };
}

export async function suspendStudent(studentId: number, from: string, until: string, note: string): Promise<Result> {
  if (!isId(studentId) || !isDate(from) || !isDate(until)) return { ok: false, error: "Give the first and last day." };
  return call("student_suspend", { p_student: studentId, p_from: from, p_until: until, p_note: note.trim().slice(0, 200) }, studentId);
}

export async function endSuspension(studentId: number, note: string): Promise<Result> {
  if (!isId(studentId)) return { ok: false, error: TRY_AGAIN };
  return call("student_suspend_end", { p_student: studentId, p_note: note.trim().slice(0, 300) || null }, studentId);
}

export async function markStudiesOver(studentId: number, note: string): Promise<Result> {
  if (!isId(studentId)) return { ok: false, error: TRY_AGAIN };
  return call("student_mark_completed", { p_ids: [studentId], p_note: note.trim().slice(0, 300) || null }, studentId);
}

export async function returnStudent(studentId: number, note: string): Promise<Result> {
  if (!isId(studentId)) return { ok: false, error: TRY_AGAIN };
  return call("student_return", { p_student: studentId, p_note: note.trim().slice(0, 300) || null }, studentId);
}

export async function withdrawGraduation(studentId: number, mode: "undo" | "revoke", reason: string, order: string): Promise<Result> {
  if (!isId(studentId) || (mode !== "undo" && mode !== "revoke")) return { ok: false, error: TRY_AGAIN };
  return call("withdraw_graduation", { p_student: studentId, p_mode: mode, p_reason: reason.trim().slice(0, 300), p_order: order.trim().slice(0, 80) || null }, studentId);
}

// Provisional admission (0624): papers pending by a date, then confirmed.
export async function setProvisional(studentId: number, until: string, note: string): Promise<Result> {
  if (!isId(studentId) || !isDate(until)) return { ok: false, error: "Give the date by which the papers must come." };
  return call("set_provisional", { p_student: studentId, p_until: until, p_note: note.trim().slice(0, 200) }, studentId);
}

export async function confirmAdmission(studentId: number): Promise<Result> {
  if (!isId(studentId)) return { ok: false, error: TRY_AGAIN };
  return call("confirm_admission", { p_student: studentId }, studentId);
}
