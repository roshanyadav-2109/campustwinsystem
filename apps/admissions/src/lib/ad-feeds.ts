import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { serviceClient } from "@/lib/service";

// The ad platforms' own webhooks (1051), turned into the plain lead JSON that adm.feed_ingest reads (1047 mapping and review queue).
//   Meta Lead Ads: the page's leadgen webhook carries only ids; the lead is read back from the Graph API with the page token.
//   Google Ads lead forms: the whole lead in the webhook (user_column_data), with the form's key.
//   LinkedIn Lead Gen: a signed notification; the response is read back with an access token (best effort: answers LinkedIn does not
//   name go to the review queue for the office to finish).
export const KEY_RE = /^[0-9a-f]{20,64}$/;
export const MAX = 128 * 1024;
export type FeedKeys = { id: number; kind: string; is_active: boolean; config: Record<string, string>; secret: Record<string, string> };

export async function feedKeys(key: string): Promise<FeedKeys | null> {
  const { data } = await serviceClient("adm").rpc("feed_secret", { p_key: key });
  if (!data) return null;
  const d = data as { id: number; kind: string; is_active: boolean; config: Record<string, string>; secret: string };
  let secret: Record<string, string> = {};
  try { secret = JSON.parse(d.secret || "{}"); } catch { secret = {}; }
  return { id: d.id, kind: d.kind, is_active: d.is_active, config: d.config ?? {}, secret };
}
export const hmacHex = (key: string, data: string) => createHmac("sha256", key).update(data).digest("hex");
export function same(a: string, b: string) { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); }

export async function ingest(key: string, body: Record<string, unknown>, headers: Record<string, string> = {}) {
  const { data, error } = await serviceClient("adm").rpc("feed_ingest", { p_key: key, p_headers: headers, p_body: body });
  return { data, error: error?.message ?? null };
}
export async function feedError(key: string, why: string, ref?: string) {
  await serviceClient("adm").rpc("feed_error", { p_key: key, p_detail: { why: why.slice(0, 300), ref } });
}
export function answer(error: string | null, data: unknown) {
  if (!error) return NextResponse.json(data ?? { ok: true }, { headers: { "cache-control": "no-store" } });
  if (/Unknown feed|Wrong secret/.test(error)) return NextResponse.json({ error: /Wrong secret/.test(error) ? "Wrong secret" : "Unknown feed" }, { status: 401 });
  if (/switched off/.test(error)) return NextResponse.json({ error: "This feed is switched off" }, { status: 403 });
  return NextResponse.json({ error: "could not save" }, { status: 500 });
}

// field names the platforms use, to ours
const ALIASES: Record<string, string> = {
  full_name: "full_name", name: "full_name", first_name: "first_name", last_name: "last_name", email: "email", work_email: "email",
  phone_number: "phone", phone: "phone", mobile: "phone", mobile_number: "phone", city: "city", state: "state", province: "state", region: "state",
  course: "programme_code", programme: "programme_code", program: "programme_code", programme_code: "programme_code",
};
export function flattenAnswers(pairs: [string, string][]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [rawK, v] of pairs) {
    const k = rawK.toLowerCase().trim().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
    const ours = ALIASES[k];
    if (ours && !out[ours]) out[ours] = v.slice(0, 300);
    else if (k && !out[k]) out[k] = v.slice(0, 300);
  }
  if (!out.full_name && (out.first_name || out.last_name)) out.full_name = `${out.first_name ?? ""} ${out.last_name ?? ""}`.trim();
  return out;
}
