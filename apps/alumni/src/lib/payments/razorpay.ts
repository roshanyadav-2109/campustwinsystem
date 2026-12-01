import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import type { GatewayConnector, GatewayOrder, WebhookOutcome } from "./types";

// Razorpay on the institution's own merchant account.
//   config (public): { key_id }
//   secret (Vault):  { key_secret, webhook_secret }  (JSON)
const API = "https://api.razorpay.com/v1";
type Keys = { key_id: string; key_secret: string; webhook_secret?: string };
export type RazorpayPayment = { id: string; order_id: string; status: string; amount: number; currency: string; method?: string; fee?: number; created_at?: number; notes?: Record<string, string> };

export function razorpayKeys(o: Pick<GatewayOrder, "config" | "secret">): Keys | null {
  const keyId = String((o.config as { key_id?: string })?.key_id ?? "");
  let s: { key_secret?: string; webhook_secret?: string } = {};
  try { s = o.secret ? JSON.parse(o.secret) : {}; } catch { return null; }
  if (!keyId || !s.key_secret) return null;
  return { key_id: keyId, key_secret: s.key_secret, webhook_secret: s.webhook_secret };
}

export async function razorpayApi<T>(keys: Pick<Keys, "key_id" | "key_secret">, path: string, init?: { method?: string; body?: unknown }): Promise<{ ok: true; data: T } | { ok: false; status: number; error: string }> {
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

const hmac = (secret: string, text: string) => createHmac("sha256", secret).update(text).digest("hex");
export const same = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b ?? ""); return x.length === y.length && timingSafeEqual(x, y); };

/** The checkout's success post: order_id|payment_id signed with the key secret. */
export const razorpayPaymentSigned = (keySecret: string, orderId: string, paymentId: string, signature: string) =>
  same(hmac(keySecret, `${orderId}|${paymentId}`), signature);

function linkKey() {
  const k = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!k) throw new Error("server key missing");
  return createHmac("sha256", k).update("eternity-alumni:pay-link").digest();
}
/** Links the app makes itself (checkout page, return), signed so they cannot be altered. */
export const signLink = (publicId: string, ret: string) => createHmac("sha256", linkKey()).update(`${publicId}|${ret}`).digest("hex").slice(0, 32);
export const checkLink = (publicId: string, ret: string, sig: string) => same(signLink(publicId, ret), sig ?? "");
/** Only paths on this site may be returned to. */
export const safeReturn = (ret: string) => (/^\/[A-Za-z0-9/_\-?=&.%]*$/.test(ret) && !ret.startsWith("//") ? ret : "/home");

/** The payment as Razorpay has it, captured if it was only authorised; null if it is not money in hand (yet). */
export async function capturedPayment(keys: Pick<Keys, "key_id" | "key_secret">, paymentId: string): Promise<RazorpayPayment | null> {
  let p = await razorpayApi<RazorpayPayment>(keys, `/payments/${encodeURIComponent(paymentId)}`);
  if (!p.ok) throw new Error("payment not readable");
  if (p.data.status === "authorized") {
    const c = await razorpayApi<RazorpayPayment>(keys, `/payments/${encodeURIComponent(paymentId)}/capture`, { method: "POST", body: { amount: p.data.amount, currency: p.data.currency } });
    p = c.ok ? c : await razorpayApi<RazorpayPayment>(keys, `/payments/${encodeURIComponent(paymentId)}`);
    if (!p.ok) throw new Error("payment not readable");
  }
  return p.data.status === "captured" ? p.data : null;
}
export const paidOutcome = (publicId: string, pay: RazorpayPayment): WebhookOutcome => ({
  kind: "paid", publicId, paymentId: pay.id, amount: pay.amount / 100, providerOrderId: pay.order_id, method: pay.method,
  fee: pay.fee != null ? pay.fee / 100 : undefined, paidAt: pay.created_at ? new Date(pay.created_at * 1000).toISOString() : undefined,
});

const SETTING_UP = "Online payment is being set up. Please contact the alumni office.";

