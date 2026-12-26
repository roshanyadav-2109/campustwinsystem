"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

const DECISIONS = ["approve", "block_sender", "block_domain", "dismiss"];

export async function decideMail(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  if (!ctx.canWork) return { error: "You cannot work on requests here." };
  const decision = String(f.get("decision"));
  if (!DECISIONS.includes(decision)) return { error: "Choose what to do with the mail." };
  const { error } = await loose(ctx.db).rpc("mail_review_decide", { p_review: Number(f.get("id")), p_decision: decision, p_note: String(f.get("note") ?? "") || null });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/mail");
  return { ok: { approve: "Added to the request.", block_sender: "Sender blocked.", block_domain: "Domain blocked.", dismiss: "Set aside." }[decision] };
}

export async function setSenderVerified(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  if (!ctx.canWork) return { error: "You cannot work on requests here." };
  const { error } = await loose(ctx.db).rpc("requester_verify", {
    p_org: ctx.org.id, p_email: String(f.get("email") ?? ""), p_verified: f.get("verified") === "1", p_person_ref: String(f.get("person_ref") ?? "") || null,
  });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/mail");
  return { ok: "Saved." };
}
