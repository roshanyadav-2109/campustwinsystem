"use server";
import { revalidatePath } from "next/cache";
import { getSession } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { KINDS } from "@/lib/files/kinds";
import { getFileRoles, STORAGE_REFUSED } from "@/lib/files/file-roles";

type R = { ok: true } | { ok: false; error: string };
const PATH = "/dashboard/settings/files";

export async function saveFilePolicy(input: {
  storage: "campustwin" | "google_drive" | "microsoft_onedrive"; kinds: Record<string, { on: boolean; mb: number }>; maxFiles: number; teacherFiles: boolean; studentFiles: boolean;
}): Promise<R> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Sign in again." };
  const roles = await getFileRoles();
  if (!roles.homework) return { ok: false, error: "Only the principal, the office or the head of the institution can change homework file rules." };
  if (input.storage === "google_drive") {
    const { driveStatus } = await import("@/lib/gdrive");
    const st = await driveStatus(session.schoolId);
    if (!st.connected) return { ok: false, error: "Connect Google Drive first, then choose it." };
  }
  if (input.storage === "microsoft_onedrive") {
    const { odStatus } = await import("@/lib/onedrive");
    const st = await odStatus(session.schoolId);
    if (!st.connected) return { ok: false, error: "Connect OneDrive first, then choose it." };
  }
  const kinds: Record<string, { on: boolean; mb: number }> = {};
  for (const k of KINDS) {
    const v = input.kinds?.[k];
    if (!v) continue;
    const mb = Math.round(Number(v.mb));
    if (!Number.isFinite(mb) || mb < 1 || mb > 2048) return { ok: false, error: "Size limits must be between 1 and 2048 MB." };
    kinds[k] = { on: !!v.on, mb };
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc("file_policy_set" as never, {
    p_storage: input.storage, p_kinds: kinds, p_max_files: Math.round(Number(input.maxFiles)), p_teacher: !!input.teacherFiles, p_student: !!input.studentFiles,
  } as never);
  if (error) return { ok: false, error: error.code === "P0001" ? error.message : "Could not save. Try again; if it keeps failing, ask your office (see Who to contact)." };
  revalidatePath(PATH);
  revalidatePath("/dashboard/homework");
  return { ok: true };
}

// Stop using the institution's Google Drive or OneDrive. Files already there stay in that Drive; when it was the
// chosen storage, new files go to CampusTwin storage.
export async function disconnectDrive(which: "google" | "microsoft" = "google"): Promise<R> {
  const session = await getSession();
  if (!session || !(await getFileRoles()).storage) return { ok: false, error: STORAGE_REFUSED };
  const supabase = await createClient();
  const { data: pol } = await supabase.rpc("file_policy_get" as never);
  const p = pol as { storage: string; kinds: Record<string, { on: boolean; mb: number }>; max_files: number; teacher_files: boolean; student_files: boolean } | null;
  if (p && p.storage === (which === "microsoft" ? "microsoft_onedrive" : "google_drive")) {
    const { error } = await supabase.rpc("file_policy_set" as never, { p_storage: "campustwin", p_kinds: p.kinds, p_max_files: p.max_files, p_teacher: p.teacher_files, p_student: p.student_files } as never);
    if (error) return { ok: false, error: "Could not switch storage back. Please try again." };
  }
  if (which === "microsoft") {
    const { odDisconnect } = await import("@/lib/onedrive");
    await odDisconnect(session.schoolId);
  } else {
    const { driveDisconnect } = await import("@/lib/gdrive");
    await driveDisconnect(session.schoolId);
  }
  revalidatePath(PATH);
  return { ok: true };
}

// ---- where students' and parents' hand-ins go (0235) ----

export type StudentStoragePolicy = { student_storage: "institution" | "own_drive"; keep_copy_after_check: boolean };

export async function loadStudentStorage(): Promise<StudentStoragePolicy | null> {
  const session = await getSession();
  if (!session) return null;
  const supabase = await createClient();
  const { data } = await supabase.rpc("file_student_policy_get" as never);
  return (data as StudentStoragePolicy | null) ?? null;
}

export async function saveStudentStorage(input: StudentStoragePolicy): Promise<R> {
  const session = await getSession();
  if (!session || !(await getFileRoles()).storage) return { ok: false, error: STORAGE_REFUSED };
  if (input.student_storage !== "institution" && input.student_storage !== "own_drive") return { ok: false, error: "Choose where hand-ins are kept." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("file_student_policy_set" as never, { p_student_storage: input.student_storage, p_keep_copy: !!input.keep_copy_after_check } as never);
  if (error) return { ok: false, error: error.code === "P0001" ? error.message : "Could not save. Try again; if it keeps failing, ask your office (see Who to contact)." };
  revalidatePath(PATH);
  revalidatePath("/dashboard/homework");
  return { ok: true };
}
