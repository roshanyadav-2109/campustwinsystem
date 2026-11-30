"use server";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { done, str } from "@/lib/act";
import { providerFor } from "@/lib/notify";
import type { ActionResult } from "@/components/action-form";

const KINDS = ["approval_pending", "leave_decided", "payslip_published", "document_expiring", "probation_ending", "interview_scheduled"];

export async function markAllRead(): Promise<ActionResult> {
  const ctx = await getCtx();
  const { error } = await loose(ctx.db).rpc("mark_all_notifications_read", { p_org: ctx.org.id });
  if (error) return { error: error.message };
  return done("All marked as read");
}

// One row per kind; a ticked box arrives as "on".
export async function savePrefs(_prev: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const prefs = KINDS.map((kind) => ({
    kind,
    in_app: f.get(`${kind}__in_app`) === "on",
    email: f.get(`${kind}__email`) === "on",
    whatsapp: f.get(`${kind}__whatsapp`) === "on",
  }));
  const { error } = await loose(ctx.db).rpc("save_notification_prefs", { p_org: ctx.org.id, p_prefs: prefs });
  if (error) return { error: error.message };
  return done("Preferences saved");
}

export async function saveDelivery(_prev: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const provider = str(f, "provider");
  if (!providerFor(provider) && provider !== "off") return { error: "Choose a provider from the list." };
  const { error } = await loose(ctx.db).rpc("notify_save", {
    p_org: ctx.org.id, p_provider: provider, p_email: f.get("email_on") === "on", p_whatsapp: f.get("whatsapp_on") === "on",
  });
  if (error) return { error: error.message };
  return done("Delivery settings saved");
}

// Takes the next queued messages, hands each to the chosen provider, and records what happened.
export async function sendQueued(): Promise<ActionResult> {
  const ctx = await getCtx();
  const db = loose(ctx.db);
  const { data, error } = await db.rpc("outbox_claim", { p_org: ctx.org.id, p_limit: 50 });
  if (error) return { error: error.message };
  const rows = (data ?? []) as { id: number; channel: "email" | "whatsapp"; address: string; subject: string; body: string; provider: string }[];
  let sent = 0;
  let failed = 0;
  for (const m of rows) {
    const p = providerFor(m.provider);
    const r = p ? await p.send({ id: m.id, channel: m.channel, address: m.address, subject: m.subject, body: m.body }).catch((e: unknown) => ({ ok: false as const, error: e instanceof Error ? e.message : "Not sent" }))
      : { ok: false as const, error: "No provider is connected" };
    await db.rpc("outbox_done", { p_id: m.id, p_ok: r.ok, p_provider: m.provider, p_ref: r.ok ? r.ref ?? null : null, p_error: r.ok ? null : r.error });
    if (r.ok) sent++; else failed++;
  }
  return done(rows.length ? `${sent} handled${failed ? `, ${failed} not sent` : ""}` : "Nothing is waiting");
}
