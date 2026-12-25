"use server";
// Everything the developer console changes. Checked here and again by the database functions.
import { revalidatePath } from "next/cache";
import { getOpsCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import type { Result } from "./console";

async function call(fn: string, args: Record<string, unknown>): Promise<{ error?: string; data?: unknown }> {
  const ctx = await getOpsCtx();
  if (!ctx.admin) return { error: "Only the office, the principal, the Operations head or the IT coordinator can do this." };
  const { data, error } = await loose(ctx.db).rpc(fn, args);
  if (error) return { error: error.message.replace(/^.*?ERROR:\s*/i, "").slice(0, 200) };
  revalidatePath("/settings/developer");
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
  return secretOf("ops_api_token_create", {
    p_name: String(i.name ?? "").slice(0, 80), p_scopes: i.scopes, p_ip_allow: String(i.ips ?? "").split(/[\s,]+/).filter(Boolean).slice(0, 20),
    p_starts: start && start.getTime() > Date.now() ? start.toISOString() : null, p_expires: end.toISOString(), p_rate: Math.round(Number(i.rate)) || 300,
  }, "key");
}
export async function rollToken(id: number) { return secretOf("ops_api_key_roll", { p_id: id }, "key"); }
export async function revokeToken(id: number) { return said("ops_api_key_revoke", { p_id: id }, "Token revoked"); }
export async function narrowToken(id: number, scopes: string[]) { return said("ops_api_key_narrow", { p_id: id, p_scopes: scopes }, "Unused scopes removed"); }
export async function addEndpoint(i: { url: string; desc: string; events: string[] }) { return secretOf("ops_webhook_add", { p_url: i.url.trim(), p_events: i.events, p_desc: i.desc }, "secret"); }
export async function setEndpoint(id: number, on: boolean) { return said("ops_webhook_update", { p_id: id, p_events: null, p_active: on }, on ? "Endpoint enabled" : "Endpoint disabled"); }
export async function rotateSecret(id: number) { return secretOf("ops_webhook_rotate", { p_id: id }, null); }
export async function removeEndpoint(id: number) { return said("ops_webhook_remove", { p_id: id }, "Endpoint removed"); }
export async function testEndpoint(id: number) { return said("ops_webhook_test", { p_id: id }, "Test event sent. See Activity."); }
export async function redeliver(id: number) { return said("ops_webhook_redeliver", { p_delivery: id }, "Sent again"); }
export async function sweep(): Promise<Result> { return { ok: "Due deliveries are sent every minute" }; }
