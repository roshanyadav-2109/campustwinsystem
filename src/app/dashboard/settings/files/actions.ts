"use server";
import { revalidatePath } from "next/cache";
import { getSession } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { KINDS } from "@/lib/files/kinds";
import { getFileRoles } from "@/lib/files/file-roles";

type R = { ok: true } | { ok: false; error: string };
const PATH = "/dashboard/settings/files";

export async function saveFilePolicy(input: {
  kinds: Record<string, { on: boolean; mb: number }>; maxFiles: number; teacherFiles: boolean; studentFiles: boolean;
}): Promise<R> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Sign in again." };
  const roles = await getFileRoles();
  if (!roles.homework) return { ok: false, error: "Only the principal, the office or the head of the institution can change homework file rules." };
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
    p_storage: "campustwin", p_kinds: kinds, p_max_files: Math.round(Number(input.maxFiles)), p_teacher: !!input.teacherFiles, p_student: !!input.studentFiles,
  } as never);
  if (error) return { ok: false, error: error.code === "P0001" ? error.message : "Could not save. Try again; if it keeps failing, ask your office (see Who to contact)." };
  revalidatePath(PATH);
  revalidatePath("/dashboard/homework");
  return { ok: true };
}
