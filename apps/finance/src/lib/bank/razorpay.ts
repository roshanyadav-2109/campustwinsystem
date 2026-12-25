import "server-only";
import { gwFetch } from "@/lib/gateway-relay";

// Razorpay Payment Links through the CUSTOMER'S OWN keys. Links only: no order, no settlement, no money passes through Eternity.
// Endpoints (Razorpay docs, Payment Links): POST /v1/payment_links, GET /v1/payment_links/:id, POST /v1/payment_links/:id/cancel.
export type Creds = { key_id: string; secrets: { key_secret?: string; webhook_secret?: string }; mode: "test" | "live"; enabled: boolean };
const BASE = "https://api.razorpay.com/v1";
const auth = (c: Creds) => "Basic " + btoa(`${c.key_id}:${c.secrets.key_secret ?? ""}`);

type Answer = { ok: true; body: Record<string, any> } | { ok: false; error: string }; // eslint-disable-line @typescript-eslint/no-explicit-any
async function call(c: Creds, method: "GET" | "POST", path: string, body?: unknown): Promise<Answer> {
  try {
    const res = await gwFetch(BASE + path, { method, headers: { Authorization: auth(c), "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    const j = (await res.json().catch(() => ({}))) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
    if (!res.ok) return { ok: false, error: String(j?.error?.description ?? "Razorpay did not accept the request.").slice(0, 280) };
    return { ok: true, body: j };
  } catch {
    return { ok: false, error: "Could not reach Razorpay. Try again." };
  }
}

export async function createPaymentLink(c: Creds, p: { amount: number; reference: string; description: string; name: string; email?: string | null; phone?: string | null; expiresAt?: string | null }) {
  const body: Record<string, unknown> = {
    amount: Math.round(p.amount * 100), currency: "INR", accept_partial: false, reference_id: p.reference, description: p.description.slice(0, 200),
    customer: { name: p.name, ...(p.email ? { email: p.email } : {}), ...(p.phone ? { contact: p.phone } : {}) },
    notify: { sms: !!p.phone, email: !!p.email }, reminder_enable: true,
  };
  if (p.expiresAt) body.expire_by = Math.floor(new Date(p.expiresAt).getTime() / 1000);
  return call(c, "POST", "/payment_links", body);
}
export const fetchPaymentLink = (c: Creds, rzpId: string) => call(c, "GET", `/payment_links/${encodeURIComponent(rzpId)}`);
export const cancelPaymentLink = (c: Creds, rzpId: string) => call(c, "POST", `/payment_links/${encodeURIComponent(rzpId)}/cancel`);
export const pingGateway = (c: Creds) => call(c, "GET", "/payment_links?count=1");

// Razorpay signs the raw body with the webhook secret (HMAC-SHA256, hex).
export async function verifySignature(raw: string, signature: string | null, secret: string): Promise<boolean> {
  if (!signature || !secret) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(raw)));
  const hex = Array.from(mac, (b) => b.toString(16).padStart(2, "0")).join("");
  if (hex.length !== signature.length) return false;
  let d = 0;
  for (let i = 0; i < hex.length; i++) d |= hex.charCodeAt(i) ^ signature.charCodeAt(i);
  return d === 0;
}
