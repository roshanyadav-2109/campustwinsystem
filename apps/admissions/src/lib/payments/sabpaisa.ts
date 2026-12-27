import "server-only";
import { gwFetch } from "./relay";
import { GATEWAY_FIELDS } from "./choices";
import type { HostedGateway, Keys } from "./hosted";
import { ATTEMPTS, attemptId, orderOf, sabpaisaChecksum, sabpaisaRead, together, type Answer } from "./answers";

// SabPaisa Payment Gateway 3.0, on the institution's own account.
//   config: { merchant_id }  (SabPaisa's client code)   secret: { api_key, secret_key }
// Spec (checked 27 Dec 2026): devdocs.sabpaisa.in/quick-start, /api-reference and /sandbox. We create a payment session, send the
// payer to the checkout address SabPaisa returns, and read the result from its Transaction Enquiry API; what comes back with the
// payer is ignored. A transaction number can be used once, so a new try gets "-2", "-3"...
const base = (mode: string) => (mode === "test" ? "https://staging-sb-merchant-api.sabpaisa.in" : "https://merchant-api.sabpaisa.in");

async function call(mode: string, keys: Keys, path: string, body: unknown): Promise<{ http: number; json: unknown }> {
  try {
    const r = await gwFetch(`${base(mode)}${path}`, {
      method: "POST", headers: { "X-Api-Key": keys.secret.api_key, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body), signal: AbortSignal.timeout(15000),
    });
    return { http: r.status, json: await r.json().catch(() => null) };
  } catch { return { http: 0, json: null }; }
}
const enquire = async (mode: string, keys: Keys, txnId: string, amount: number): Promise<Answer> => {
  const r = await call(mode, keys, "/api/v2/payments/enquiry", { clientCode: keys.config.merchant_id, merchantTxnId: txnId });
  return sabpaisaRead(r.http, r.json, { txnId, merchantId: keys.config.merchant_id, amount });
};
type Made = { checkoutUrl?: unknown; clientSecret?: unknown; merchantTxnId?: unknown; error?: { code?: unknown } } | null;

/** The return address as a path: SabPaisa adds its own query to it. */
function pathBack(callbackUrl: string): string {
  const u = new URL(callbackUrl);
  const o = u.searchParams.get("o"), s = u.searchParams.get("s"), r = u.searchParams.get("r");
  if (!o || !s) return callbackUrl;   // already a plain path (Admissions)
  return `${u.origin}/api/payments/back/sabpaisa/${o}/${s}${r?.startsWith("/") ? r : "/dashboard/fees"}`;
}
const NOT_STARTED = "The payment could not be started. Please try again shortly, or pay at the office.";

export const sabpaisa: HostedGateway = {
  id: "sabpaisa",
  label: "SabPaisa",
  fields: GATEWAY_FIELDS.sabpaisa,
  async start(order, keys, ctx) {
    const merchantId = keys.config.merchant_id, paise = Math.round(Number(order.amount) * 100);
    const name = (order.payer_name ?? order.student_name).replace(/[^A-Za-z ]/g, " ").replace(/\s+/g, " ").trim().slice(0, 100);
    const digits = (order.payer_phone ?? "").replace(/\D/g, "").slice(-10);
    for (let n = 1; n <= ATTEMPTS; n++) {
      const merchantTxnId = attemptId(order.public_id, n, "-"), timestamp = Math.floor(Date.now() / 1000);
      const r = await call(order.mode, keys, "/api/v2/payments", {
        merchantId, merchantTxnId, amount: paise, currency: "INR", timestamp,
        checksum: sabpaisaChecksum(keys.secret.secret_key, merchantId, merchantTxnId, paise, "INR", timestamp),
        returnUrl: pathBack(ctx.callbackUrl), customerName: name.length >= 2 ? name : "Payer",
        customerEmail: (order.payer_email ?? "").trim().slice(0, 255) || "noreply@campustwin.org",
        customerPhone: /^[6-9]\d{9}$/.test(digits) ? digits : "9999999999", description: "Fees",
      });
      const j = r.json as Made;
      if (j?.error?.code === "DUPLICATE_TRANSACTION") {
        // a new try only after the last one has clearly failed, so nobody can pay the same bill twice
        const last = (await enquire(order.mode, keys, merchantTxnId, Number(order.amount))).status;
        if (last === "paid") return { ok: false, error: "This payment is already complete." };
        if (last !== "failed") return { ok: false, error: "Your last try is still being confirmed by the bank. Please check again in a few minutes." };
        continue;
      }
      let page: URL;
      try { page = new URL(String(j?.checkoutUrl ?? "")); } catch { return { ok: false, error: NOT_STARTED }; }
      if (page.protocol !== "https:" || !page.hostname.endsWith(".sabpaisa.in") || typeof j?.clientSecret !== "string") return { ok: false, error: NOT_STARTED };
      page.searchParams.set("clientSecret", j.clientSecret);
      return { ok: true, step: { kind: "redirect", url: page.href } };
    }
    return { ok: false, error: "Too many tries on this bill today. Please pay at the office." };
  },
  async verify(order, keys) {
    const all = await Promise.all(Array.from({ length: ATTEMPTS }, (_, i) => enquire(order.mode, keys, attemptId(order.public_id, i + 1, "-"), Number(order.amount))));
    return together(all);
  },
  // notices are JSON { event, merchant_txn_id, ... }: only a signal to ask SabPaisa again
  noticeOrderId(raw) {
    try { return orderOf(String((JSON.parse(raw) as { merchant_txn_id?: unknown }).merchant_txn_id ?? "")); } catch { return null; }
  },
  async test(keys, mode) {
    // asking for a transaction that does not exist: "not found" means the API key and client code were accepted
    const r = await call(mode, keys, "/api/v2/payments/enquiry", { clientCode: keys.config.merchant_id, merchantTxnId: `ctcheck${Date.now()}` });
    const code = String((r.json as { error?: { code?: unknown } } | null)?.error?.code ?? "");
    if (r.http === 404 && code === "TRANSACTION_NOT_FOUND") return { ok: true, note: "SabPaisa accepted the API key and client code. The secret key is proven only by a payment." };
    if (r.http === 401 || r.http === 403) return { ok: false, error: "SabPaisa did not accept these keys. Check the client code, the API key and test or live mode." };
    return { ok: false, error: "SabPaisa could not be reached. Try again shortly." };
  },
};
