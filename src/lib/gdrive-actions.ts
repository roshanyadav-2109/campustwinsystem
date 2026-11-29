"use server";
import { revalidatePath } from "next/cache";
import { getSession } from "@/lib/session";
import { driveDisconnect, DriveError } from "@/lib/gdrive";

/** Stop storing files in the institution's Google Drive (files already there stay in that Drive). */
export async function disconnectDrive(): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  const session = await getSession();
  if (!session?.isAdminScope) return { ok: false, error: "Only the principal or the office can change this." };
  try { await driveDisconnect(session.schoolId); }
  catch (e) { return { ok: false, error: e instanceof DriveError ? e.message : "Could not disconnect Google Drive." }; }
  revalidatePath("/dashboard/settings/files");
  return { ok: true, message: "Google Drive disconnected. Files already in it stay there." };
}
