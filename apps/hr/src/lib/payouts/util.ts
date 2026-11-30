import type { Fetcher, Outcome, PayItem } from "./types.ts";

const enc = new TextEncoder();
async function mac(key: string, msg: string): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey("raw", enc.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(msg)));
}
export async function hmacHex(key: string, msg: string): Promise<string> {
  return Array.from(await mac(key, msg), (b) => b.toString(16).padStart(2, "0")).join("");
}
export async function hmacBase64(key: string, msg: string): Promise<string> {
  let s = "";
  for (const b of await mac(key, msg)) s += String.fromCharCode(b);
  return btoa(s);
}
export function same(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export const rupees = (n: number) => n.toFixed(2);
export const paise = (n: number) => Math.round(n * 100);
export const plain = (s: string, max: number) => s.replace(/[^A-Za-z0-9 ]/g, " ").replace(/ +/g, " ").trim().slice(0, max);
export const lettersOnly = (s: string, max: number) => s.replace(/[^A-Za-z ]/g, " ").replace(/ +/g, " ").trim().slice(0, max);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function json(res: Response): Promise<Record<string, any>> {
  try { return (await res.json()) as Record<string, never>; } catch { return {}; }
}

// Runs the sends a few at a time (each is one short provider call).
export async function inChunks<T, R>(items: T[], size: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += size) out.push(...(await Promise.all(items.slice(i, i + size).map(fn))));
  return out;
}

// A refusal for one payment (bad details, wrong keys) is recorded as failed with the provider's words. A timeout, rate limit or server
// error is NOT recorded: the payment stays queued and is sent again under the same reference, which the provider de-duplicates.
export const unsure = (p: PayItem): Outcome => ({ id: p.id, status: "queued" });
export const definite = (status: number) => status >= 400 && status < 500 && status !== 408 && status !== 409 && status !== 429;
export async function safe(f: Fetcher, url: string, init: RequestInit): Promise<Response | null> {
  try { return await f(url, init); } catch { return null; }
}
