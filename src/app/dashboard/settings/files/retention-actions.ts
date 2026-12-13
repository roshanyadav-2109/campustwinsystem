"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import type { RetentionMode } from "@/lib/files/retention";

type R = { ok: true } | { ok: false; error: string };
const PATH = "/dashboard/settings/files";
const plain = (e: { code?: string; message?: string } | null, f: string) => (e?.code === "P0001" && e.message ? e.message : f);

// ---- How long homework files are kept ----

const TEACHER: RetentionMode[] = ["forever", "days", "semester_end", "session_end"];
const STUDENT: RetentionMode[] = ["forever", "days", "semester_end", "session_end", "student_left"];

export async function saveRetention(input: { teacherMode: RetentionMode; teacherDays: number; studentMode: RetentionMode; studentDays: number }): Promise<R> {
  if (!TEACHER.includes(input.teacherMode) || !STUDENT.includes(input.studentMode)) return { ok: false, error: "Choose how long files are kept." };
  const td = Math.round(Number(input.teacherDays)), sd = Math.round(Number(input.studentDays));
  if (![td, sd].every((d) => Number.isFinite(d) && d >= 0 && d <= 3650)) return { ok: false, error: "Days must be between 0 and 3650." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("file_retention_set" as never, { p_teacher_mode: input.teacherMode, p_teacher_days: td, p_student_mode: input.studentMode, p_student_days: sd } as never);
  if (error) return { ok: false, error: plain(error, "Could not save. Try again; if it keeps failing, ask your office (see Who to contact).") };
  revalidatePath(PATH);
  return { ok: true };
}

/** Keep every file of one homework, or of one student, from being deleted. */
export async function keepFiles(target: { homeworkId?: number | null; studentId?: number | null }, reason = ""): Promise<R> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("file_hold_add" as never, { p_homework: target.homeworkId ?? null, p_student: target.studentId ?? null, p_reason: String(reason).slice(0, 200) } as never);
  if (error) return { ok: false, error: plain(error, "Could not keep these files.") };
  revalidatePath(PATH);
  return { ok: true };
}

export async function releaseHold(id: number): Promise<R> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("file_hold_remove" as never, { p_id: id } as never);
  if (error) return { ok: false, error: plain(error, "Could not change this.") };
  revalidatePath(PATH);
  return { ok: true };
}
