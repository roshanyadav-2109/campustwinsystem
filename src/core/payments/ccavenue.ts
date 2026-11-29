import "server-only";
import { createHash } from "node:crypto";
import { GATEWAY_FIELDS } from "@/core/payments/choices";
import type { HostedGateway, Keys, Verified } from "@/core/payments/hosted";
import { postForm } from "@/core/payments/hosted";

// CCAvenue (non-seamless hosted checkout), on the institution's own account.
//   config: { merchant_id, access_code }   secret: { working_key }
// Spec: CCAvenue integration kit (CCAvenue_Integration_Ver_3_1, mars.ccavenue.com/downloads) and the order status
// API (api.ccavenue.com/apis/servlet/DoWebTrans, command orderStatusTracker). The request is the merchant parameters
// as a query string, AES-128-CBC encrypted with the MD5 of the working key and the fixed IV 00..0f, sent as hex.
// What CCAvenue posts back (encResp) is only a signal: CBC without a MAC can be altered by flipping bits, so a
// payment counts only when CCAvenue's own status API (encrypted with the same key) says it succeeded for the bill's
// amount. If that API cannot be reached, the payment waits as "being confirmed" and the office can check again.
const IV = new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
const unhex = (s: string) => { const o = new Uint8Array(s.length / 2); for (let i = 0; i < o.length; i++) o[i] = parseInt(s.slice(2 * i, 2 * i + 2), 16); return o; };
async function aesKey(workingKey: string) {
  const raw = new Uint8Array(createHash("md5").update(workingKey).digest());
  return crypto.subtle.importKey("raw", raw, { name: "AES-CBC" }, false, ["encrypt", "decrypt"]);
}
export async function ccaEncrypt(plain: string, workingKey: string): Promise<string> {
  return hex(await crypto.subtle.encrypt({ name: "AES-CBC", iv: IV }, await aesKey(workingKey), new TextEncoder().encode(plain)));
}
export async function ccaDecrypt(encHex: string, workingKey: string): Promise<string | null> {
  if (!/^([0-9a-fA-F]{32})+$/.test(encHex)) return null;
  try { return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-CBC", iv: IV }, await aesKey(workingKey), unhex(encHex))); } catch { return null; }
}

const payURL = (mode: string) => `https://${mode === "test" ? "test" : "secure"}.ccavenue.com/transaction/transaction.do?command=initiateTransaction`;
const apiURL = (mode: string) => `https://${mode === "test" ? "apitest" : "api"}.ccavenue.com/apis/servlet/DoWebTrans`;
const clean = (s: string, n: number) => s.replace(/[^A-Za-z0-9 .@_-]/g, "").trim().slice(0, n);

type StatusResult = { order_status?: string; order_amt?: number | string; reference_no?: string; order_bank_ref_no?: string; order_card_name?: string;
  order_option_type?: string; order_date_time?: string; error_desc?: string; error_code?: string; status?: number | string };
/** CCAvenue's order status API: { http } when unreachable, { error } when it refused, else the order's result. */
async function orderStatus(mode: string, keys: Keys, orderNo: string): Promise<{ http?: number; error?: string; result?: StatusResult }> {
  const enc = await ccaEncrypt(JSON.stringify({ order_no: orderNo, reference_no: "" }), keys.secret.working_key);
  const r = await postForm(apiURL(mode), { enc_request: enc, access_code: keys.config.access_code, command: "orderStatusTracker", request_type: "JSON", response_type: "JSON", version: "1.2" });
  if (!r.ok) return { http: r.status };
  const p = new URLSearchParams(r.text.trim());
  // status=1: enc_response is a plain error message (not encrypted)
  if (p.get("status") === "1") return { error: p.get("enc_response") ?? "refused" };
  const plain = await ccaDecrypt((p.get("enc_response") ?? "").trim(), keys.secret.working_key);
  if (!plain) return { error: "could not read the answer (check the working key)" };
  try {
    const j = JSON.parse(plain) as StatusResult & { Order_Status_Result?: StatusResult };
    return { result: j.Order_Status_Result ?? j };
  } catch { return { error: "unexpected answer" }; }
}

export const ccavenue: HostedGateway = {
  id: "ccavenue",
  label: "CCAvenue",
  fields: GATEWAY_FIELDS.ccavenue,
  async start(order, keys, ctx) {
    const p = new URLSearchParams({
      merchant_id: keys.config.merchant_id, order_id: order.public_id, currency: order.currency || "INR", amount: Number(order.amount).toFixed(2),
      redirect_url: ctx.callbackUrl, cancel_url: ctx.callbackUrl, language: "EN",
      billing_name: clean(order.payer_name ?? order.student_name, 60) || "Payer",
      billing_email: (order.payer_email ?? "").slice(0, 70), billing_tel: (order.payer_phone ?? "").replace(/\D/g, "").slice(-10),
      merchant_param1: clean(`Fees ${order.student_name}`, 100),
    });
    const encRequest = await ccaEncrypt(p.toString(), keys.secret.working_key);
    return { ok: true, step: { kind: "post", action: payURL(order.mode), fields: { encRequest, access_code: keys.config.access_code } } };
  },
  async verify(order, keys): Promise<Verified> {
    const s = await orderStatus(order.mode, keys, order.public_id);
    const t = s.result;
    if (!t) return { status: "unknown" };
    if (Number(t.status ?? 0) !== 0) {
      // no such order at CCAvenue: the payer never reached the payment page or left it
      if (/not found|no record|invalid order/i.test(t.error_desc ?? "")) return { status: "failed", reason: "The payment was not completed" };
      return { status: "unknown" };
    }
    const st = (t.order_status ?? "").toLowerCase();
    if ((st === "successful" || st === "shipped") && t.reference_no) {
      const amt = Number(t.order_amt);
      if (!Number.isFinite(amt) || amt.toFixed(2) !== Number(order.amount).toFixed(2)) return { status: "unknown" };
      return { status: "paid", paymentId: String(t.reference_no), amount: amt, method: t.order_option_type?.replace(/^OPT/, "").toLowerCase() || undefined };
    }
    if (["initiated", "awaited", "pending"].includes(st)) return { status: "pending" };
    if (["unsuccessful", "aborted", "cancelled", "auto-cancelled", "invalid", "timeout", "fraud"].includes(st))
      return { status: "failed", reason: t.error_desc || "The payment did not go through" };
    return { status: "unknown" };
  },
  async test(keys, mode) {
    const s = await orderStatus(mode, keys, "campustwincheck");
    if (s.http !== undefined) return { ok: false, error: `CCAvenue could not be reached (answer ${s.http}). Try again shortly.` };
    if (s.result) return { ok: true };
    if (s.error && /access code|ip|merchant/i.test(s.error)) return { ok: false, error: `CCAvenue did not accept these keys (${s.error.slice(0, 120)}). Check the access code, the working key and test or live mode.` };
    if (s.error?.startsWith("could not read")) return { ok: false, error: "CCAvenue's answer could not be read with this working key. Check the working key (it belongs to the access code)." };
    return { ok: true, note: `Keys saved. CCAvenue answered: ${(s.error ?? "").slice(0, 120)}. Make one small test payment to confirm them.` };
  },
};
