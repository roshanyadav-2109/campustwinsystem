import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

// Razorpay, on the institution's own merchant account (ported from CampusTwin's connector). The keys come from Finance's gateway setup:
//   config (public): { key_id }     secret: JSON { key_secret, webhook_secret }
const API = "https://api.razorpay.com/v1";
export type Keys = { key_id: string; key_secret: string };
export type RazorpayPayment = { id: string; order_id: string; status: string; amount: number; currency: string; method?: string; fee?: number; created_at?: number };
export type GatewayOrder = { config?: unknown; secret?: string | null };

export function razorpayKeys(o: GatewayOrder): Keys | null {
  const keyId = String((o.config as { key_id?: string } | null)?.key_id ?? "");
  let s: { key_secret?: string } = {};
  try { s = o.secret ? JSON.parse(o.secret) : {}; } catch { return null; }
  if (!keyId || !s.key_secret) return null;
  return { key_id: keyId, key_secret: s.key_secret };
}

export async function razorpayApi<T>(keys: Keys, path: string, init?: { method?: string; body?: unknown }): Promise<{ ok: true; data: T } | { ok: false; status: number; error: string }> {
  let res: Response;
  try {
    res = await fetch(`${API}${path}`, {
      method: init?.method ?? "GET",
      headers: { Authorization: `Basic ${Buffer.from(`${keys.key_id}:${keys.key_secret}`).toString("base64")}`, ...(init?.body ? { "Content-Type": "application/json" } : {}) },
      body: init?.body ? JSON.stringify(init.body) : undefined,
    });
  } catch { return { ok: false, status: 0, error: "Razorpay could not be reached" }; }
  const json = (await res.json().catch(() => ({}))) as { error?: { description?: string } } & T;
  if (!res.ok) return { ok: false, status: res.status, error: json?.error?.description ?? `Razorpay answered ${res.status}` };
  return { ok: true, data: json };
}

const same = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b ?? ""); return x.length === y.length && timingSafeEqual(x, y); };
/** The checkout's success post: order_id|payment_id signed with the key secret (constant-time compare). */
export function razorpayPaymentSigned(keySecret: string, orderId: string, paymentId: string, signature: string) {
  return same(createHmac("sha256", keySecret).update(`${orderId}|${paymentId}`).digest("hex"), signature);
}

/** The payment as Razorpay has it, captured if it was only authorised; null if it is not money in hand (yet). Throws if it cannot be read. */
export async function capturedPayment(keys: Keys, paymentId: string): Promise<RazorpayPayment | null> {
  let p = await razorpayApi<RazorpayPayment>(keys, `/payments/${encodeURIComponent(paymentId)}`);
  if (!p.ok) throw new Error("payment not readable");
  if (p.data.status === "authorized") {
    const c = await razorpayApi<RazorpayPayment>(keys, `/payments/${encodeURIComponent(paymentId)}/capture`, { method: "POST", body: { amount: p.data.amount, currency: p.data.currency } });
    p = c.ok ? c : await razorpayApi<RazorpayPayment>(keys, `/payments/${encodeURIComponent(paymentId)}`);
    if (!p.ok) throw new Error("payment not readable");
  }
  return p.data.status === "captured" ? p.data : null;
}
