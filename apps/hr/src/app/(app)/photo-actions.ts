"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { deleteOrQueue, noteUpload } from "@/lib/r2-queue";
import { discardIssued, headObject, issuedTo, keyBelongsTo, presignPut, sealKey, storageReady } from "@/lib/r2";
import type { ActionResult } from "@/components/action-form";

// Employee photo. A simple upload (no cropping): the browser sends the picture straight to private
// storage with a short-lived link, then the app checks it arrived and records the key on the
// employee. A person sets their own photo; HR sets anyone's (the database function decides).
const TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const MAX_BYTES = 2 * 1024 * 1024;

async function who(employeeId: number) {
  const ctx = await getCtx();
  const { data } = await ctx.db.rpc("can_edit_records", { p_org: ctx.org.id });
  const allowed = data === true || ctx.employeeId === employeeId;
  return { ctx, allowed };
}

export async function preparePhoto(employeeId: number, contentType: string, size: number): Promise<{ error: string } | { url: string; key: string }> {
  const { ctx, allowed } = await who(employeeId);
  if (!storageReady()) return { error: "File storage is not set up yet." };
  if (!allowed) return { error: "You cannot change this photo." };
  const ext = TYPES[contentType];
  if (!ext) return { error: "Use a JPEG, PNG or WebP picture." };
  if (!Number.isFinite(size) || size <= 0 || size > MAX_BYTES) return { error: "The picture can be up to 2 MB." };
  const key = await sealKey(`hr/${ctx.org.id}/${employeeId}/photo-${crypto.randomUUID()}.${ext}`, ctx.userId);
  await noteUpload(ctx.db, ctx.org.id, key);
  return { key, url: await presignPut(key, contentType, size) };
}

export async function finishPhoto(employeeId: number, key: string): Promise<ActionResult> {
  const { ctx, allowed } = await who(employeeId);
  if (!allowed) return { error: "You cannot change this photo." };
  if (!keyBelongsTo(key, ctx.org.id, employeeId) || !key.startsWith(`hr/${ctx.org.id}/${employeeId}/photo-`) || !(await issuedTo(key, ctx.userId))) {
    return { error: "That file does not belong here." };
  }
  const head = await headObject(key);
  if (!head || head.size <= 0 || head.size > MAX_BYTES || !head.contentType.startsWith("image/")) {
    return { error: "The picture did not arrive. Please try again." + (await discardIssued(key, ctx.userId)) };
  }
  const { data: old, error } = await loose(ctx.db).rpc("set_photo", { p_employee: employeeId, p_key: key });
  if (error) return { error: friendly(error.message) + (await discardIssued(key, ctx.userId)) };
  if (typeof old === "string" && old) await deleteOrQueue(ctx.db, ctx.org.id, old);
  revalidatePath("/", "layout");
  return { ok: "Photo saved." };
}

export async function removePhoto(_: ActionResult, f: FormData): Promise<ActionResult> {
  const employeeId = Number(String(f.get("employee_id") ?? ""));
  if (!Number.isInteger(employeeId) || employeeId <= 0) return { error: "Not found." };
  const { ctx, allowed } = await who(employeeId);
  if (!allowed) return { error: "You cannot change this photo." };
  const { data: old, error } = await loose(ctx.db).rpc("set_photo", { p_employee: employeeId, p_key: null });
  if (error) return { error: friendly(error.message) };
  if (typeof old === "string" && old) await deleteOrQueue(ctx.db, ctx.org.id, old);
  revalidatePath("/", "layout");
  return { ok: "Photo removed." };
}
