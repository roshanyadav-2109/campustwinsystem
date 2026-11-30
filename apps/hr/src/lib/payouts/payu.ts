/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Adapter, Creds, Fetcher, Outcome, PayItem, PayStatus } from "./types.ts";
import { definite, json, safe, unsure } from "./util.ts";

// PayU Payouts (India).
//   Token (client credentials): https://docs.payu.in/reference/generate-token-using-private-client-id
//     POST https://accounts.payu.in/oauth/token (test: https://uat-accounts.payu.in/oauth/token), form grant_type=client_credentials,
//     scope=create_payout_transactions, client_id, client_secret (from the Payouts dashboard after OTP).
//   Transfer: https://docs.payu.in/docs/single-transfer-integration-for-payouts
//     POST a JSON ARRAY, headers authorization: Bearer <token> and payoutMerchantId. Test https://uatoneapi.payu.in/payout/v2/payment .
//     That page lists production as https://payout.payumoney.com/payout/payment (no v2); used as documented, UNVERIFIED.
//     merchantRefId = our reference. Response status 0 = accepted (result comes by webhook), 1 = per-request errors in data[].
//   Status: POST {base}/payment/listTransactions (form, merchantRefId), reads txnStatus. PayU's lifecycle page (full status list) was not
//     available, so unknown words are treated as still processing, never as paid.
//   Webhooks: https://docs.payu.in/docs/payouts-webhooks (TRANSFER_SUCCESS|FAILED|REVERSED). PayU documents NO signature, so a message is only a
//     nudge: we find the payment in our own table and ask PayU for the real status.
//   Test beneficiary accounts: https://docs.payu.in/docs/test-credentials-for-payouts (51234567890 success, 41234567890 failure, 61234567890 pending).
const tokenUrl = (c: Creds) => (c.mode === "live" ? "https://accounts.payu.in/oauth/token" : "https://uat-accounts.payu.in/oauth/token");
const apiBase = (c: Creds) => (c.mode === "live" ? "https://payout.payumoney.com/payout" : "https://uatoneapi.payu.in/payout");
const payUrl = (c: Creds) => (c.mode === "live" ? "https://payout.payumoney.com/payout/payment" : "https://uatoneapi.payu.in/payout/v2/payment");

async function token(c: Creds, f: Fetcher): Promise<string | null> {
  const res = await safe(f, tokenUrl(c), { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "client_credentials", scope: "create_payout_transactions", client_id: c.secrets.client_id, client_secret: c.secrets.client_secret }).toString() });
  if (!res || !res.ok) return null;
  const d = await json(res);
  return typeof d.access_token === "string" ? d.access_token : null;
}
const hdr = (c: Creds, t: string, type = "application/json"): Record<string, string> => ({ authorization: `Bearer ${t}`, payoutMerchantId: c.config.merchant_id, "Content-Type": type });

function map(s: string | undefined): PayStatus {
  const x = String(s ?? "").toUpperCase();
  if (["SUCCESS", "SUCCEEDED", "COMPLETED"].includes(x)) return "paid";
  if (["FAILED", "REJECTED", "CANCELLED", "CANCELED"].includes(x)) return "failed";
  if (x === "REVERSED") return "reversed";
  return "processing";
}

export const payu: Adapter = {
  id: "payu",
  label: "PayU Payouts",
  docs: ["https://docs.payu.in/docs/single-transfer-integration-for-payouts", "https://docs.payu.in/reference/generate-token-using-private-client-id", "https://docs.payu.in/docs/payouts-webhooks", "https://docs.payu.in/docs/test-credentials-for-payouts"],
  fields: [
    { key: "client_id", label: "Client ID", secret: true, help: "PayU Payouts dashboard (after OTP): the private client ID and secret." },
    { key: "client_secret", label: "Client secret", secret: true },
    { key: "merchant_id", label: "Payout merchant ID", secret: false, help: "Shown in your PayU profile." },
  ],
  cost: 2,
  signed: false,
  testHint: "Gets a token from PayU and reads your payout account.",
  async send(c, items, f) {
    const t = await token(c, f);
    if (!t) return items.map((p): Outcome => ({ id: p.id, status: "failed", reason: "PayU did not give a token: check the client ID, secret and mode." }));
    const results: Outcome[] = [];
    const groups: PayItem[][] = [];
    for (let i = 0; i < items.length; i += 10) groups.push(items.slice(i, i + 10));
    for (const group of groups) {
      const body = group.map((p) => ({ batchId: `ETB${group[0].id}`, merchantRefId: p.ref, beneficiaryName: p.name, purpose: "SALARY", amount: p.amount.toFixed(2),
        paymentType: p.mode, beneficiaryAccountNumber: p.account, beneficiaryIfscCode: p.ifsc, retry: false }));
      const res = await safe(f, payUrl(c), { method: "POST", headers: hdr(c, t), body: JSON.stringify(body) });
      if (!res) { results.push(...group.map(unsure)); continue; }
      const d = await json(res);
      if (res.ok && d.status === 0) { results.push(...group.map((p): Outcome => ({ id: p.id, status: "processing" }))); continue; }
      if (res.ok || definite(res.status)) {
        const errs = new Map<string, string>((Array.isArray(d.data) ? d.data : []).map((e: any) => [String(e.merchantRefId), String(e.error ?? e.code ?? "Refused")] as [string, string]));
        // an error naming some payments fails those; otherwise the whole group was refused
        for (const p of group) {
          results.push(errs.size && !errs.has(p.ref) ? { id: p.id, status: "processing" }
            : { id: p.id, status: "failed", reason: (errs.get(p.ref) ?? String(d.message ?? `PayU refused the payment (HTTP ${res.status})`)).slice(0, 300) });
        }
        continue;
      }
      results.push(...group.map(unsure));
    }
    return results;
  },
  async status(c, p, f) {
    const t = await token(c, f);
    if (!t) return null;
    const res = await safe(f, `${apiBase(c)}/payment/listTransactions`, { method: "POST", headers: hdr(c, t, "application/x-www-form-urlencoded"),
      body: new URLSearchParams({ merchantRefId: p.ref, pageSize: "1", page: "1" }).toString() });
    if (!res || !res.ok) return null;
    const d = await json(res);
    const x = d?.data?.transactionDetails?.[0];
    if (!x) return null;
    const st = map(x.txnStatus);
    return { id: p.id, status: st, providerRef: x.txnId ? String(x.txnId) : undefined, utr: x.bankTransactionRefNo || undefined,
      reason: st === "failed" || st === "reversed" ? String(x.msg ?? x.txnStatusDescription ?? "").slice(0, 300) || undefined : undefined };
  },
  async test(c, f) {
    const t = await token(c, f);
    if (!t) return { ok: false, message: "PayU did not give a token. Check the client ID, secret and mode (test or live)." };
    const res = await safe(f, `${apiBase(c)}/merchant/getAccountDetail`, { headers: hdr(c, t) });
    if (!res || !res.ok) return { ok: false, message: "PayU gave a token but would not show the payout account. Check the payout merchant ID." };
    return { ok: true, message: "PayU accepted the keys." };
  },
  async verify() { return false; },   // no documented signature: webhooks are only a nudge (see the note at the top)
  parse(raw) {
    let b: any; try { b = JSON.parse(raw); } catch { return []; }
    const id = b?.merchantReferenceId ?? b?.data?.merchantReferenceId;
    return id ? [{ ref: String(id) }] : [];
  },
};
