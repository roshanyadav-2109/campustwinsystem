"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import type { FormResult } from "@/components/linkd/request-forms";

// Answer / resolve an Eternity Desk request from CampusTwin (public.desk_req_reply, 0590). The database checks everything.
export async function replyRequest(_: FormResult, f: FormData): Promise<FormResult> {
  const supabase = await createClient();
  const id = Number(f.get("id"));
  const body = String(f.get("body") ?? "").trim();
  const then = String(f.get("then") ?? "") || null;
  const { data, error } = await supabase.rpc("desk_req_reply" as never, {
    p_product: "campustwin", p_org: null, p_ticket: id, p_body: body || null, p_then: then, p_idem: String(f.get("idem") ?? ""),
  } as never);
  if (error) return { error: "Something went wrong. Please try again." };
  if (data) return { error: String(data) };
  revalidatePath(`/dashboard/requests/${id}`);
  return { ok: then === "resolved" ? "Resolved" : body ? "Reply sent" : "Status changed" };
}
