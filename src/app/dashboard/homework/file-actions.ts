"use server";
import { revalidatePath } from "next/cache";
import { getSession } from "@/lib/session";
import { beginHomeworkUpload, confirmHomeworkUpload, removeHomeworkFile, type BeginResult, type Done } from "@/lib/files/homework-files";

const posInt = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n > 0;

// Start one upload: the database checks who may attach, the kind and the size.
export async function startHomeworkUpload(input: { homeworkId: number; studentId: number | null; name: string; mime: string; size: number }): Promise<BeginResult> {
  if (!(await getSession())) return { ok: false, error: "You've been signed out. Please sign in again." };
  if (!posInt(input?.homeworkId) || (input.studentId !== null && !posInt(input.studentId))) return { ok: false, error: "This homework has been deleted." };
  if (typeof input.name !== "string" || !input.name.trim()) return { ok: false, error: "The file needs a name." };
  if (!Number.isFinite(input.size) || input.size <= 0) return { ok: false, error: "The file is empty." };
  return beginHomeworkUpload(input.homeworkId, input.studentId, input.name.trim().slice(0, 200), String(input.mime || ""), Math.floor(input.size));
}

export async function finishHomeworkUpload(id: number): Promise<Done> {
  if (!posInt(id)) return { ok: false, error: "This took too long. Please upload again." };
  const res = await confirmHomeworkUpload(id);
  if (res.ok) revalidatePath("/dashboard/homework");
  return res;
}

export async function deleteHomeworkFile(id: number): Promise<Done> {
  if (!posInt(id)) return { ok: false, error: "This file has been removed." };
  const res = await removeHomeworkFile(id);
  if (res.ok) revalidatePath("/dashboard/homework");
  return res;
}
