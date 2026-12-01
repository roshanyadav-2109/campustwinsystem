"use server";
import { publicDb, isCode } from "@/lib/public";
import { clientIp, lockedFor, failed } from "@/lib/throttle";
import { makeUpload, verifyFiles, type UploadAnswer } from "@/lib/attachments";
import { readAnswers, type TypeSpec } from "@/lib/forms";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

// A request from the public help page. Creates the ticket through desk.portal_submit (which checks the page is open and the type is
// public) and sends the person to their private tracking link, where they can follow and reply.
export async function submitTicket(_: ActionResult, f: FormData): Promise<ActionResult> {
  const s = (k: string) => String(f.get(k) ?? "").trim();
  if (s("website")) return { ok: "Thank you. Your request has been sent." }; // filled only by bots
  const code = s("code");
  if (!isCode(code)) return { error: "This help page link is not valid." };
  const key = `desk-form:${await clientIp()}`;
  if ((await lockedFor(key)) > 0) return { error: "Too many requests from this connection. Please wait a few minutes." };
  await failed(key, 12); // counts every attempt; 12 are free

  const db = publicDb();
  const typeId = Number(s("type_id")) || null;
  const { data: info } = await db.rpc("portal_info", { p_code: code, p_audience: null });
  const pi = info as { org_id: string; types: TypeSpec[] } | null;
  if (!pi) return { error: "This help page is not taking requests at the moment." };
  const ty = typeId ? pi.types.find((t) => t.id === typeId) : undefined;
  if (typeId && !ty) return { error: "That kind of request is not available." };

  const anonymous = !!ty?.anonymous_allowed && f.get("anonymous") === "on";
  const name = anonymous ? "" : s("requester_name"), email = anonymous ? "" : s("requester_email").toLowerCase();
  const subject = s("subject"), description = s("description");
  if (!anonymous && (!name || name.length > 150)) return { error: "Add your name." };
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { error: "Enter a valid email, or leave it empty." };
  if (!subject || subject.length > 200) return { error: "Add a short subject (up to 200 characters)." };
  if (!description || description.length > 8000) return { error: "Describe the issue (up to 8,000 characters)." };

  let files: unknown = [];
  try { files = JSON.parse(s("files") || "[]"); } catch { files = []; }
  const v = await verifyFiles(files, { org: pi.org_id, subject: `portal:${code}`, allowMedia: !!ty?.allow_media });
  if (v.error) return { error: v.error };

  const kind = ["request", "complaint", "grievance"].includes(s("kind")) ? s("kind") : "request";
  const { data, error } = await db.rpc("portal_submit", { p_code: code, p_in: {
    type_id: typeId, subject, description, kind, anonymous,
    requester: { name, email, phone: s("requester_phone").slice(0, 20) },
    answers: ty ? readAnswers(f, ty.fields) : {}, attachments: v.ok,
  } });
  if (error || !data) {
    for (const x of v.ok) await db.from("file_purge").upsert({ org_id: pi.org_id, r2_key: x.key });
    return { error: friendly(error?.message) };
  }
  return { ok: "Request sent.", go: `/t/${(data as { token: string }).token}?new=1` };
}

// An upload link for the public form (file goes straight to private storage).
export async function presignPortal(code: string, typeId: number | null, i: { name: string; size: number; type: string }): Promise<UploadAnswer> {
  if (!isCode(code)) return { error: "This help page link is not valid." };
  const key = `desk-up:${await clientIp()}`;
  if ((await lockedFor(key)) > 0) return { error: "Too many uploads. Please wait a few minutes." };
  await failed(key, 40);
  const db = publicDb();
  const { data } = await db.rpc("portal_upload_info", { p_code: code, p_type: typeId });
  const pi = data as { org_id: string; allow_media: boolean } | null;
  if (!pi) return { error: "This help page is not taking requests at the moment." };
  const up = await makeUpload({ org: pi.org_id, subject: `portal:${code}`, scope: "portal", name: i.name, size: i.size, type: i.type, allowMedia: pi.allow_media });
  if ("key" in up) await db.from("upload_note").insert({ r2_key: up.key, org_id: pi.org_id });
  return up;
}
