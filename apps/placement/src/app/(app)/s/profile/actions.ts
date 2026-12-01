"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { checkUpload, discardIssued } from "@/lib/r2";
import { deleteOrQueue } from "@/lib/r2-queue";
import type { ActionResult } from "@/components/action-form";

type Prev = ActionResult;
const list = (v: FormDataEntryValue | null, max: number, n = 60) =>
  String(v ?? "").split(/[,\n]/).map((x) => x.trim()).filter(Boolean).slice(0, max).map((x) => x.slice(0, n));
const url = (v: FormDataEntryValue | null) => {
  const s = String(v ?? "").trim().slice(0, 200);
  if (!s) return null;
  return /^https:\/\//i.test(s) ? s : `https://${s.replace(/^http:\/\//i, "")}`;
};

async function me() {
  const ctx = await getCtx();
  if (!ctx.studentId) throw new Error("Your student record is not linked to this login.");
  return ctx as typeof ctx & { studentId: number };
}

export async function saveProfile(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org, studentId } = await me();
  const row = {
    org_id: org.id, student_id: studentId,
    headline: String(f.get("headline") ?? "").trim().slice(0, 160) || null,
    about: String(f.get("about") ?? "").trim().slice(0, 2000) || null,
    linkedin: url(f.get("linkedin")), github: url(f.get("github")), portfolio: url(f.get("portfolio")),
    skills: list(f.get("skills"), 40), languages: list(f.get("languages"), 12), preferred_locations: list(f.get("preferred_locations"), 10),
  };
  const { error } = await loose(db).from("student_profile").upsert(row, { onConflict: "student_id" });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/s", "layout");
  return { ok: "Profile saved." };
}

export async function updatePhone(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await me();
  const { error } = await loose(db).rpc("update_my_phone", { p_org: org.id, p_phone: String(f.get("phone") ?? "") });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/s/profile");
  return { ok: "Phone number saved." };
}

export async function requestChange(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await me();
  const cred = Number(f.get("credential"));
  const { error } = await loose(db).rpc("request_change", {
    p_org: org.id, p_field: String(f.get("field") ?? ""), p_value: String(f.get("value") ?? ""), p_reason: String(f.get("reason") ?? ""),
    p_credential: Number.isInteger(cred) && cred > 0 ? cred : null,
  });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/s/profile");
  return { ok: "Request sent to your faculty coordinator." };
}

export async function withdrawChange(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await me();
  const { error } = await loose(db).rpc("withdraw_change", { p_org: org.id, p_request: Number(f.get("id")) });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/s/profile");
  return { ok: "Request withdrawn." };
}

const DOC_TYPES = ["application/pdf", "image/jpeg", "image/png"];
export async function saveDocument(key: string, _mime: string, _size: number, extra: Record<string, string>): Promise<ActionResult> {
  const { db, org, studentId, userId } = await me();
  const chk = await checkUpload(key, "cred", org.id, studentId, userId, DOC_TYPES, 5 * 1024 * 1024);
  if (!chk.ok) return { error: chk.error };
  const { error } = await loose(db).rpc("add_credential", {
    p_org: org.id, p_student: studentId, p_kind: extra.kind || "other", p_title: (extra.title || "Document").slice(0, 120),
    p_issuer: (extra.issuer || "").slice(0, 120) || null, p_issued_on: null, p_key: key, p_mime: chk.type, p_bytes: chk.size,
  });
  if (error) return { error: friendly(error.message) + (await discardIssued(key, userId)) };
  revalidatePath("/s/profile");
  return { ok: "Document added. The office will check it." };
}

export async function deleteDocument(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await me();
  const { data, error } = await loose(db).rpc("delete_credential", { p_org: org.id, p_credential: Number(f.get("id")) });
  if (error) return { error: friendly(error.message) };
  await deleteOrQueue(db, org.id, data as string | null);
  revalidatePath("/s/profile");
  return { ok: "Document removed." };
}

const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
export async function savePhoto(key: string): Promise<ActionResult> {
  const { db, org, studentId, userId } = await me();
  const chk = await checkUpload(key, "photo", org.id, studentId, userId, PHOTO_TYPES, 1024 * 1024);
  if (!chk.ok) return { error: chk.error };
  const { data, error } = await loose(db).rpc("set_my_photo", { p_org: org.id, p_key: key });
  if (error) return { error: friendly(error.message) + (await discardIssued(key, userId)) };
  await deleteOrQueue(db, org.id, data as string | null);
  revalidatePath("/s", "layout");
  return { ok: "Photo saved." };
}

export async function removePhoto(_: Prev, _f: FormData): Promise<ActionResult> {
  const { db, org } = await me();
  const { data, error } = await loose(db).rpc("set_my_photo", { p_org: org.id, p_key: null });
  if (error) return { error: friendly(error.message) };
  await deleteOrQueue(db, org.id, data as string | null);
  revalidatePath("/s", "layout");
  return { ok: "Photo removed." };
}
