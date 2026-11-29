"use server";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { getSession } from "@/lib/session";
import { beginHomeworkUpload, confirmHomeworkUpload, removeHomeworkFile, type BeginResult, type Done } from "@/lib/files/homework-files";

const posInt = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n > 0;

// Start one upload: the database checks who may attach, the kind and the size.
export async function startHomeworkUpload(input: { homeworkId: number; studentId: number | null; name: string; mime: string; size: number }): Promise<BeginResult> {
  if (!(await getSession())) return { ok: false, error: "Please sign in again." };
  if (!posInt(input?.homeworkId) || (input.studentId !== null && !posInt(input.studentId))) return { ok: false, error: "This homework no longer exists." };
  if (typeof input.name !== "string" || !input.name.trim()) return { ok: false, error: "The file needs a name." };
  if (!Number.isFinite(input.size) || input.size <= 0) return { ok: false, error: "The file is empty." };
  const h = await headers();
  const origin = h.get("origin") || `https://${h.get("host") ?? ""}`;
  return beginHomeworkUpload(input.homeworkId, input.studentId, input.name.trim().slice(0, 200), String(input.mime || ""), Math.floor(input.size), origin);
}

export async function finishHomeworkUpload(id: number, driveFileId?: string | null): Promise<Done> {
  if (!posInt(id)) return { ok: false, error: "This upload has expired. Please try again." };
  const res = await confirmHomeworkUpload(id, driveFileId ?? null);
  if (res.ok) revalidatePath("/dashboard/homework");
  return res;
}

export async function deleteHomeworkFile(id: number): Promise<Done> {
  if (!posInt(id)) return { ok: false, error: "This file is no longer there." };
  const res = await removeHomeworkFile(id);
  if (res.ok) revalidatePath("/dashboard/homework");
  return res;
}

/** A student or parent stops using their own Google Drive for hand-ins. Files already there stay in their Drive. */
export async function disconnectMyDrive(): Promise<Done> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Please sign in again." };
  const { personalDisconnect, DriveError } = await import("@/lib/gdrive");
  try { await personalDisconnect(session.userId); }
  catch (e) { return { ok: false, error: e instanceof DriveError ? e.message : "Could not disconnect Google Drive." }; }
  revalidatePath("/dashboard/homework");
  return { ok: true };
}

/** A student or parent stops using their own OneDrive for hand-ins. Files already there stay in their OneDrive. */
export async function disconnectMyOneDrive(): Promise<Done> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Please sign in again." };
  const { odPersonalDisconnect, OneDriveError } = await import("@/lib/onedrive");
  try { await odPersonalDisconnect(session.userId); }
  catch (e) { return { ok: false, error: e instanceof OneDriveError ? e.message : "Could not disconnect OneDrive." }; }
  revalidatePath("/dashboard/homework");
  return { ok: true };
}
