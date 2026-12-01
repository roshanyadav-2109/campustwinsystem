"use server";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import type { ActionResult } from "@/components/action-form";

// Reply to / resolve an Eternity Desk request from this product (public.desk_req_reply, 0590). The database checks the
// person, the link and the queue, refuses confidential cases, and posts each form once (idem).
export async function replyRequest(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const id = Number(f.get("id"));
  const body = String(f.get("body") ?? "").trim();
  const then = String(f.get("then") ?? "") || null;
  const { data, error } = await (db as any).schema("public").rpc("desk_req_reply", {
    p_product: "placement", p_org: org.id, p_ticket: id, p_body: body || null, p_then: then, p_idem: String(f.get("idem") ?? ""),
  });
  if (error) return { error: "That did not work. Please try again." };
  if (data) return { error: String(data) };
  revalidatePath(`/requests/${id}`);
  revalidatePath("/requests");
  return { ok: then === "resolved" ? "Resolved" : body ? "Reply sent" : "Status changed" };
}
