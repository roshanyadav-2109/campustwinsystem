import "server-only";
import { headers } from "next/headers";
import { CONNECTORS } from "./connectors";
import { safeReturn } from "./razorpay";
import { payService, rpc } from "./service";
import type { GatewayOrder, Payer, PayPurpose, PaymentStatus, StartResult, WebhookOutcome } from "./types";

export type { GatewayOrder, Payer, PayPurpose, PaymentStatus, StartResult, WebhookOutcome } from "./types";
export { CONNECTORS } from "./connectors";
export { GATEWAY_CHOICES } from "./choices";

/** The page's origin (the Worker sits behind the alumni.campustwin.org route). */
async function origin(): Promise<string> {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
  return `${/^localhost|^127\./.test(host) ? "http" : "https"}://${host}`;
}

/** Is online payment switched on for this institution? Safe for public pages. */
export async function gatewayStatus(orgId: string): Promise<{ on: boolean; provider?: string; mode?: string }> {
  const { data } = await rpc<{ on: boolean; provider?: string; mode?: string }>(payService(), "gateway_status", { p_org: orgId });
  return data ?? { on: false };
}

/**
 * Start a payment and get where to send the payer.
 *   donation: refId = campaign id, amount = what the donor chose, payer.meta = donor details
 *   ticket:   refId = registration id (package C); amount is ignored, it is taken from the registration in the database
 * `db` is the signed-in person's client (members, staff). Without `db`, pass guest: true (public give page, public
 * event page): the Worker then calls the service-only guest function, and the payer needs a name and email.
 * `returnPath` is a path on this site; the payer comes back to it with ?pay=paid|pending|failed&ref=<publicId>.
 */
export async function startPayment(i: {
  db?: unknown; guest?: boolean; orgId: string; purpose: PayPurpose; refId: number | null; amount: number; payer: Payer; returnPath: string;
}): Promise<StartResult> {
  if (!i.db && !i.guest) return { ok: false, error: "Sign in to continue" };
  const args = { p_org: i.orgId, p_purpose: i.purpose, p_ref_id: i.refId, p_amount: i.amount, p_payer: { ...i.payer, meta: i.payer.meta ?? {} } };
  const made = await rpc<{ public_id: string }[]>(i.db ?? payService(), i.db ? "create_payment" : "create_payment_guest", args);
  if (made.error || !made.data?.[0]) return { ok: false, error: friendly(made.error) };
  const publicId = made.data[0].public_id;
  const svc = payService();
  const o = await rpc<GatewayOrder[]>(svc, "payment_for_gateway", { p_public_id: publicId });
  const order = o.data?.[0];
  const conn = order && CONNECTORS[order.provider];
  if (!order || !conn) return { ok: false, error: "Online payment is not set up yet. Please contact the alumni office." };
  const res = await conn.checkout(order, { origin: await origin(), returnPath: safeReturn(i.returnPath) });
  if (!res.ok) { await rpc(svc, "fail_payment", { p_public_id: publicId, p_reason: res.error }); return { ok: false, error: res.error }; }
  if (res.providerOrderId) await rpc(svc, "set_payment_ref", { p_public_id: publicId, p_provider_order_id: res.providerOrderId });
  return { ok: true, publicId, redirectUrl: res.redirectUrl };
}

/** Where a payment stands (service side: use after the payer returns, and from package C's pages). */
export async function paymentStatus(publicId: string): Promise<PaymentStatus | null> {
  if (!/^[a-f0-9]{24}$/.test(publicId)) return null;
  const { data } = await rpc<PaymentStatus[]>(payService(), "payment_status", { p_public_id: publicId });
  return data?.[0] ?? null;
}

/** Record what the gateway proved. Idempotent: a repeat gives the same answer. */
export async function recordOutcome(o: WebhookOutcome): Promise<{ ok: boolean; message: string }> {
  const svc = payService();
  if (o.kind === "paid") {
    const { data, error } = await rpc<{ ok: boolean; message: string }[]>(svc, "complete_payment", {
      p_public_id: o.publicId, p_provider_payment_id: o.paymentId, p_amount: o.amount,
      p_raw: { method: o.method ?? null, fee: o.fee ?? null, paid_at: o.paidAt ?? null, provider_order_id: o.providerOrderId ?? null },
    });
    return data?.[0] ?? { ok: false, message: error ?? "Not recorded" };
  }
  if (o.kind === "refund") {
    const { data, error } = await rpc<{ ok: boolean; message: string }[]>(svc, "refund_payment", {
      p_public_id: o.publicId, p_amount: o.amount, p_ref: o.ref, p_reason: o.chargeback ? "Chargeback" : "Refunded by the gateway",
    });
    return data?.[0] ?? { ok: false, message: error ?? "Not recorded" };
  }
  if (o.kind === "failed") { await rpc(svc, "fail_payment", { p_public_id: o.publicId, p_reason: o.reason }); return { ok: true, message: "Failed" }; }
  return { ok: true, message: "Ignored" };
}

function friendly(e: string | null): string {
  if (!e) return "The payment could not be started.";
  // database messages written for people pass through; anything else is generic
  return /^[A-Z][^_]{3,200}$/.test(e) && !/(violates|function|relation|column|syntax)/i.test(e) ? e : "The payment could not be started.";
}
