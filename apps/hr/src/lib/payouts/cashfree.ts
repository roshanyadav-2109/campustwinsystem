/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Adapter, Creds, Outcome, PayStatus } from "./types.ts";
import { definite, hmacBase64, inChunks, json, lettersOnly, plain, rupees, safe, same, unsure } from "./util.ts";

// Cashfree Payouts (v2, API version 2024-01-01).
//   Standard transfer: https://www.cashfree.com/docs/api-reference/payouts/v2/transfers-v2/standard-transfer-v2
//     POST {base}/transfers, headers x-client-id, x-client-secret, x-api-version. transfer_id = our reference (max 40, alphanumeric and
//     underscore, unique, so it is the idempotency key). Beneficiary details inline (no separate beneficiary call).
//     Sandbox https://sandbox.cashfree.com/payout , production https://api.cashfree.com/payout
//   Status: https://www.cashfree.com/docs/api-reference/payouts/v2/transfers-v2/get-transfer-status-v2  (GET /transfers?transfer_id=)
//     SUCCESS is final only with status_code COMPLETED (SENT_TO_BENEFICIARY = sent, not yet credited).
//   Webhooks: https://www.cashfree.com/docs/api-reference/payouts/v2/webhooks/webhooks-v2
//     headers x-webhook-signature and x-webhook-timestamp; signature = base64(HMAC-SHA256(timestamp + rawBody, client secret)).
//     types TRANSFER_ACKNOWLEDGED|SUCCESS|FAILED|REVERSED|REJECTED, body {type, event_time, data:{transfer_id, status, status_code, ...}}.
//   Cashfree may need the calling server's IP whitelisted (or x-cf-signature) on the account; the test button says so on a 403.
const base = (c: Creds) => (c.mode === "live" ? "https://api.cashfree.com/payout" : "https://sandbox.cashfree.com/payout");
const hdr = (c: Creds): Record<string, string> => ({ "x-client-id": c.secrets.client_id, "x-client-secret": c.secrets.client_secret, "x-api-version": "2024-01-01", "Content-Type": "application/json" });

function map(status: string | undefined, code: string | undefined): PayStatus {
  switch (status) {
    case "SUCCESS": return code === "COMPLETED" ? "paid" : "processing";
    case "FAILED": case "REJECTED": case "MANUALLY_REJECTED": return "failed";
    case "REVERSED": return "reversed";
    default: return "processing";   // RECEIVED, QUEUED, PENDING, VALIDATION_PENDING, APPROVAL_PENDING
  }
}
const out = (id: number, d: any): Outcome => {
  const status = map(d.status, d.status_code);
  return { id, status, providerRef: d.cf_transfer_id ? String(d.cf_transfer_id) : undefined, utr: d.transfer_utr || undefined,
    reason: status === "paid" ? undefined : String(d.status_description ?? d.status_code ?? "").slice(0, 300) || undefined };
};

export const cashfree: Adapter = {
  id: "cashfree",
  label: "Cashfree Payouts",
  docs: ["https://www.cashfree.com/docs/api-reference/payouts/v2/transfers-v2/standard-transfer-v2", "https://www.cashfree.com/docs/api-reference/payouts/v2/transfers-v2/get-transfer-status-v2", "https://www.cashfree.com/docs/api-reference/payouts/v2/webhooks/webhooks-v2"],
  fields: [
    { key: "client_id", label: "Client ID", secret: true, help: "Cashfree Payouts dashboard, Developers, API keys (use the sandbox keys in test mode)." },
    { key: "client_secret", label: "Client secret", secret: true, help: "Also signs the webhooks. Add the webhook URL shown below in the dashboard (version 2)." },
    { key: "fundsource_id", label: "Fund source ID (optional)", secret: false, help: "Only if you have more than one account to pay from." },
  ],
  cost: 3,
  signed: true,
  testHint: "Checks the keys against Cashfree. If it says forbidden, whitelist the server IP in the Cashfree dashboard.",
  async send(c, items, f) {
    return inChunks(items, 6, async (p): Promise<Outcome> => {
      const body: Record<string, unknown> = {
        transfer_id: p.ref, transfer_amount: Number(rupees(p.amount)), transfer_currency: "INR", transfer_mode: p.mode.toLowerCase(),
        beneficiary_details: { beneficiary_name: lettersOnly(p.name, 100) || "Employee", beneficiary_instrument_details: { bank_account_number: p.account, bank_ifsc: p.ifsc } },
        transfer_remarks: plain(`Salary ${p.month}`, 70),
      };
      if (c.config.fundsource_id) body.fundsource_id = c.config.fundsource_id;
      const res = await safe(f, `${base(c)}/transfers`, { method: "POST", headers: hdr(c), body: JSON.stringify(body) });
      if (!res) return unsure(p);
      const d = await json(res);
      if (res.ok && d.transfer_id) return out(p.id, d);
      // sent before (same transfer_id): ask what became of it
      if (res.status === 409 || /already exist|duplicate/i.test(String(d.message ?? ""))) return (await cashfree.status(c, { id: p.id, ref: p.ref }, f)) ?? unsure(p);
      if (definite(res.status)) return { id: p.id, status: "failed", reason: String(d.message ?? d.code ?? `The provider refused the payment (HTTP ${res.status})`).slice(0, 300) };
      return unsure(p);
    });
  },
  async status(c, p, f) {
    const res = await safe(f, `${base(c)}/transfers?transfer_id=${encodeURIComponent(p.ref)}`, { headers: hdr(c) });
    if (!res || !res.ok) return null;
    const d = await json(res);
    return d.transfer_id ? out(p.id, d) : null;
  },
  async test(c, f) {
    const res = await safe(f, `${base(c)}/transfers?transfer_id=ETHCHECK0`, { headers: hdr(c) });
    if (!res) return { ok: false, message: "Could not reach Cashfree." };
    if (res.status === 401) return { ok: false, message: "Cashfree did not accept these keys (or they are for the other mode)." };
    if (res.status === 403) return { ok: false, message: "Cashfree refused: payouts may not be enabled, or this server's IP is not whitelisted in the Cashfree dashboard." };
    return { ok: true, message: "Cashfree accepted the keys." };   // a 404 transfer not found is the expected answer
  },
  async verify(raw, h, c) {
    const sig = h("x-webhook-signature"), ts = h("x-webhook-timestamp");
    if (!sig || !ts || !c.secrets.client_secret) return false;
    return same(await hmacBase64(c.secrets.client_secret, ts + raw), sig);
  },
  parse(raw) {
    let b: any; try { b = JSON.parse(raw); } catch { return []; }
    const d = b?.data;
    if (!d?.transfer_id || typeof b?.type !== "string" || !b.type.startsWith("TRANSFER_") || b.type === "TRANSFER_ACKNOWLEDGED") return [];
    const o = out(0, d);
    return [{ ref: d.transfer_id, providerRef: o.providerRef, status: o.status, utr: o.utr, reason: o.reason }];
  },
};