export const razorpay: GatewayConnector = {
  id: "razorpay",
  label: "Razorpay",
  async checkout(order, ctx) {
    const keys = razorpayKeys(order);
    if (!keys) return { ok: false, error: SETTING_UP };
    // test keys only in sandbox mode, live keys only in live mode
    if ((order.mode === "sandbox") !== keys.key_id.startsWith("rzp_test_")) return { ok: false, error: SETTING_UP };
    let orderId = order.provider_order_id;
    if (!orderId) {
      const r = await razorpayApi<{ id: string }>(keys, "/orders", { method: "POST", body: {
        amount: Math.round(Number(order.amount) * 100), currency: order.currency || "INR", receipt: order.public_id.slice(0, 40),
        notes: { public_id: order.public_id, purpose: order.purpose, institution: order.org_name.slice(0, 200) },
      } });
      if (!r.ok) return { ok: false, error: r.status === 401 ? SETTING_UP : "The payment could not be started. Please try again." };
      orderId = r.data.id;
    }
    const ret = safeReturn(ctx.returnPath);
    return { ok: true, providerOrderId: orderId, redirectUrl: `/give/pay/razorpay/${order.public_id}?r=${encodeURIComponent(ret)}&s=${signLink(order.public_id, ret)}` };
  },
  async verifyReturn(order, params): Promise<WebhookOutcome> {
    const keys = razorpayKeys(order);
    const payId = params.get("razorpay_payment_id") ?? "", ordId = params.get("razorpay_order_id") ?? "", sig = params.get("razorpay_signature") ?? "";
    if (!keys || !payId || !ordId || ordId !== order.provider_order_id || !razorpayPaymentSigned(keys.key_secret, ordId, payId, sig)) return { kind: "ignored" };
    const done = await capturedPayment(keys, payId);
    return done && done.order_id === order.provider_order_id ? paidOutcome(order.public_id, done) : { kind: "ignored" };
  },
  async webhook(request, lookup): Promise<WebhookOutcome> {
    const raw = await request.text();
    if (raw.length > 100_000) return { kind: "ignored" };
    const body = JSON.parse(raw) as { event: string; payload: { payment?: { entity: RazorpayPayment }; order?: { entity: { id: string; receipt?: string; notes?: Record<string, string> } }; refund?: { entity: { id: string; amount: number; payment_id: string; notes?: Record<string, string> } } } };
    const pay = body.payload?.payment?.entity;
    const publicId = pay?.notes?.public_id ?? body.payload?.order?.entity?.notes?.public_id ?? body.payload?.order?.entity?.receipt ?? body.payload?.refund?.entity?.notes?.public_id;
    if (!publicId || !/^[a-f0-9]{24}$/.test(publicId)) return { kind: "ignored" };
    const order = await lookup(publicId);
    if (!order) return { kind: "ignored" };
    const keys = razorpayKeys(order);
    if (!keys?.webhook_secret || !same(hmac(keys.webhook_secret, raw), request.headers.get("x-razorpay-signature") ?? "")) throw new Error("bad signature");
    // never the notice's own word: the payment is read back from Razorpay with this institution's key
    if (!order.provider_order_id) return { kind: "ignored" };
    if ((body.event === "payment.captured" || body.event === "order.paid" || body.event === "payment.authorized") && pay?.id) {
      const done = await capturedPayment(keys, pay.id);
      if (!done || done.order_id !== order.provider_order_id) return { kind: "ignored" };
      return paidOutcome(publicId, done);
    }
    if (body.event === "refund.processed" && body.payload?.refund?.entity) {
      const rf = body.payload.refund.entity;
      const r = await razorpayApi<{ id: string; amount: number; payment_id: string; status: string }>(keys, `/refunds/${encodeURIComponent(rf.id)}`);
      if (!r.ok || r.data.status !== "processed") throw new Error("refund not readable");
      const p2 = await razorpayApi<RazorpayPayment>(keys, `/payments/${encodeURIComponent(r.data.payment_id)}`);
      if (!p2.ok) throw new Error("payment not readable");
      if (p2.data.order_id !== order.provider_order_id) return { kind: "ignored" };
      return { kind: "refund", publicId, amount: r.data.amount / 100, ref: r.data.id };
    }
    return { kind: "ignored" };
  },
};
