import "server-only";
import { gwFetch } from "./relay";
import { GATEWAY_FIELDS } from "./choices";
import type { HostedGateway, Keys } from "./hosted";
import { ATTEMPTS, attemptId, orderOf, paytmChecksum, paytmRead, type Answer } from "./answers";

// Paytm Payment Gateway, on the institution's own account.
//   config: { merchant_id }   secret: { merchant_key }
// Spec (checked 27 Dec 2026): paytmpayments.com/docs/jscheckout-initiate-payment, /docs/show-payment-page,
// /docs/jscheckout-verify-payment, /docs/api/v3/transaction-status-api, /docs/checksum-implementation. The guides, the go-live
// page and the Postman page use securestage.paytmpayments.com for tests; one API page still shows securegw-stage.
// We ask Paytm for a transaction token, send the payer to its page by a form, and read the result from its Transaction Status
// API. An order number can be used once at Paytm, so a new try after a declined one gets "_2", "_3"...
export const paytmHost = (mode: string) => (mode === "test" ? "https://securestage.paytmpayments.com" : "https://secure.paytmpayments.com");

async function call(mode: string, keys: Keys, path: string, body: Record<string, unknown>): Promise<unknown> {
  const text = JSON.stringify(body);   // the signature covers exactly these characters
  try {
    const r = await gwFetch(`${paytmHost(mode)}${path}`, {
      method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: `{"body":${text},"head":{"signature":${JSON.stringify(paytmChecksum(text, keys.secret.merchant_key))}}}`,
      signal: AbortSignal.timeout(15000),
    });
    return r.ok ? await r.json().catch(() => null) : null;
  } catch { return null; }
}
type Init = { body?: { resultInfo?: { resultStatus?: string; resultCode?: string; resultMsg?: string }; txnToken?: string } } | null;
const initiate = (mode: string, keys: Keys, orderId: string, amount: number, callbackUrl: string) =>
  call(mode, keys, `/theia/api/v1/initiateTransaction?mid=${encodeURIComponent(keys.config.merchant_id)}&orderId=${orderId}`, {
    requestType: "Payment", mid: keys.config.merchant_id, websiteName: mode === "test" ? "WEBSTAGING" : "DEFAULT", orderId,
    callbackUrl, txnAmount: { value: amount.toFixed(2), currency: "INR" }, userInfo: { custId: `p${orderId.slice(0, 20)}` },
  }) as Promise<Init>;
const status = async (mode: string, keys: Keys, orderId: string, amount: number): Promise<Answer> =>
  paytmRead(await call(mode, keys, "/v3/order/status", { mid: keys.config.merchant_id, orderId }), { orderId, mid: keys.config.merchant_id, amount });

/** The return address as a path, as some gateways do not take a query string. */
function pathBack(callbackUrl: string): string {
  const u = new URL(callbackUrl);
  const o = u.searchParams.get("o"), s = u.searchParams.get("s"), r = u.searchParams.get("r");
  if (!o || !s) return callbackUrl;   // already a plain path (Admissions)
  return `${u.origin}/api/payments/back/paytm/${o}/${s}${r?.startsWith("/") ? r : "/dashboard/fees"}`;
}
const keyOk = (k: Keys) => Buffer.byteLength(k.secret.merchant_key, "utf8") === 16;
const NOT_STARTED = "The payment could not be started. Please try again shortly, or pay at the office.";

export const paytm: HostedGateway = {
  id: "paytm",
  label: "Paytm",
  fields: GATEWAY_FIELDS.paytm,
  async start(order, keys, ctx) {
    if (!keyOk(keys)) return { ok: false, error: "Online payment is being set up at your institution. Please pay at the office for now." };
    const amount = Number(order.amount), mid = keys.config.merchant_id;
    for (let n = 1; n <= ATTEMPTS; n++) {
      const orderId = attemptId(order.public_id, n, "_");
      const s = await status(order.mode, keys, orderId, amount);
      if (s.status === "paid") return { ok: false, error: "This payment is already complete." };
      if (s.status === "pending") return { ok: false, error: "Your last try is still being confirmed by the bank. Please check again in a few minutes." };
      if (s.status === "failed") continue;
      if (s.status === "unknown") return { ok: false, error: NOT_STARTED };
      const j = await initiate(order.mode, keys, orderId, amount, pathBack(ctx.callbackUrl));
      const token = j?.body?.txnToken;
      if (j?.body?.resultInfo?.resultStatus !== "S" || !token) return { ok: false, error: NOT_STARTED };
      return { ok: true, step: { kind: "post", action: `${paytmHost(order.mode)}/theia/api/v1/showPaymentPage?mid=${encodeURIComponent(mid)}&orderId=${orderId}`, fields: { mid, orderId, txnToken: token } } };
    }
    return { ok: false, error: "Too many tries on this bill today. Please pay at the office." };
  },
  async verify(order, keys) {
    if (!keyOk(keys)) return { status: "unknown" };
    let last: Answer = { status: "unknown" };
    // attempts are made one after another, so the first one Paytm does not know ends the search
    for (let n = 1; n <= ATTEMPTS; n++) {
      const s = await status(order.mode, keys, attemptId(order.public_id, n, "_"), Number(order.amount));
      if (s.status === "none") break;
      last = s;
      if (s.status !== "failed") break;
    }
    return last.status === "none" ? { status: "unknown" } : last;
  },
  noticeOrderId(raw) {
    return orderOf(new URLSearchParams(raw).get("ORDERID") ?? "");
  },
  async test(keys, mode) {
    if (!keyOk(keys)) return { ok: false, error: "A Paytm merchant key has 16 characters. Copy it again from the Paytm dashboard." };
    // a Rs 1 payment token is asked for: it checks the merchant ID and the key, and nothing is charged
    const j = await initiate(mode, keys, `ctcheck${Date.now()}`, 1, "https://campustwin.org/");
    const i = j?.body?.resultInfo;
    if (!i) return { ok: false, error: "Paytm could not be reached. Try again shortly." };
    return i.resultStatus === "S" ? { ok: true } : { ok: false, error: `Paytm did not accept these keys (code ${String(i.resultCode ?? "").slice(0, 12)}). Check the merchant ID, the merchant key and test or live mode.` };
  },
};
