"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { str } from "@/lib/drive";
import type { ActionResult } from "@/components/action-form";

type Prev = ActionResult;

export async function savePrivacy(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const { error } = await loose(db).rpc("privacy_save", { p_org: org.id, p_notice: str(f, "notice"), p_breach: str(f, "breach"),
    p_retention: Number(str(f, "retention")) || 36, p_auto_erase: f.get("auto_erase") === "1", p_bump: f.get("bump") === "1" });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/office/privacy");
  return { ok: "Saved." };
}

export async function decideRequest(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const ok = f.get("approve") === "1";
  const { error } = await loose(db).rpc("data_request_decide", { p_org: org.id, p_id: Number(f.get("id")), p_approve: ok, p_note: str(f, "note") || null });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/office/privacy");
  return { ok: ok ? "Done." : "Refused." };
}

export async function saveMail(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const { error } = await loose(db).rpc("mail_setting_save", { p_org: org.id, p_from: str(f, "from"), p_reply: str(f, "reply") });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/office/privacy");
  return { ok: "Saved." };
}
