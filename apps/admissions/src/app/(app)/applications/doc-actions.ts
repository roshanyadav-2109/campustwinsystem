"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { DOC_TYPES, MAX_BYTES, NO_STORAGE, deleteObject, docKey, headObject, keyBelongs, presignPut, storageReady } from "@/lib/r2";
import type { ActionResult } from "@/components/action-form";

// The office's documents and fees on an application (1044). The database decides who may (verifier, head, scope); these only pass the request on.
type Step = { error?: string; ok?: string; url?: string; key?: string };
const KIND = /^[a-z][a-z0-9_]{0,39}$/;

export async function officeUploadStart(app: number, a: { kind: string; name: string; type: string; size: number }): Promise<Step> {
  const ctx = await getCtx();
  if (!ctx.isVerifier) return { error: "Only verifiers and admissions heads add documents." };
  if (!Number.isInteger(app) || app <= 0 || !KIND.test(a.kind)) return { error: "Choose which document this is." };
  if (!DOC_TYPES.includes(a.type)) return { error: "Upload a PDF, JPG, PNG or WebP file." };
  if (!Number.isInteger(a.size) || a.size < 1 || a.size > MAX_BYTES) return { error: "A file can be at most 10 MB." };
  if (!storageReady()) return { error: NO_STORAGE };
  const key = docKey(ctx.org.id, app, a.type);
  try { return { url: await presignPut(key, a.type, a.size), key }; } catch { return { error: NO_STORAGE }; }
}

export async function officeUploadFinish(app: number, a: { kind: string; key: string; name: string }): Promise<Step> {
  const ctx = await getCtx();
  if (!ctx.isVerifier) return { error: "Only verifiers and admissions heads add documents." };
  if (!keyBelongs(a.key, ctx.org.id, app)) return { error: "This upload is not valid. Try again." };
  const head = await headObject(a.key);
  if (!head || head.size < 1 || head.size > MAX_BYTES || !DOC_TYPES.includes(head.contentType)) {
    await deleteObject(a.key);
    return { error: "The file is not an allowed type or is too large." };
  }
  const { error } = await loose(ctx.db).rpc("office_doc_add", { p_org: ctx.org.id, p_app: app, p_kind: a.kind, p_key: a.key, p_name: a.name.slice(0, 180), p_type: head.contentType, p_size: head.size });
  if (error) { await deleteObject(a.key); return { error: friendly(error.message) }; }
  revalidatePath(`/applications/${app}`);
  return { ok: "File added." };
}

export async function checkDocument(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const doc = Number(f.get("doc")), app = Number(f.get("application")), status = String(f.get("status") ?? "");
  if (!Number.isInteger(doc) || doc <= 0) return { error: "Document not found." };
  if (!["approved", "returned", "pending"].includes(status)) return { error: "Choose Approve or Return." };
  const note = String(f.get("note") ?? "").trim().slice(0, 500);
  if (status === "returned" && note.length < 3) return { error: "Say what is wrong, so the applicant can fix it." };
  const { error } = await loose(ctx.db).rpc("check_doc", {
    p_org: ctx.org.id, p_doc: doc,
    p: { status, note, original_seen: f.get("original_seen") === "on", valid_until: String(f.get("valid_until") ?? "").slice(0, 10) },
  });
  if (error) return { error: friendly(error.message) };
  revalidatePath(`/applications/${app}`);
  revalidatePath("/verify");
  return { ok: status === "approved" ? "Approved." : status === "returned" ? "Returned to the applicant." : "Saved." };
}

export async function recordFee(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const app = Number(f.get("application")), how = String(f.get("how") ?? "");
  if (!Number.isInteger(app) || app <= 0 || !["office", "waived"].includes(how)) return { error: "Application not found." };
  const reference = String(f.get("reference") ?? "").trim().slice(0, 120), note = String(f.get("note") ?? "").trim().slice(0, 300);
  if (how === "office" && reference.length < 2) return { error: "Enter the receipt or UPI reference." };
  if (how === "waived" && note.length < 3) return { error: "Say why the fee is waived." };
  const amount = String(f.get("amount") ?? "").trim();
  if (amount && !/^\d{1,8}$/.test(amount)) return { error: "Enter the amount in whole rupees." };
  const { error } = await loose(ctx.db).rpc("record_fee", {
    p_org: ctx.org.id, p_app: app,
    p: { purpose: String(f.get("purpose") ?? "") === "acceptance" ? "acceptance" : "application", how, amount, reference, paid_on: String(f.get("paid_on") ?? "").slice(0, 10), note },
  });
  if (error) return { error: friendly(error.message) };
  revalidatePath(`/applications/${app}`);
  revalidatePath("/applications");
  revalidatePath("/offers", "layout");
  return { ok: how === "waived" ? "Fee waived." : "Fee recorded." };
}
