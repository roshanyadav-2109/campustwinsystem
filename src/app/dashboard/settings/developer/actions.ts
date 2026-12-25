"use server";
// API tokens and webhooks (0512, 1072). Only the head or the IT coordinator; the database checks again and logs every change.
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getSession } from "@/lib/session";
import type { Result } from "./console";

async function call(fn: string, args: Record<string, unknown>): Promise<{ error?: string; data?: unknown }> {
  const s = await getSession();
  if (!s || !(s.isHead || s.erpCoordinator)) return { error: "Only the head or the IT coordinator can do this." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc(fn as never, args as never);
  if (error) return { error: error.message.replace(/^.*?ERROR:\s*/i, "").slice(0, 200) };
  revalidatePath("/dashboard/settings/developer");
  return { data };
}
const said = async (fn: string, args: Record<string, unknown>, ok: string): Promise<Result> => {
  const r = await call(fn, args);
  return r.error ? { error: r.error } : { ok };
};
const secretOf = async (fn: string, args: Record<string, unknown>, field: "key" | "secret" | null): Promise<Result> => {
  const r = await call(fn, args);
  return r.error ? { error: r.error } : { secret: String(field ? (r.data as Record<string, unknown>)[field] : r.data) };
};
// the dates come from the form as India days; a start of today or earlier means "from now"
const at = (day: string, time: string) => (/^\d{4}-\d\d-\d\d$/.test(day) ? new Date(`${day}T${time}+05:30`) : null);

export async function createToken(i: { name: string; scopes: string[]; ips: string; start: string; end: string; rate: number }): Promise<Result> {
  const start = at(i.start, "00:00:00"), end = at(i.end, "23:59:59");
  if (!end || Number.isNaN(end.getTime())) return { error: "Choose an end date." };
  const ips = String(i.ips ?? "").split(/[\s,]+/).filter(Boolean).slice(0, 20);
  return secretOf("ct_api_token_create", {
    p_name: String(i.name ?? "").slice(0, 80), p_scopes: i.scopes, p_ip_allow: ips.length ? ips : null,
    p_starts: start && start.getTime() > Date.now() ? start.toISOString() : null, p_expires: end.toISOString(), p_rate: Math.round(Number(i.rate)) || 120,
  }, "key");
}
export async function rollToken(id: number) { return secretOf("ct_api_key_roll", { p_id: id }, "key"); }
export async function revokeToken(id: number) { return said("ct_api_key_revoke", { p_id: id }, "Token revoked"); }
export async function narrowToken(id: number, scopes: string[]) { return said("ct_api_key_narrow", { p_id: id, p_scopes: scopes }, "Unused scopes removed"); }
export async function addEndpoint(i: { url: string; desc: string; events: string[] }) { return secretOf("ct_webhook_add", { p_url: i.url.trim(), p_events: i.events, p_desc: i.desc || null }, "secret"); }
export async function setEndpoint(id: number, on: boolean) { return said("ct_webhook_update", { p_id: id, p_events: null, p_active: on }, on ? "Endpoint enabled" : "Endpoint disabled"); }
export async function rotateSecret(id: number) { return secretOf("ct_webhook_rotate", { p_id: id }, null); }
export async function removeEndpoint(id: number) { return said("ct_webhook_remove", { p_id: id }, "Endpoint removed"); }
export async function testEndpoint(id: number) { return said("ct_webhook_test", { p_id: id }, "Test event sent. See Activity."); }
export async function redeliver(id: number) { return said("ct_webhook_redeliver", { p_delivery: id }, "Sent again"); }
export async function sweep(): Promise<Result> { return { error: "Deliveries are sent every minute." }; }
