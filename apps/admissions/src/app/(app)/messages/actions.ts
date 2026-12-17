"use server";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { drainOutbox } from "@/lib/sender-run";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { audienceFilter } from "./filter";
import type { ActionResult } from "@/components/action-form";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

export async function saveTemplate(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  if (!ctx.isHead) return { error: "Only an admissions head changes message templates." };
  const p = {
    id: str(f, "id") || null, channel: str(f, "channel"), name: str(f, "name"), subject: str(f, "subject"), body: String(f.get("body") ?? "").trim(),
    dlt_id: str(f, "dlt_id"), wa_name: str(f, "wa_name"), event: str(f, "event"), is_active: f.get("is_active") === "on",
    category: str(f, "category") === "promo" ? "promo" : "service",
  };
  if (p.name.length < 2) return { error: "Give the template a name." };
  if (p.body.length < 2) return { error: "Write the message." };
  if (p.channel === "email" && p.subject.length < 2) return { error: "An email needs a subject." };
  if (p.dlt_id && !/^\d{10,25}$/.test(p.dlt_id)) return { error: "The SMS template id is 10 to 25 digits." };
  if (p.wa_name && !/^[A-Za-z0-9_-]{1,512}$/.test(p.wa_name)) return { error: "The WhatsApp template name or id uses letters, digits, _ and - only." };
  const { error } = await loose(ctx.db).rpc("save_template", { p_org: ctx.org.id, p });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/messages");
  return { ok: p.id ? "Template saved." : "Template added." };
}

// One template to every enquiry the filter finds. The count was shown before; the messages are kept in the outbox.
export async function sendBulk(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  if (!ctx.isHead) return { error: "Only an admissions head sends bulk messages." };
  const tpl = str(f, "template");
  if (!/^\d{1,18}$/.test(tpl)) return { error: "Choose a template." };
  const filter = audienceFilter((k) => str(f, k), f.getAll("stage").map(String));
  const { data, error } = await loose(ctx.db).rpc("send_bulk", { p_org: ctx.org.id, p_template: Number(tpl), f: filter });
  if (error) return { error: friendly(error.message) };
  const st = (data as { status?: string })?.status;
  if (st === "queued") after(() => drainOutbox(4).then(() => undefined));
  revalidatePath("/messages/outbox");
  return { ok: `${(data as { queued?: number })?.queued ?? 0} messages ${st === "queued" ? "are being sent" : "kept"}.`, go: `/messages/outbox?batch=${encodeURIComponent(String((data as { batch?: string })?.batch ?? ""))}` };
}

// Messages made before a provider was connected: send them now (one channel).
export async function releaseWaiting(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  if (!ctx.isHead) return { error: "Only an admissions head sends waiting messages." };
  const ch = str(f, "channel");
  if (!["email", "sms", "whatsapp"].includes(ch)) return { error: "Choose a channel." };
  const { data, error } = await loose(ctx.db).rpc("sender_release", { p_org: ctx.org.id, p_channel: ch });
  if (error) return { error: friendly(error.message) };
  after(() => drainOutbox(4).then(() => undefined));
  revalidatePath("/messages/outbox");
  return { ok: `${Number(data ?? 0)} waiting messages are being sent.` };
}

export async function retryMessage(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const id = str(f, "id");
  if (!/^\d{1,18}$/.test(id)) return { error: "Message not found." };
  const { error } = await loose(ctx.db).rpc("sender_retry", { p_org: ctx.org.id, p_id: Number(id) });
  if (error) return { error: friendly(error.message) };
  after(() => drainOutbox(1).then(() => undefined));
  revalidatePath("/messages/outbox");
  return { ok: "Trying again." };
}
