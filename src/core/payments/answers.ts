import { createCipheriv, createHash, createHmac, randomBytes } from "node:crypto";
import type { Verified } from "./hosted";

// Signing for Paytm, SabPaisa and Instamojo, and the reading of what their status calls answer. No network and no keys kept here,
// so it can be tested on its own (scripts/test-payment-connectors.mjs). The same file is in apps/admissions/src/lib/payments.
// The rule for every reader: "paid" only when the gateway says so AND the order number and the amount are ours; anything that cannot
// be read, or does not match, is "unknown". Guides read on 27 Dec 2026, named in paytm.ts, sabpaisa.ts and instamojo.ts.

/** "none": the gateway answered clearly that it has no such order. */
export type Answer = Verified | { status: "none" };
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const str = (v: unknown) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");
const num = (v: unknown) => { const s = str(v).trim(); return /^\d+(\.\d+)?$/.test(s) ? Number(s) : NaN; };
const same = (a: number, b: number) => Number.isFinite(a) && a.toFixed(2) === Number(b).toFixed(2);
const when = (s: string) => { const d = new Date(s); return s && !Number.isNaN(d.getTime()) ? d.toISOString() : undefined; };
const UNKNOWN = { status: "unknown" } as const;

/** Our order number without the "_2" or "-2" of a later attempt. */
export const orderOf = (s: string) => /^([a-f0-9]{24})(?:[_-][2-9])?$/.test(s) ? s.slice(0, 24) : null;
export const ATTEMPTS = 5;
export const attemptId = (publicId: string, n: number, sep: "_" | "-") => (n <= 1 ? publicId : `${publicId}${sep}${n}`);

// ---------------------------------------------------------------------------------------------------------------- Paytm
// Paytm's own library (github.com/paytm/Paytm_Node_Checksum): sha256(text|salt) in hex, then the salt, then AES-128-CBC with the
// 16-character merchant key and Paytm's fixed IV, in base64.
export const PAYTM_IV = "@@@@&&&&####$$$$";
export function paytmChecksum(text: string, merchantKey: string, salt = randomBytes(3).toString("base64")): string {
  const hash = createHash("sha256").update(`${text}|${salt}`).digest("hex") + salt;
  const c = createCipheriv("aes-128-cbc", Buffer.from(merchantKey, "utf8"), Buffer.from(PAYTM_IV, "utf8"));
  return Buffer.concat([c.update(hash, "utf8"), c.final()]).toString("base64");
}
// the result codes Paytm's status guide lists as the payment itself being declined; "Server Down", "Invalid Order ID" and "Mid is
// invalid" also arrive as TXN_FAILURE and say nothing about the money
const PAYTM_DECLINED = new Set(["227", "235", "267", "295", "401", "810", "820", "843"]);

export function paytmRead(answer: unknown, want: { orderId: string; mid: string; amount: number }): Answer {
  const b = obj(obj(answer).body), info = obj(b.resultInfo);
  const st = str(info.resultStatus), code = str(info.resultCode);
  if (st === "NO_RECORD_FOUND" || (st === "TXN_FAILURE" && code === "334")) return { status: "none" };
  if (str(b.orderId) !== want.orderId || str(b.mid) !== want.mid) return UNKNOWN;
  if (st === "TXN_SUCCESS") {
    const amount = num(b.txnAmount);
    if (code !== "01" || !str(b.txnId) || !same(amount, want.amount)) return UNKNOWN;
    const t = str(b.txnDate);   // "2019-02-20 12:35:20.0", India time
    return { status: "paid", paymentId: str(b.txnId), amount, method: str(b.paymentMode).toLowerCase() || undefined, paidAt: /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d/.test(t) ? when(`${t.slice(0, 10)}T${t.slice(11, 19)}+05:30`) : undefined };
  }
  if (st === "PENDING") return { status: "pending" };
  if (st === "TXN_FAILURE" && PAYTM_DECLINED.has(code)) return { status: "failed", reason: "The payment did not go through" };
  return UNKNOWN;
}

