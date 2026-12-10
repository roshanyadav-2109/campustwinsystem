"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

// Email sender name and reply-to (0978: plc.mail_setting_save lets the TPO head or the IT coordinator).
export async function saveMailSetting(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const from = String(f.get("from") ?? "").trim(), reply = String(f.get("reply") ?? "").trim();
  if (reply && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(reply)) return { error: "Enter a valid reply-to address." };
  const { error } = await loose(ctx.db).rpc("mail_setting_save", { p_org: ctx.org.id, p_from: from, p_reply: reply });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/it/email");
  return { ok: "Saved." };
}
