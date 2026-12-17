import "server-only";
import { GATEWAY_FIELDS } from "@/lib/payments/choices";
import type { HostedGateway, Keys, Verified } from "@/lib/payments/hosted";
import type { GatewayOrder } from "@/lib/payments/gateways";

// HDFC SmartGateway (Juspay HyperCheckout, Basic Auth), on the institution's own HDFC merchant account.
//   config: { merchant_id, reseller_id }   secret: { api_key }
// Spec: smartgateway.hdfcbank.com/docs/smartgateway-api-ref-basicauth (Session API, Order Status API, Handling
// Payment Response, Test Resources; checked 29 Nov 2026). HDFC's order id must be under 21 alphanumeric characters,
// so ours is the first 20 of the payment's id; the full id travels in udf1 (for notices). The return address may not
// carry a query string, so it is a path (/api/payments/back/hdfc/...). A payment counts only when the Order Status
// API says CHARGED for the bill's amount.
const base = (mode: string) => (mode === "test" ? "https://smartgateway.hdfcuat.bank.in" : "https://smartgateway.hdfc.bank.in");
export const hdfcOrderId = (publicId: string) => publicId.slice(0, 20);
const clean = (s: string, n: number) => s.replace(/[^A-Za-z0-9 ().\-_]/g, "").trim().slice(0, n);

async function call<T>(mode: string, keys: Keys, path: string, customer: string, body?: unknown): Promise<{ ok: true; data: T } | { ok: false; status: number; error: string }> {
  try {
    const r = await fetch(`${base(mode)}${path}`, {
      method: body ? "POST" : "GET",
      headers: { Authorization: `Basic ${btoa(`${keys.secret.api_key}:`)}`, "x-merchantid": keys.config.merchant_id, "x-customerid": customer,
        "x-resellerid": keys.config.reseller_id, "Content-Type": "application/json", Accept: "application/json" },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15000),
    });
    const j = (await r.json().catch(() => ({}))) as T & { error_message?: string; error_code?: string };
    return r.ok ? { ok: true, data: j } : { ok: false, status: r.status, error: (j as { error_message?: string }).error_message ?? `HDFC answered ${r.status}` };
  } catch { return { ok: false, status: 0, error: "HDFC SmartGateway could not be reached" }; }
}

/** The callback the framework gives (…/api/payments/return/hdfc?o=&r=&s=) as a path, since HDFC refuses query strings. */
export function pathCallback(callbackUrl: string): string {
  const u = new URL(callbackUrl);
  const o = u.searchParams.get("o") ?? "", s = u.searchParams.get("s") ?? "", r = u.searchParams.get("r") ?? "/dashboard/fees";
  return `${u.origin}/api/payments/back/hdfc/${o}/${s}${r.startsWith("/") ? r : `/${r}`}`;
}

const customerOf = (o: GatewayOrder) => `ct${o.public_id.slice(0, 16)}`;
const phone = (o: GatewayOrder) => { const d = (o.payer_phone ?? "").replace(/\D/g, "").slice(-10); return d.length === 10 ? d : "9999999999"; };

type Order = { status?: string; amount?: number | string; order_id?: string; txn_id?: string; id?: string; payment_method_type?: string; payment_method?: string;
  date_created?: string; udf1?: string; txn_detail?: { status?: string; error_message?: string }; payment_gateway_response?: { resp_message?: string } };

export const hdfc: HostedGateway = {
  id: "hdfc",
  label: "HDFC SmartGateway",
  fields: GATEWAY_FIELDS.hdfc,
  async start(order, keys, ctx) {
    type S = { payment_links?: { web?: string } | string; status?: string };
    const ret = ctx.callbackUrl;   // Admissions' return address is a plain path (no query string), as HDFC wants
    if (ret.length > 250) return { ok: false, error: "The payment could not be started. Please pay at the office." };
    const s = await call<S>(order.mode, keys, "/session", customerOf(order), {
      order_id: hdfcOrderId(order.public_id), amount: Number(order.amount).toFixed(2), customer_id: customerOf(order),
      customer_email: (order.payer_email ?? "").slice(0, 100) || "noreply@campustwin.org", customer_phone: phone(order),
      payment_page_client_id: order.mode === "test" ? "hdfcmaster" : keys.config.merchant_id, action: "paymentPage", return_url: ret,
      description: clean(`Fees ${order.student_name}`, 100) || "Fees", first_name: clean(order.payer_name ?? order.student_name, 60) || "Payer",
      currency: order.currency || "INR", udf1: order.public_id,
    });
    if (!s.ok) {
      console.log("hdfc session", s.status);
      return { ok: false, error: s.status === 401 ? "Online payment is being set up at your institution. Please pay at the office for now." : "The payment could not be started. Please try again shortly." };
    }
    const link = typeof s.data.payment_links === "string" ? s.data.payment_links : s.data.payment_links?.web;
    if (!link || !/^https:\/\//.test(link)) return { ok: false, error: "The payment could not be started. Please try again shortly." };
    return { ok: true, step: { kind: "redirect", url: link }, providerOrderId: hdfcOrderId(order.public_id) };
  },
  async verify(order, keys): Promise<Verified> {
    const r = await call<Order>(order.mode, keys, `/orders/${hdfcOrderId(order.public_id)}`, customerOf(order));
    if (!r.ok) return r.status === 404 ? { status: "failed", reason: "The payment was not completed" } : { status: "unknown" };
    const o = r.data, st = (o.status ?? "").toUpperCase();
    // the order must be ours (udf1 carries the full id) and for the bill's amount
    if (o.udf1 && o.udf1 !== order.public_id) return { status: "unknown" };
    if (st === "CHARGED") {
      const amt = Number(o.amount);
      if (!Number.isFinite(amt) || amt.toFixed(2) !== Number(order.amount).toFixed(2)) return { status: "unknown" };
      return { status: "paid", paymentId: String(o.txn_id || o.id || hdfcOrderId(order.public_id)), amount: amt, providerOrderId: hdfcOrderId(order.public_id),
        method: (o.payment_method_type ?? "").toLowerCase() || undefined, paidAt: o.date_created ? new Date(o.date_created).toISOString() : undefined };
    }
    if (["PENDING_VBV", "AUTHORIZING", "PENDING"].includes(st)) return { status: "pending" };
    if (["AUTHENTICATION_FAILED", "AUTHORIZATION_FAILED", "JUSPAY_DECLINED", "FAILED"].includes(st))
      return { status: "failed", reason: o.txn_detail?.error_message || o.payment_gateway_response?.resp_message || "The payment did not go through" };
    // NEW (not paid yet, the payer may still be on the payment page) and anything else: not decided
    return { status: "unknown" };
  },
  // notices (webhooks) are JSON: { event_name, content: { order: { order_id, udf1, ... } } }; only a signal to re-check
  noticeOrderId(raw, type) {
    if (!type.includes("json")) return null;
    try { const j = JSON.parse(raw) as { content?: { order?: { udf1?: string } } }; return j.content?.order?.udf1 ?? null; } catch { return null; }
  },
  async test(keys, mode) {
    const r = await call<Order>(mode, keys, "/orders/campustwincheck01", "campustwincheck");
    if (r.ok || r.status === 404 || r.status === 400) return { ok: true };
    if (r.status === 401 || r.status === 403) return { ok: false, error: "HDFC SmartGateway did not accept these keys. Check the merchant id, the API key and test or live mode." };
    return { ok: false, error: `HDFC SmartGateway could not be reached (${r.error}). Try again shortly.` };
  },
};
