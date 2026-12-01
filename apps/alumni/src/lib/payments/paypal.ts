import "server-only";
import type { GatewayConnector, GatewayOrder } from "./types";
import { safeReturn, signLink } from "./razorpay";

// PayPal (Orders v2, capture on return) on the institution's own business account, for alumni abroad.
//   config (public): { client_id }     secret (Vault): { key_secret }  (the client secret)
// Money moves only when WE capture the approved order on the payer's return, so no webhook is needed.
// Amounts are in rupees (the database row); PayPal must be enabled for INR on the institution's account.
// Foreign donors are still refused unless the issuing entity is FCRA-registered (database rule).
const SETTING_UP = "Online payment is being set up. Please contact the alumni office.";
const base = (mode: string) => (mode === "live" ? "https://api-m.paypal.com" : "https://api-m.sandbox.paypal.com");

function keys(o: Pick<GatewayOrder, "config" | "secret">) {
  const id = String((o.config as { client_id?: string })?.client_id ?? "");
  let s: { key_secret?: string } = {};
  try { s = o.secret ? JSON.parse(o.secret) : {}; } catch { return null; }
  return id && s.key_secret ? { id, secret: s.key_secret } : null;
}

async function token(o: GatewayOrder): Promise<string | null> {
  const k = keys(o);
  if (!k) return null;
  try {
    const res = await fetch(`${base(o.mode)}/v1/oauth2/token`, {
      method: "POST", headers: { Authorization: `Basic ${Buffer.from(`${k.id}:${k.secret}`).toString("base64")}`, "Content-Type": "application/x-www-form-urlencoded" },
      body: "grant_type=client_credentials",
    });
    const j = (await res.json().catch(() => ({}))) as { access_token?: string };
    return res.ok ? j.access_token ?? null : null;
  } catch { return null; }
}

async function call<T>(o: GatewayOrder, tok: string, path: string, body?: unknown): Promise<{ ok: boolean; data: T }> {
  const res = await fetch(`${base(o.mode)}${path}`, { method: body === undefined ? "GET" : "POST", headers: { Authorization: `Bearer ${tok}`, "Content-Type": "application/json", "PayPal-Request-Id": `${o.public_id}${path.endsWith("capture") ? "-c" : ""}` }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { ok: res.ok, data: (await res.json().catch(() => ({}))) as T };
}

export const paypal: GatewayConnector = {
  id: "paypal",
  label: "PayPal",
  async checkout(order, ctx) {
    const tok = await token(order);
    if (!tok) return { ok: false, error: SETTING_UP };
    const ret = safeReturn(ctx.returnPath);
    const link = `${ctx.origin}/api/pay/return/${order.public_id}?r=${encodeURIComponent(ret)}&s=${signLink(order.public_id, ret)}`;
    const r = await call<{ id?: string; links?: { rel: string; href: string }[] }>(order, tok, "/v2/checkout/orders", {
      intent: "CAPTURE",
      purchase_units: [{ reference_id: order.public_id, custom_id: order.public_id, description: order.org_name.slice(0, 120), amount: { currency_code: order.currency || "INR", value: Number(order.amount).toFixed(2) } }],
      payment_source: { paypal: { experience_context: { return_url: link, cancel_url: link, user_action: "PAY_NOW", brand_name: order.org_name.slice(0, 100) } } },
    });
    const approve = r.data.links?.find((l) => l.rel === "payer-action" || l.rel === "approve")?.href;
    if (!r.ok || !r.data.id || !approve || !approve.startsWith("https://")) return { ok: false, error: "The payment could not be started. Please try again." };
    return { ok: true, providerOrderId: r.data.id, redirectUrl: `/give/pay/paypal/${order.public_id}?r=${encodeURIComponent(ret)}&s=${signLink(order.public_id, ret)}&go=${encodeURIComponent(approve)}` };
  },
  async verifyReturn(order, params) {
    // the order id on the return must be the one we made; the capture is read from PayPal itself
    if (!order.provider_order_id || params.get("token") !== order.provider_order_id) return { kind: "ignored" };
    const tok = await token(order);
    if (!tok) return { kind: "ignored" };
    type Cap = { status?: string; purchase_units?: { payments?: { captures?: { id: string; status: string; amount: { value: string; currency_code: string } }[] } }[] };
    let o = await call<Cap>(order, tok, `/v2/checkout/orders/${encodeURIComponent(order.provider_order_id)}`);
    if (o.ok && o.data.status === "APPROVED") o = await call<Cap>(order, tok, `/v2/checkout/orders/${encodeURIComponent(order.provider_order_id)}/capture`, {});
    const cap = o.ok && o.data.status === "COMPLETED" ? o.data.purchase_units?.[0]?.payments?.captures?.find((c) => c.status === "COMPLETED") : undefined;
    if (!cap || cap.amount.currency_code !== (order.currency || "INR")) return { kind: "ignored" };
    return { kind: "paid", publicId: order.public_id, paymentId: cap.id, amount: Number(cap.amount.value), providerOrderId: order.provider_order_id, method: "paypal" };
  },
  // PayPal sends us no notice here, so a refund made in the PayPal dashboard is read back from the order.
  async readback(order) {
    if (!order.provider_order_id) return [];
    const tok = await token(order);
    if (!tok) return [];
    type Ord = { purchase_units?: { payments?: { refunds?: { id: string; status: string; amount: { value: string; currency_code: string } }[] } }[] };
    const o = await call<Ord>(order, tok, `/v2/checkout/orders/${encodeURIComponent(order.provider_order_id)}`);
    if (!o.ok) return [];
    const refunds = o.data.purchase_units?.[0]?.payments?.refunds ?? [];
    return refunds.filter((r) => r.status === "COMPLETED" && r.amount.currency_code === (order.currency || "INR"))
      .map((r) => ({ kind: "refund" as const, publicId: order.public_id, amount: Number(r.amount.value), ref: r.id }));
  },
};
