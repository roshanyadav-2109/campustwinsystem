"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getSession } from "@/lib/session";

// API keys and webhooks (0512). Only the head or the ERP coordinator; the database checks again and logs every change.
type Fail = { ok: false; error: string };
const PATH = "/dashboard/settings/developer";
const plain = (m: string) => m.replace(/^.*?ERROR:\s*/i, "").slice(0, 200);

async function may() {
  const s = await getSession();
  return !!s && (s.isHead || s.erpCoordinator);
}
async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<{ ok: true; data: T } | Fail> {
  if (!(await may())) return { ok: false, error: "Only the head or the ERP coordinator can do this." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc(fn as never, args as never);
  if (error) return { ok: false, error: plain(error.message) };
  revalidatePath(PATH);
  return { ok: true, data: data as unknown as T };
}

export async function createKey(input: { name: string; scopes: string[]; ips: string; days: number | null; rate: number }) {
  const ips = String(input.ips ?? "").split(/[\s,]+/).map((x) => x.trim()).filter(Boolean).slice(0, 20);
  const expires = input.days ? new Date(Date.now() + Math.min(Math.max(input.days, 1), 730) * 86400000).toISOString() : null;
  return rpc<{ id: number; key: string }>("ct_api_key_create", { p_name: String(input.name ?? "").slice(0, 80), p_scopes: input.scopes, p_ip_allow: ips.length ? ips : null, p_expires: expires, p_rate: Number(input.rate) || 120 });
}
export async function revokeKey(id: number) { return rpc<null>("ct_api_key_revoke", { p_id: id }); }
export async function addWebhook(input: { url: string; events: string[]; description: string }) {
  return rpc<{ id: number; secret: string }>("ct_webhook_add", { p_url: String(input.url ?? "").trim(), p_events: input.events, p_desc: input.description || null });
}
export async function setWebhook(id: number, active: boolean) { return rpc<null>("ct_webhook_update", { p_id: id, p_events: null, p_active: active }); }
export async function rotateWebhook(id: number) { return rpc<string>("ct_webhook_rotate", { p_id: id }); }
export async function removeWebhook(id: number) { return rpc<null>("ct_webhook_remove", { p_id: id }); }
export async function testWebhook(id: number) { return rpc<number>("ct_webhook_test", { p_id: id }); }
export async function redeliver(id: number) { return rpc<null>("ct_webhook_redeliver", { p_delivery: id }); }
