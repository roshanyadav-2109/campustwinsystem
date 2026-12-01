import "server-only";
import { createHmac } from "node:crypto";
import type { GatewayConnector, GatewayOrder, WebhookOutcome } from "./types";
import { same, safeReturn, signLink } from "./razorpay";

// Cashfree (PG API 2023-08-01) on the institution's own merchant account.
//   config (public): { app_id }     secret (Vault): { key_secret, webhook_secret? }  (webhook is signed with the key secret)
const SETTING_UP = "Online payment is being set up. Please contact the alumni office.";
const base = (mode: string) => (mode === "live" ? "https://api.cashfree.com/pg" : "https://sandbox.cashfree.com/pg");

function keys(o: Pick<GatewayOrder, "config" | "secret">) {
  const appId = String((o.config as { app_id?: string })?.app_id ?? "");
  let s: { key_secret?: string } = {};
  try { s = o.secret ? JSON.parse(o.secret) : {}; } catch { return null; }
  return appId && s.key_secret ? { appId, secret: s.key_secret } : null;
}

async function api<T>(o: GatewayOrder, path: string, init?: { method?: string; body?: unknown }): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  const k = keys(o);
  if (!k) return { ok: false, error: SETTING_UP };
  try {
    const res = await fetch(`${base(o.mode)}${path}`, {
      method: init?.method ?? "GET",
      headers: { "x-client-id": k.appId, "x-client-secret": k.secret, "x-api-version": "2023-08-01", "Content-Type": "application/json" },
      body: init?.body ? JSON.stringify(init.body) : undefined,
    });
    const json = (await res.json().catch(() => ({}))) as T & { message?: string };
    return res.ok ? { ok: true, data: json } : { ok: false, error: json.message ?? `Cashfree answered ${res.status}` };
  } catch { return { ok: false, error: "Cashfree could not be reached" }; }
}

type CfOrder = { order_id: string; order_amount: number; order_status: string; payment_session_id?: string };
type CfPayment = { cf_payment_id: string | number; payment_status: string; payment_amount: number; payment_method?: Record<string, unknown>; payment_time?: string };

/** The order as Cashfree has it: paid only when Cashfree says PAID and the amount is ours. */
async function paidOrder(order: GatewayOrder): Promise<WebhookOutcome> {
  const o = await api<CfOrder>(order, `/orders/${encodeURIComponent(order.public_id)}`);
  if (!o.ok || o.data.order_status !== "PAID") return { kind: "ignored" };
  const p = await api<CfPayment[]>(order, `/orders/${encodeURIComponent(order.public_id)}/payments`);
  const ok = p.ok ? p.data.find((x) => x.payment_status === "SUCCESS") : undefined;
  if (!ok) return { kind: "ignored" };
  const method = Object.keys(ok.payment_method ?? {})[0] ?? undefined;
  return { kind: "paid", publicId: order.public_id, paymentId: String(ok.cf_payment_id), amount: Number(ok.payment_amount), providerOrderId: order.public_id, method: method === "netbanking" ? "netbanking" : method, paidAt: ok.payment_time };
}

export const cashfree: GatewayConnector = {
  id: "cashfree",
  label: "Cashfree",
  async checkout(order, ctx) {
    if (!keys(order)) return { ok: false, error: SETTING_UP };
    const ret = safeReturn(ctx.returnPath);
    const s = signLink(order.public_id, ret);
    const r = await api<CfOrder>(order, "/orders", { method: "POST", body: {
      order_id: order.public_id, order_amount: Number(order.amount), order_currency: order.currency || "INR",
      customer_details: { customer_id: order.public_id.slice(0, 20), customer_email: order.payer_email || "noreply@example.com", customer_phone: (order.payer_phone || "").replace(/\D/g, "").slice(-10).padStart(10, "9") },
      order_meta: { return_url: `${ctx.origin}/api/pay/return/${order.public_id}?r=${encodeURIComponent(ret)}&s=${s}` },
    } });
    if (!r.ok || !r.data.payment_session_id) return { ok: false, error: "The payment could not be started. Please try again." };
    return { ok: true, providerOrderId: order.public_id, redirectUrl: `/give/pay/cashfree/${order.public_id}?r=${encodeURIComponent(ret)}&s=${s}&ps=${encodeURIComponent(r.data.payment_session_id)}` };
  },
  async verifyReturn(order) { return paidOrder(order); },
  async webhook(request, lookup): Promise<WebhookOutcome> {
    const raw = await request.text();
    if (raw.length > 100_000) return { kind: "ignored" };
    const body = JSON.parse(raw) as { data?: { order?: { order_id?: string } } };
    const publicId = body.data?.order?.order_id ?? "";
    if (!/^[a-f0-9]{24}$/.test(publicId)) return { kind: "ignored" };
    const order = await lookup(publicId);
    const k = order && keys(order);
    if (!order || !k) return { kind: "ignored" };
    const ts = request.headers.get("x-webhook-timestamp") ?? "";
    const sig = createHmac("sha256", k.secret).update(ts + raw).digest("base64");
    if (!same(sig, request.headers.get("x-webhook-signature") ?? "")) throw new Error("bad signature");
    return paidOrder(order);   // the notice is only a nudge: the order is read back from Cashfree
  },
};
