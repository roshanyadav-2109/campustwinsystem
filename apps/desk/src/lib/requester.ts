import "server-only";
import { createClient } from "@supabase/supabase-js";

// Requester API core. Server to server only: the caller's server has already authenticated the person and tells us who they are
// (person_ref, optional email). We trust the signed request, never a browser. See migration 0350 for the signing scheme.
export function dsk() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { db: { schema: "desk" }, auth: { persistSession: false, autoRefreshToken: false } });
}
const enc = new TextEncoder();
const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join("");
export const sha256hex = async (s: string) => hex(await crypto.subtle.digest("SHA-256", enc.encode(s)));
export async function hmacHex(key: string, data: string) {
  const k = await crypto.subtle.importKey("raw", enc.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", k, enc.encode(data)));
}
export function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
/** The text both sides sign: timestamp, method, path, query sorted by name, and the SHA-256 of the raw body. */
export async function canonical(ts: string, method: string, path: string, params: URLSearchParams, rawBody: string) {
  const q = [...params.entries()]
    .sort(([a, av], [b, bv]) => (a === b ? av.localeCompare(bv) : a.localeCompare(b)))
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join("&");
  return `${ts}\n${method}\n${path}\n${q}\n${await sha256hex(rawBody)}`;
}
