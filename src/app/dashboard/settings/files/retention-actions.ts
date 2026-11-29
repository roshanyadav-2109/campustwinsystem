"use server";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { randomBytes, createHash } from "node:crypto";
import { getSession } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import type { RetentionMode } from "@/lib/files/retention";
import { getFileRoles, STORAGE_REFUSED } from "@/lib/files/file-roles";

type R = { ok: true } | { ok: false; error: string };
const PATH = "/dashboard/settings/files";
const plain = (e: { code?: string; message?: string } | null, f: string) => (e?.code === "P0001" && e.message ? e.message : f);

// ---- Invite someone to connect the institution's Google Drive ----

/** Makes a one-time link (7 days). Only its hash is stored; the link is shown once here and emailed when an email
 *  channel is set up. */
export async function createDriveInvite(email: string, provider: "google" | "microsoft" = "google"): Promise<{ ok: true; link: string; emailed: boolean } | { ok: false; error: string }> {
  const session = await getSession();
  if (provider !== "google" && provider !== "microsoft") return { ok: false, error: "Choose Google Drive or OneDrive." };
  if (!session || !(await getFileRoles()).storage) return { ok: false, error: STORAGE_REFUSED };
  const to = String(email ?? "").trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to) || to.length > 200) return { ok: false, error: "Enter a valid email address." };
  const h = await headers();
  const host = (h.get("x-forwarded-host") || h.get("host") || "").split(",")[0].trim();
  if (!host) return { ok: false, error: "Could not make the invite. Please try again." };
  const proto = host.startsWith("localhost") ? "http" : "https";
  const token = randomBytes(32).toString("base64url");
  const link = `${proto}://${host}/api/${provider === "microsoft" ? "onedrive" : "drive"}/invite/${token}`;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("drive_invite_create" as never, {
    p_email: to, p_token_hash: createHash("sha256").update(token).digest("hex"), p_link: link.replace(/^http:/, "https:"), p_provider: provider,
  } as never);
  if (error) return { ok: false, error: plain(error, "Could not make the invite. Please try again.") };
  revalidatePath(PATH);
  return { ok: true, link, emailed: !!(data as { emailed?: boolean } | null)?.emailed };
}

export async function cancelDriveInvite(id: number): Promise<R> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("drive_invite_cancel" as never, { p_id: id } as never);
  if (error) return { ok: false, error: plain(error, "Could not cancel the invite.") };
  revalidatePath(PATH);
  return { ok: true };
}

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
