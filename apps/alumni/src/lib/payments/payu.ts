import "server-only";
import { createHash } from "node:crypto";
import type { GatewayConnector, GatewayOrder, WebhookOutcome } from "./types";
import { same, safeReturn, signLink } from "./razorpay";

// PayU (hosted checkout) on the institution's own merchant account.
//   config (public): { key }     secret (Vault): { key_secret }  (the merchant salt)
// The payer is sent to PayU with a hashed form post; PayU posts the result to our return route with a reverse hash.
const SETTING_UP = "Online payment is being set up. Please contact the alumni office.";
const sha512 = (s: string) => createHash("sha512").update(s).digest("hex");
export const payuUrl = (mode: string) => (mode === "live" ? "https://secure.payu.in/_payment" : "https://test.payu.in/_payment");

function keys(o: Pick<GatewayOrder, "config" | "secret">) {
  const key = String((o.config as { key?: string })?.key ?? "");
  let s: { key_secret?: string } = {};
  try { s = o.secret ? JSON.parse(o.secret) : {}; } catch { return null; }
  return key && s.key_secret ? { key, salt: s.key_secret } : null;
}

const amountText = (a: number) => Number(a).toFixed(2);
const info = (o: GatewayOrder) => `${o.purpose} ${o.public_id}`.slice(0, 100);
const first = (o: GatewayOrder) => (o.payer_name || "Alumnus").replace(/[^A-Za-z0-9 ]/g, "").slice(0, 60) || "Alumnus";

/** The fields of the form we post to PayU (the checkout page renders them; the salt never leaves the server). */
export function payuForm(order: GatewayOrder, returnUrl: string): Record<string, string> | null {
  const k = keys(order);
  if (!k) return null;
  const f = { key: k.key, txnid: order.public_id, amount: amountText(order.amount), productinfo: info(order), firstname: first(order), email: order.payer_email || "noreply@example.com" };
  const hash = sha512(`${f.key}|${f.txnid}|${f.amount}|${f.productinfo}|${f.firstname}|${f.email}|||||||||||${k.salt}`);
  return { ...f, phone: (order.payer_phone || "").replace(/\D/g, "").slice(-10), surl: returnUrl, furl: returnUrl, hash };
}

function checkReverse(order: GatewayOrder, p: URLSearchParams): WebhookOutcome {
  const k = keys(order);
  if (!k) return { kind: "ignored" };
  const status = p.get("status") ?? "";
  const email = p.get("email") ?? "", fn = p.get("firstname") ?? "", pi = p.get("productinfo") ?? "", amount = p.get("amount") ?? "", txnid = p.get("txnid") ?? "";
  const reverse = sha512(`${k.salt}|${status}|||||||||||${email}|${fn}|${pi}|${amount}|${txnid}|${k.key}`);
  if (txnid !== order.public_id || !same(reverse, (p.get("hash") ?? "").toLowerCase())) throw new Error("bad signature");
  if (status !== "success") return { kind: "failed", publicId: order.public_id, reason: p.get("error_Message") ?? "The payment did not go through" };
  const method = (p.get("mode") ?? "").toLowerCase();
  return { kind: "paid", publicId: order.public_id, paymentId: p.get("mihpayid") ?? "", amount: Number(amount), providerOrderId: txnid,
    method: method === "upi" ? "upi" : method === "nb" ? "netbanking" : method === "cc" || method === "dc" ? "card" : undefined };
}

export const payu: GatewayConnector = {
  id: "payu",
  label: "PayU",
  async checkout(order, ctx) {
    if (!keys(order)) return { ok: false, error: SETTING_UP };
    const ret = safeReturn(ctx.returnPath);
    return { ok: true, providerOrderId: order.public_id, redirectUrl: `/give/pay/payu/${order.public_id}?r=${encodeURIComponent(ret)}&s=${signLink(order.public_id, ret)}` };
  },
  async verifyReturn(order, params) { return checkReverse(order, params); },
  async webhook(request, lookup): Promise<WebhookOutcome> {
    const raw = await request.text();
    if (raw.length > 100_000) return { kind: "ignored" };
    const p = new URLSearchParams(raw);
    const txnid = p.get("txnid") ?? "";
    if (!/^[a-f0-9]{24}$/.test(txnid)) return { kind: "ignored" };
    const order = await lookup(txnid);
    return order ? checkReverse(order, p) : { kind: "ignored" };
  },
};
