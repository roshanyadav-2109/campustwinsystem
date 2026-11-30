/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Adapter, Creds, Outcome, PayStatus } from "./types.ts";
import { definite, hmacHex, inChunks, json, paise, plain, safe, same, unsure } from "./util.ts";

// RazorpayX Payouts.
//   Create payout: https://razorpay.com/docs/api/x/payouts/create/
//     POST https://api.razorpay.com/v1/payouts, HTTP Basic key_id:key_secret, header X-Payout-Idempotency (mandatory),
//     mode NEFT|RTGS|IMPS (uppercase), purpose "salary", amount in paise (min 100), narration max 30 plain characters, reference_id max 40.
//   Composite payout (contact + fund account + payout in ONE call, saves subrequests): https://razorpay.com/docs/api/x/payout-composite/
//     UNVERIFIED here: the nested fund_account/contact shape follows Razorpay's public composite docs; check in the test mode first.
//   Statuses: queued, pending, rejected, processing, processed, cancelled, reversed, failed.
//   Webhooks: https://razorpay.com/docs/x/webhooks/ , header X-Razorpay-Signature = HMAC-SHA256 hex of the RAW body with the webhook secret;
//     events payout.pending|rejected|queued|initiated|processed|updated|reversed|failed; body payload.payout.entity.
//   Test mode: https://razorpay.com/docs/x/dashboard/test-mode/ (test keys, dummy balance; a test payout starts processing and is moved on
//     by hand in the dashboard). Same host; the key prefix rzp_test_ selects the mode.
const BASE = "https://api.razorpay.com/v1";
const auth = (c: Creds) => "Basic " + btoa(`${c.secrets.key_id}:${c.secrets.key_secret}`);

function map(s: string | undefined): PayStatus {
  switch (s) {
    case "processed": return "paid";
    case "reversed": return "reversed";
    case "failed": case "rejected": case "cancelled": return "failed";
    default: return "processing";   // queued, pending, processing
  }
}
const why = (e: any) => String(e?.status_details?.description ?? e?.status_details?.reason ?? e?.error?.description ?? "").slice(0, 300) || undefined;

export const razorpayx: Adapter = {
  id: "razorpayx",
  label: "RazorpayX Payouts",
  docs: ["https://razorpay.com/docs/api/x/payouts/create/", "https://razorpay.com/docs/x/webhooks/", "https://razorpay.com/docs/x/dashboard/test-mode/"],
  fields: [
    { key: "key_id", label: "Key ID", secret: true, help: "RazorpayX dashboard, Developer Controls, API keys. Test keys begin rzp_test_." },
    { key: "key_secret", label: "Key secret", secret: true },
    { key: "webhook_secret", label: "Webhook secret", secret: true, help: "The secret you set when adding the webhook (events payout.processed, payout.failed, payout.reversed)." },
    { key: "account_number", label: "RazorpayX account number", secret: false, help: "The account the money is paid from (not an employee's account)." },
  ],
  cost: 2,
  signed: true,
  testHint: "Checks the keys against the Razorpay API.",
  async send(c, items, f) {
    return inChunks(items, 6, async (p): Promise<Outcome> => {
      const res = await safe(f, `${BASE}/payouts`, {
        method: "POST",
        headers: { Authorization: auth(c), "Content-Type": "application/json", "X-Payout-Idempotency": p.ref },
        body: JSON.stringify({
          account_number: c.config.account_number, amount: paise(p.amount), currency: "INR", mode: p.mode, purpose: "salary",
          queue_if_low_balance: false, reference_id: p.ref, narration: plain(`Salary ${p.month}`, 30),
          fund_account: { account_type: "bank_account", bank_account: { name: p.name, ifsc: p.ifsc, account_number: p.account },
                          contact: { name: p.name, type: "employee", reference_id: p.code.slice(0, 40) } },
        }),
      });
      if (!res) return unsure(p);
      const b = await json(res);
      if (res.ok && b.id) return { id: p.id, status: map(b.status), providerRef: b.id, utr: b.utr ?? undefined, reason: why(b) };
      if (definite(res.status)) return { id: p.id, status: "failed", reason: why(b) ?? `The provider refused the payment (HTTP ${res.status})` };
      return unsure(p);
    });
  },
  async status(c, p, f) {
    if (!p.providerRef) return null;
    const res = await safe(f, `${BASE}/payouts/${encodeURIComponent(p.providerRef)}`, { headers: { Authorization: auth(c) } });
    if (!res || !res.ok) return null;
    const b = await json(res);
    return { id: p.id, status: map(b.status), providerRef: b.id, utr: b.utr ?? undefined, reason: why(b) };
  },
  async test(c, f) {
    const res = await safe(f, `${BASE}/contacts?count=1`, { headers: { Authorization: auth(c) } });
    if (!res) return { ok: false, message: "Could not reach Razorpay." };
    if (res.status === 401) return { ok: false, message: "Razorpay did not accept these keys." };
    return res.ok ? { ok: true, message: "Razorpay accepted the keys." } : { ok: false, message: `Razorpay answered HTTP ${res.status}. Check that payouts are enabled on the account.` };
  },
  async verify(raw, h, c) {
    const sig = h("x-razorpay-signature");
    if (!sig || !c.secrets.webhook_secret) return false;
    return same(await hmacHex(c.secrets.webhook_secret, raw), sig);
  },
  parse(raw) {
    let b: any; try { b = JSON.parse(raw); } catch { return []; }
    const e = b?.payload?.payout?.entity;
    if (!e?.id || typeof b?.event !== "string" || !b.event.startsWith("payout.")) return [];
    return [{ ref: e.reference_id, providerRef: e.id, status: map(e.status), utr: e.utr ?? undefined, reason: why(e) }];
  },
};
