"use server";
import { revalidatePath } from "next/cache";
import { getItCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";
import type { RevealResult } from "./dev-forms";

// Keys and webhook addresses are made and changed only by the owner, a Finance Head or the IT coordinator (0973); the database
// functions check this again.
async function head() {
  const ctx = await getItCtx();
  if (!ctx.isOwner && !ctx.isHead && !ctx.it) return null;
  return { ctx, db: loose(ctx.db) };
}
const done = () => revalidatePath("/settings/developer");
const NO = { error: "Only the owner, a Finance Head or the IT coordinator can do this." };

export async function createKey(_: RevealResult, f: FormData): Promise<RevealResult> {
  const h = await head();
  if (!h) return NO;
  const days = Number(f.get("days") ?? 0);
  const rate = Number(f.get("rate") ?? 300);
  const ips = String(f.get("ips") ?? "").split(/[\s,]+/).filter(Boolean).slice(0, 20);
  const { data, error } = await h.db.rpc("api_key_create", {
    p_org: h.ctx.org.id, p_name: String(f.get("name") ?? ""), p_scopes: f.getAll("scope").map(String), p_ip_allow: ips,
    p_expires: days > 0 ? new Date(Date.now() + days * 86400000).toISOString() : null, p_rate: Number.isFinite(rate) ? Math.round(rate) : 300,
  });
  if (error) return { error: friendly(error.message) };
  done();
  return { ok: "Key created", reveal: { label: "Your new API key", value: String((data as { key: string }).key) } };
}

export async function revokeKey(_: ActionResult, f: FormData): Promise<ActionResult> {
  const h = await head();
  if (!h) return NO;
  const { error } = await h.db.rpc("api_key_revoke", { p_org: h.ctx.org.id, p_id: Number(f.get("id")) });
  if (error) return { error: friendly(error.message) };
  done();
  return { ok: "Key revoked. It stops working at once." };
}

export async function addWebhook(_: RevealResult, f: FormData): Promise<RevealResult> {
  const h = await head();
  if (!h) return NO;
  const { data, error } = await h.db.rpc("webhook_endpoint_add", { p_org: h.ctx.org.id, p_url: String(f.get("url") ?? ""), p_events: f.getAll("event").map(String), p_desc: String(f.get("desc") ?? "") });
  if (error) return { error: friendly(error.message) };
  done();
  return { ok: "Address added", reveal: { label: "Signing secret for this address", value: String((data as { secret: string }).secret) } };
}

export async function rotateSecret(_: RevealResult, f: FormData): Promise<RevealResult> {
  const h = await head();
  if (!h) return NO;
  const { data, error } = await h.db.rpc("webhook_endpoint_rotate", { p_org: h.ctx.org.id, p_id: Number(f.get("id")) });
  if (error) return { error: friendly(error.message) };
  done();
  return { ok: "New secret", reveal: { label: "New signing secret (the old one stops working now)", value: String(data) } };
}

export async function switchWebhook(_: ActionResult, f: FormData): Promise<ActionResult> {
  const h = await head();
  if (!h) return NO;
  const { error } = await h.db.rpc("webhook_endpoint_update", { p_org: h.ctx.org.id, p_id: Number(f.get("id")), p_events: null, p_active: f.get("on") === "1" });
  if (error) return { error: friendly(error.message) };
  done();
  return { ok: f.get("on") === "1" ? "Switched on" : "Switched off" };
}

export async function removeWebhook(_: ActionResult, f: FormData): Promise<ActionResult> {
  const h = await head();
  if (!h) return NO;
  const { error } = await h.db.rpc("webhook_endpoint_remove", { p_org: h.ctx.org.id, p_id: Number(f.get("id")) });
  if (error) return { error: friendly(error.message) };
  done();
  return { ok: "Address removed" };
}

export async function testWebhook(_: ActionResult, f: FormData): Promise<ActionResult> {
  const h = await head();
  if (!h) return NO;
  const { error } = await h.db.rpc("webhook_test", { p_org: h.ctx.org.id, p_id: Number(f.get("id")) });
  if (error) return { error: friendly(error.message) };
  done();
  return { ok: "Test event sent. The answer shows in the deliveries below in a few seconds." };
}

export async function redeliver(_: ActionResult, f: FormData): Promise<ActionResult> {
  const h = await head();
  if (!h) return NO;
  const { error } = await h.db.rpc("webhook_redeliver", { p_org: h.ctx.org.id, p_delivery: Number(f.get("id")) });
  if (error) return { error: friendly(error.message) };
  done();
  return { ok: "Sent again" };
}

export async function sweepNow(): Promise<ActionResult> {
  const h = await head();
  if (!h) return NO;
  const { data, error } = await h.db.rpc("webhook_sweep", { p_org: h.ctx.org.id });
  if (error) return { error: friendly(error.message) };
  done();
  return { ok: `Sweep done: ${data ?? 0} sent.` };
}
