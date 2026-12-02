"use server";
import { revalidatePath } from "next/cache";
import { publicDb, isToken } from "@/lib/public";
import { clientIp, lockedFor, failed } from "@/lib/throttle";
import { makeUpload, verifyFiles, type UploadAnswer } from "@/lib/attachments";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

type Info = { org_id: string; ticket_id: number; allow_media: boolean };

// A requester's reply from their private tracking link, with optional files already sent to storage.
export async function requesterReply(_: ActionResult, f: FormData): Promise<ActionResult> {
  const token = String(f.get("token") ?? "");
  const body = String(f.get("body") ?? "").trim();
  if (!isToken(token)) return { error: "This link does not work." };
  if (!body) return { error: "Write your reply." };
  if (body.length > 8000) return { error: "Keep it under 8,000 characters." };
  const key = `desk-reply:${await clientIp()}`;
  if ((await lockedFor(key)) > 0) return { error: "Too many tries. Wait a few minutes, then try again." };
  await failed(key, 25);
  const db = publicDb();
  const { data: info } = await db.rpc("track_upload_info", { p_token: token });
  const ti = info as Info | null;
  let files: unknown = [];
  try { files = JSON.parse(String(f.get("files") ?? "[]")); } catch { files = []; }
  const v = ti ? await verifyFiles(files, { org: ti.org_id, subject: `track:${token}`, allowMedia: ti.allow_media }) : { ok: [] };
  if ((v as { error?: string }).error) return { error: (v as { error?: string }).error };
  const { error } = await db.rpc("track_reply", { p_token: token, p_body: body, p_attachments: v.ok });
  if (error) {
    if (ti) for (const x of v.ok) await db.from("file_purge").upsert({ org_id: ti.org_id, r2_key: x.key });
    return { error: friendly(error.message) };
  }
  revalidatePath(`/t/${token}`);
  return { ok: "Reply sent." };
}

export async function reopenRequest(_: ActionResult, f: FormData): Promise<ActionResult> {
  const token = String(f.get("token") ?? "");
  if (!isToken(token)) return { error: "This link does not work." };
  const key = `desk-reopen:${await clientIp()}`;
  if ((await lockedFor(key)) > 0) return { error: "Too many tries. Wait a few minutes, then try again." };
  await failed(key, 10);
  const { error } = await publicDb().rpc("track_reopen", { p_token: token, p_reason: String(f.get("reason") ?? "").slice(0, 1000) });
  if (error) return { error: friendly(error.message) };
  revalidatePath(`/t/${token}`);
  return { ok: "Your request is open again." };
}

export async function presignTrack(token: string, i: { name: string; size: number; type: string }): Promise<UploadAnswer> {
  if (!isToken(token)) return { error: "This link does not work." };
  const key = `desk-up:${await clientIp()}`;
  if ((await lockedFor(key)) > 0) return { error: "Too many uploads. Wait a few minutes, then try again." };
  await failed(key, 40);
  const db = publicDb();
  const { data } = await db.rpc("track_upload_info", { p_token: token });
  const ti = data as Info | null;
  if (!ti) return { error: "This request is closed. Raise a new one from the help page." };
  const up = await makeUpload({ org: ti.org_id, subject: `track:${token}`, scope: "track", name: i.name, size: i.size, type: i.type, allowMedia: ti.allow_media });
  if ("key" in up) await db.from("upload_note").insert({ r2_key: up.key, org_id: ti.org_id });
  return up;
}

// The requester appeals a decision from their tracking link (the database checks an appeal window is open).
export async function fileAppeal(_: ActionResult, f: FormData): Promise<ActionResult> {
  const token = String(f.get("token") ?? "");
  const reasons = String(f.get("reasons") ?? "").trim().slice(0, 4000);
  if (!isToken(token)) return { error: "This link does not work." };
  if (!reasons) return { error: "Say why you are appealing." };
  const key = `desk-appeal:${await clientIp()}`;
  if ((await lockedFor(key)) > 0) return { error: "Too many tries. Wait a few minutes, then try again." };
  await failed(key, 5);
  const { error } = await publicDb().rpc("case_appeal_by_token", { p_token: token, p_reasons: reasons });
  if (error) return { error: friendly(error.message) };
  revalidatePath(`/t/${token}`);
  return { ok: "Your appeal has been filed." };
}
