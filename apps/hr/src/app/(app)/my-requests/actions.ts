"use server";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import type { ActionResult } from "@/components/action-form";

// The person's own Eternity Desk requests (public.desk_my_request_new / _reply, 0590). The database takes the person from
// the session and fills their ID itself; a double submit creates one request (idem).
function answersFrom(f: FormData): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of f.entries()) {
    if (typeof v !== "string") continue;
    if (k.startsWith("f:") && v.trim() !== "") out[k.slice(2)] = v.trim();
    if (k.startsWith("n:") && v.trim() !== "" && Number.isFinite(Number(v))) out[k.slice(2)] = Number(v);
    if (k.startsWith("m:")) out[k.slice(2)] = [...((out[k.slice(2)] as string[]) ?? []), v];
  }
  return out;
}

export async function createMyRequest(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const { data, error } = await (db as any).schema("public").rpc("desk_my_request_new", {
    p_product: "hr", p_org: org.id, p_idem: String(f.get("idem") ?? ""),
    p_in: { type_id: Number(f.get("type_id")), subject: String(f.get("subject") ?? ""), description: String(f.get("description") ?? ""), answers: answersFrom(f) },
  });
  if (error) return { error: error.message && error.message.length < 200 ? error.message : "That did not work. Please try again." };
  revalidatePath("/my-requests");
  const ref = (data as { ref?: string } | null)?.ref;
  return ref ? { ok: `Request ${ref} sent`, go: `/my-requests/${encodeURIComponent(ref)}` } : { ok: "Request sent" };
}

export async function replyMyRequest(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const ref = String(f.get("ref") ?? "");
  const { data, error } = await (db as any).schema("public").rpc("desk_my_request_reply", { p_product: "hr", p_org: org.id, p_ref: ref, p_body: String(f.get("body") ?? "") });
  if (error) return { error: "That did not work. Please try again." };
  if (data) return { error: String(data) };
  revalidatePath(`/my-requests/${encodeURIComponent(ref)}`);
  return { ok: "Sent" };
}
