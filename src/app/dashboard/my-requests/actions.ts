"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import type { FormResult } from "@/components/linkd/request-forms";

// The person's own Eternity Desk requests (public.desk_my_request_new / _reply, 0590). The person comes from the session;
// their ID is filled in by the database; a double submit creates one request.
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

export async function createMyRequest(_: FormResult, f: FormData): Promise<FormResult> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("desk_my_request_new" as never, {
    p_product: "campustwin", p_org: null, p_idem: String(f.get("idem") ?? ""),
    p_in: { type_id: Number(f.get("type_id")), subject: String(f.get("subject") ?? ""), description: String(f.get("description") ?? ""), answers: answersFrom(f) },
  } as never);
  if (error) return { error: error.message && error.message.length < 200 ? error.message : "Something went wrong. Please try again." };
  revalidatePath("/dashboard/my-requests");
  const ref = (data as { ref?: string } | null)?.ref;
  return ref ? { ok: `Request ${ref} sent`, go: `/dashboard/my-requests/${encodeURIComponent(ref)}` } : { ok: "Request sent" };
}

export async function replyMyRequest(_: FormResult, f: FormData): Promise<FormResult> {
  const supabase = await createClient();
  const ref = String(f.get("ref") ?? "");
  const { data, error } = await supabase.rpc("desk_my_request_reply" as never, { p_product: "campustwin", p_org: null, p_ref: ref, p_body: String(f.get("body") ?? "") } as never);
  if (error) return { error: "Something went wrong. Please try again." };
  if (data) return { error: String(data) };
  revalidatePath(`/dashboard/my-requests/${encodeURIComponent(ref)}`);
  return { ok: "Sent" };
}
