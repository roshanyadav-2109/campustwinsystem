/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Adapter, Creds, Outcome, PayStatus } from "./types.ts";
import { definite, inChunks, json, plain, rupees, safe, unsure } from "./util.ts";

// Decentro Payouts (core banking money transfer).
//   Initiate payout: https://docs.decentro.tech/reference/payments_api-initiate-payout and https://docs.decentro.tech/docs/initiate-payout
//     POST {base}/core_banking/money_transfer/initiate, headers client_id, client_secret, module_secret, provider_secret.
//     Body reference_id (our reference, alphanumeric), purpose_message (5-35 alphanumeric), from_account (your virtual account),
//     transfer_type NEFT|RTGS|IMPS|UPI, transfer_amount (string, 2 decimals), to_account, beneficiary_details {payee_name, ifsc_code}.
//     Response transactionStatus Success|Failure|Pending|Unknown, decentroTxnId, bankReferenceNumber, providerResponse.
//     Staging https://in.staging.decentro.tech , production https://in.decentro.tech
//   Status check: GET {base}/core_banking/money_transfer/get_status?reference_id=  UNVERIFIED path (that reference page could not be read). A wrong
//     answer only means status is not refreshed: a payment is marked paid only on a clear Success.
//   Callback: Decentro sends a transaction status callback but documents no signature, so it is only a nudge (we ask Decentro).
//   Limits (https://docs.decentro.tech/docs/initiate-payout): IMPS 5L, NEFT 1Cr, RTGS above 2L; NRE accounts are not supported; more than
//     5 payments to one beneficiary in an hour is refused.
const base = (c: Creds) => (c.mode === "live" ? "https://in.decentro.tech" : "https://in.staging.decentro.tech");
const hdr = (c: Creds): Record<string, string> => ({ client_id: c.secrets.client_id, client_secret: c.secrets.client_secret, module_secret: c.secrets.module_secret,
  provider_secret: c.secrets.provider_secret, "Content-Type": "application/json" });

function map(s: unknown): PayStatus {
  switch (String(s ?? "").toLowerCase()) {
    case "success": return "paid";
    case "failure": case "failed": return "failed";
    default: return "processing";   // pending, unknown
  }
}
const out = (id: number, d: any): Outcome => {
  const status = map(d.transactionStatus);
  return { id, status, providerRef: d.decentroTxnId ?? d.decentro_txn_id ?? undefined, utr: d.bankReferenceNumber || undefined,
    reason: status === "failed" ? String(d.providerResponse ?? d.message ?? "").slice(0, 300) || undefined : undefined };
};

export const decentro: Adapter = {
  id: "decentro",
  label: "Decentro Payouts",
  docs: ["https://docs.decentro.tech/reference/payments_api-initiate-payout", "https://docs.decentro.tech/docs/initiate-payout"],
  fields: [
    { key: "client_id", label: "Client ID", secret: true },
    { key: "client_secret", label: "Client secret", secret: true },
    { key: "module_secret", label: "Core banking module secret", secret: true },
    { key: "provider_secret", label: "Provider secret", secret: true },
    { key: "from_account", label: "Virtual account to pay from", secret: false },
  ],
  cost: 2,
  signed: false,
  testHint: "Checks the keys against Decentro with a harmless lookup.",
  async send(c, items, f) {
    return inChunks(items, 6, async (p): Promise<Outcome> => {
      const res = await safe(f, `${base(c)}/core_banking/money_transfer/initiate`, { method: "POST", headers: hdr(c), body: JSON.stringify({
        reference_id: p.ref, purpose_message: plain(`Salary ${p.month}`, 35), from_account: c.config.from_account, transfer_type: p.mode,
        transfer_amount: rupees(p.amount), to_account: p.account, beneficiary_details: { payee_name: p.name, ifsc_code: p.ifsc } }) });
      if (!res) return unsure(p);
      const d = await json(res);
      if (res.ok && (d.transactionStatus || d.decentroTxnId)) return out(p.id, d);
      if (definite(res.status)) return { id: p.id, status: "failed", reason: String(d.message ?? d.error?.message ?? `Decentro refused the payment (HTTP ${res.status})`).slice(0, 300) };
      return unsure(p);
    });
  },
  async status(c, p, f) {
    const res = await safe(f, `${base(c)}/core_banking/money_transfer/get_status?reference_id=${encodeURIComponent(p.ref)}`, { headers: hdr(c) });
    if (!res || !res.ok) return null;
    const d = await json(res);
    return d.transactionStatus ? out(p.id, d) : null;
  },
  async test(c, f) {
    const res = await safe(f, `${base(c)}/core_banking/money_transfer/get_status?reference_id=ETHCHECK0`, { headers: hdr(c) });
    if (!res) return { ok: false, message: "Could not reach Decentro." };
    if (res.status === 401 || res.status === 403) return { ok: false, message: "Decentro did not accept these keys (or they are for the other mode)." };
    return { ok: true, message: "Decentro did not reject the keys." };
  },
  async verify() { return false; },
  parse(raw) {
    let b: any; try { b = JSON.parse(raw); } catch { return []; }
    const ref = b?.reference_id ?? b?.data?.reference_id, tx = b?.decentro_txn_id ?? b?.decentroTxnId;
    return ref || tx ? [{ ref: ref ? String(ref) : undefined, providerRef: tx ? String(tx) : undefined }] : [];
  },
};