// ------------------------------------------------------------------------------------------------------------- SabPaisa
/** HMAC-SHA256 of merchantId|merchantTxnId|amount(paise)|currency|timestamp(seconds), in hex. */
export const sabpaisaChecksum = (secret: string, merchantId: string, txnId: string, paise: number, currency: string, timestamp: number) =>
  createHmac("sha256", secret).update(`${merchantId}|${txnId}|${paise}|${currency}|${timestamp}`).digest("hex");

export function sabpaisaRead(http: number, answer: unknown, want: { txnId: string; merchantId: string; amount: number }): Answer {
  const j = obj(answer);
  if (http === 404 && str(obj(j.error).code) === "TRANSACTION_NOT_FOUND") return { status: "none" };
  if (http !== 200 || str(j.merchantTxnId) !== want.txnId || (j.merchantId !== undefined && str(j.merchantId) !== want.merchantId)) return UNKNOWN;
  const st = str(j.status);
  if (st === "SUCCESS") {
    const paise = num(j.amountPaise), paid = j.paidAmount === undefined || j.paidAmount === null ? NaN : num(j.paidAmount);
    if (paise !== Math.round(want.amount * 100) || !str(j.txnId) || (j.currency !== undefined && str(j.currency) !== "INR")) return UNKNOWN;
    if (j.paidAmount !== undefined && j.paidAmount !== null && !(paid >= Number(want.amount.toFixed(2)))) return UNKNOWN;
    return { status: "paid", paymentId: str(j.txnId), amount: paise / 100, method: str(j.paymentMode).toLowerCase() || undefined, paidAt: when(str(j.completedAt)) };
  }
  if (st === "PENDING" || st === "PROCESSING") return { status: "pending" };
  if (st === "FAILED" || st === "CANCELLED" || st === "EXPIRED") return { status: "failed", reason: "The payment did not go through" };
  return UNKNOWN;   // TIMEOUT: the bank may still have the money
}

/** Several attempts of one order: any paid one wins; otherwise the least certain answer. */
export function together(all: Answer[]): Verified {
  return (all.find((a) => a.status === "paid") as Verified | undefined)
    ?? (all.some((a) => a.status === "unknown") ? UNKNOWN
      : all.some((a) => a.status === "pending") ? { status: "pending" }
        : (all.find((a) => a.status === "failed") as Verified | undefined) ?? UNKNOWN);
}

// ------------------------------------------------------------------------------------------------------------ Instamojo
export const instamojoPurpose = (publicId: string) => `Fees ${publicId}`;   // 29 characters: the field that carries our order number

/** A payment request as Instamojo returns it, checked to be the one made for this order; its payments' own addresses. */
export function instamojoRequest(answer: unknown, want: { base: string; id: string; publicId: string; amount: number }): { status: string; longurl: string; payments: string[] } | null {
  const j = obj(answer);
  if (str(j.id) !== want.id || str(j.purpose) !== instamojoPurpose(want.publicId) || !same(num(j.amount), want.amount) || !Array.isArray(j.payments)) return null;
  const prefix = `${want.base}/v2/payments/`;
  const payments = j.payments.map(str);
  // the token is only ever sent to the gateway's own payments address
  if (!payments.every((u) => u.startsWith(prefix) && /^[A-Za-z0-9]+\/$/.test(u.slice(prefix.length)))) return null;
  return { status: str(j.status), longurl: str(j.longurl), payments };
}
export function instamojoPayment(answer: unknown, want: { requestId: string; amount: number }): Verified {
  const j = obj(answer);
  if (!str(j.payment_request).endsWith(`/payment_requests/${want.requestId}/`) || !str(j.id)) return UNKNOWN;
  if (j.status === null) return { status: "pending" };
  if (j.status === false) return { status: "failed", reason: "The payment did not go through" };
  const amount = num(j.amount);
  if (j.status !== true || str(j.currency) !== "INR" || !same(amount, want.amount)) return UNKNOWN;
  const fee = num(j.fees);
  return { status: "paid", paymentId: str(j.id), amount, providerOrderId: want.requestId, method: str(j.instrument_type).toLowerCase() || undefined, fee: Number.isFinite(fee) ? fee : undefined, paidAt: when(str(j.created_at)) };
}
