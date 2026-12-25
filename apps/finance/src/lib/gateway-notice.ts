import "server-only";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { gwFetch } from "@/lib/gateway-relay";
import { aesKey, hex, unhex, IV, type GatewayKeys } from "@/lib/gateway-test";
import {
  parseRazorpayPayments, parseRazorpayRefunds, parseCashfreeRecon, parseCashfreePayments, parsePayu, parseEasebuzz, parseCcavenue,
  record, num, toIso, isObj, type Dict, type GwRecord,
} from "@/lib/gateway-parse";

// A gateway's own notice (webhook) for one of the institution's gateways, checked with that gateway's keys and turned into the
// same records the importer makes. A notice with a wrong or missing signature changes nothing. Where a gateway's notice does not
// sign the whole payment (CCAvenue, HDFC, PayU and Easebuzz refunds), the payment is read back from the gateway; if that cannot
// be done it is held in "To review" instead of being recorded.
//   Razorpay  X-Razorpay-Signature: hex HMAC-SHA256(body, webhook secret)          razorpay.com/docs/webhooks/validate-test
//   Cashfree  x-webhook-signature: base64 HMAC-SHA256(x-webhook-timestamp + body, secret key)   cashfree.com/docs
//   PayU      reverse hash sha512([extra|]salt|status||||||udf5..udf1|email|firstname|productinfo|amount|txnid|key)
//   Easebuzz  reverse hash sha512(salt|status|udf10..udf1|email|firstname|productinfo|amount|txnid|key)
//   CCAvenue  encResp, AES encrypted with the working key; confirmed with its order status API
//   HDFC      SmartGateway (Juspay): Basic authentication; confirmed with its Order Status API
//   test      X-Eternity-Signature: hex HMAC-SHA256(body, webhook secret)
export type NoticeRecord = GwRecord & { hold?: string };
export type Notice = { ok: false } | { ok: true; records: NoticeRecord[]; note: string };
export type NoticeKeys = GatewayKeys & { mode: string };

const bytes = (s: string) => Buffer.from(s);
const same = (a: string, b: string) => { const x = bytes(a), y = bytes(b); return x.length > 0 && x.length === y.length && timingSafeEqual(x, y); };
const hmac = (secret: string, text: string, as: "hex" | "base64") => createHmac("sha256", secret).update(text).digest(as);
const sha512 = (s: string) => createHash("sha512").update(s).digest("hex");
const o = (v: unknown): Dict => (isObj(v) ? v : {});
const s = (v: unknown) => (v === null || v === undefined || typeof v === "object" ? "" : String(v).trim());
const json = (raw: string): Dict | null => { try { const j = JSON.parse(raw) as unknown; return isObj(j) ? j : null; } catch { return null; } };
// JSON or a posted form, as the gateway chose
const fields = (raw: string, type: string): Dict => (type.includes("json") || raw.trimStart().startsWith("{") ? o(json(raw)) : Object.fromEntries(new URLSearchParams(raw)));
const BAD: Notice = { ok: false };
const got = (records: NoticeRecord[], note: string): Notice => ({ ok: true, records, note });
const nothing = (note: string): Notice => got([], note);
const refundOnly = (id: string, key: string, data: Dict, raw: unknown): NoticeRecord => record({ id, detail: { refunds: { [key]: data } }, source: `refund_${key}`, raw });

function razorpay(k: NoticeKeys, raw: string, h: Headers): Notice {
  const secret = k.secret.webhook_secret;
  if (!secret || !same(hmac(secret, raw, "hex"), h.get("x-razorpay-signature") ?? "")) return BAD;
  const b = o(json(raw)), event = s(b.event), payload = o(b.payload);
  const pay = o(o(payload.payment).entity), link = o(o(payload.payment_link).entity), refund = o(o(payload.refund).entity);
  if (event === "refund.processed" && s(refund.id)) return got(parseRazorpayRefunds({ items: [refund] }), `Refund of ${s(refund.payment_id)}`);
  if (["payment.captured", "order.paid", "payment_link.paid", "payment_link.partially_paid"].includes(event) && s(pay.id)) {
    const records = parseRazorpayPayments({ items: [pay] }).filter((r) => r.status === "captured");
    if (s(link.id)) records.forEach((r) => { r.detail.payment["Payment link id"] = s(link.id); });
    return got(records, `${event} ${s(pay.id)}`);
  }
  return nothing(event || "notice");
}

function cashfree(k: NoticeKeys, raw: string, h: Headers): Notice {
  const time = h.get("x-webhook-timestamp") ?? "";
  if (!time || !k.secret.secret_key || !same(hmac(k.secret.secret_key, time + raw, "base64"), h.get("x-webhook-signature") ?? "")) return BAD;
  const b = o(json(raw)), type = s(b.type), data = o(b.data), pay = o(data.payment), order = o(data.order), refund = o(data.refund);
  if (type === "REFUND_STATUS_WEBHOOK" && s(refund.cf_payment_id)) {
    const key = s(refund.refund_id) || s(refund.cf_refund_id);
    return got([refundOnly(s(refund.cf_payment_id), key, { "Refund id": key, "Amount": num(refund.refund_amount), "Status": s(refund.refund_status), "Date": toIso(refund.processed_at ?? refund.created_at), "ARN": s(refund.refund_arn) }, refund)], `Refund of ${s(refund.cf_payment_id)}`);
  }
  if (type === "PAYMENT_SUCCESS_WEBHOOK" && s(pay.payment_status).toUpperCase() === "SUCCESS") {
    const main = parseCashfreeRecon({ data: [{ event_details: { event_type: "PAYMENT" }, order_details: order, customer_details: data.customer_details, payment_details: pay, settlement_details: {} }] });
    return got([...main, ...parseCashfreePayments([pay])], `Payment ${s(pay.cf_payment_id)}`);
  }
  return nothing(type || "notice");
}

// PayU's refund notices carry no hash: the refund is read back from PayU before it is noted
async function payuRefund(k: NoticeKeys, f: Dict): Promise<Notice> {
  const request = s(f.request_id), command = "check_action_status", key = k.config.key;
  if (!request || s(f.key) !== key) return BAD;
  const api = k.mode === "test" ? "https://test.payu.in/merchant/postservice.php?form=2" : "https://info.payu.in/merchant/postservice.php?form=2";
  let found: Dict | null = null;
  try {
    const r = await gwFetch(api, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: new URLSearchParams({ key, command, var1: request, hash: sha512(`${key}|${command}|${request}|${k.secret.salt}`) }).toString(), signal: AbortSignal.timeout(10000) });
    const walk = (v: unknown, depth: number): void => {
      if (!isObj(v) || depth > 3 || found) return;
      if (s(v.request_id) === request && s(v.mihpayid)) found = v; else Object.values(v).forEach((x) => walk(x, depth + 1));
    };
    walk(o(json(await r.text())).transaction_details, 0);
  } catch { /* not confirmed */ }
  const t = found as Dict | null;
  if (!t) return nothing("A refund notice PayU would not confirm");
  return got([refundOnly(s(t.mihpayid), request, { "Refund id": request, "Amount": num(t.amt), "Status": s(t.status), "ARN": s(t.bank_arn) }, t)], `Refund of ${s(t.mihpayid)}`);
}

async function payu(k: NoticeKeys, raw: string, h: Headers): Promise<Notice> {
  const f = fields(raw, h.get("content-type") ?? "");
  if (s(f.action).toLowerCase() === "refund") return payuRefund(k, f);
  const g = (n: string) => (f[n] === null || f[n] === undefined ? "" : String(f[n]));
  if (!g("hash") || g("key") !== k.config.key || !k.secret.salt) return BAD;
  const extra = g("additional_charges") || g("additionalCharges");
  const parts = [k.secret.salt, g("status"), "", "", "", "", "", g("udf5"), g("udf4"), g("udf3"), g("udf2"), g("udf1"), g("email"), g("firstname"), g("productinfo"), g("amount"), g("txnid"), g("key")];
  if (!same(sha512((extra ? [extra, ...parts] : parts).join("|")), g("hash").toLowerCase())) return BAD;
  if (g("status").toLowerCase() !== "success" || !g("mihpayid")) return nothing(`Payment ${g("status")}`);
  const records = parsePayu({ Transaction_details: [{ ...f, id: g("mihpayid"), card_no: g("cardnum"), ibibo_code: g("bankcode") }] });
  return got(records, `Payment ${g("mihpayid")}`);
}

function easebuzz(k: NoticeKeys, raw: string, h: Headers): Notice {
  const f = fields(raw, h.get("content-type") ?? "");
  const g = (n: string) => (f[n] === null || f[n] === undefined ? "" : String(f[n]));
  const salt = k.secret.salt;
  if (!g("hash") || !salt) return BAD;
  if (g("refund_id") || g("refund_amount")) {
    if (!g("easepayid") || !same(sha512(`${k.config.key}|${g("easepayid")}|${salt}`), g("hash").toLowerCase())) return BAD;
    const key = g("refund_id") || g("merchant_refund_id") || "refund", st = g("refund_status") || g("status");
    return got([refundOnly(g("easepayid"), key, { "Refund id": key, "Amount": num(f.refund_amount), "Status": /refunded|success/i.test(st) ? st : `pending (${st})` }, f)], `Refund of ${g("easepayid")}`);
  }
  if (g("key") !== k.config.key) return BAD;
  const udf = [10, 9, 8, 7, 6, 5, 4, 3, 2, 1].map((n) => g(`udf${n}`));
  if (!same(sha512([salt, g("status"), ...udf, g("email"), g("firstname"), g("productinfo"), g("amount"), g("txnid"), g("key")].join("|")), g("hash").toLowerCase())) return BAD;
  if (g("status").toLowerCase() !== "success") return nothing(`Payment ${g("status")}`);
  return got(parseEasebuzz({ data: [f] }), `Payment ${g("easepayid")}`);
}

async function ccaDecrypt(working: string, enc: string): Promise<string | null> {
  if (!/^([0-9a-fA-F]{32})+$/.test(enc)) return null;
  try { return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-CBC", iv: IV }, await aesKey(working), unhex(enc))).replace(/\0+$/, ""); } catch { return null; }
}
// CCAvenue's own answer for an order: true only when it says the money was taken for this amount
async function ccaConfirmed(k: NoticeKeys, order: string, reference: string, amount: number): Promise<boolean> {
  try {
    const enc = hex(await crypto.subtle.encrypt({ name: "AES-CBC", iv: IV }, await aesKey(k.secret.working_key), new TextEncoder().encode(JSON.stringify({ order_no: order, reference_no: reference }))));
    const r = await gwFetch(`https://${k.mode === "test" ? "apitest" : "api"}.ccavenue.com/apis/servlet/DoWebTrans`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ enc_request: enc, access_code: k.config.access_code, command: "orderStatusTracker", request_type: "JSON", response_type: "JSON", version: "1.2" }).toString(), signal: AbortSignal.timeout(10000) });
    const p = new URLSearchParams((await r.text()).trim());
    if (p.get("status") !== "0") return false;
    const j = o(json((await ccaDecrypt(k.secret.working_key, (p.get("enc_response") ?? "").trim())) ?? ""));
    const t = isObj(j.Order_Status_Result) ? j.Order_Status_Result : j;
    return /^(successful|shipped|success)$/i.test(s(t.order_status)) && num(t.order_amt) === amount && (!s(t.reference_no) || s(t.reference_no) === reference);
  } catch { return false; }
}
async function ccavenue(k: NoticeKeys, raw: string, h: Headers): Promise<Notice> {
  const f = fields(raw, h.get("content-type") ?? "");
  if (!k.secret.working_key) return BAD;
  const plain = await ccaDecrypt(k.secret.working_key, s(f.encResp) || s(f.encResponse) || s(f.enc_response) || raw.trim());
  if (plain === null) return BAD;
  const d = fields(plain, "");
  const order = s(d.order_id) || s(d.order_no), reference = s(d.tracking_id) || s(d.reference_no), status = s(d.order_status), amount = num(d.amount ?? d.order_amt);
  if (!order && !reference) return BAD;
  if (!/^(success|successful|shipped)$/i.test(status) || !reference || amount === null) return nothing(`Order ${status || "notice"}`);
  const records: NoticeRecord[] = parseCcavenue({ order_Status_List: [{
    ...d, reference_no: reference, order_no: order, order_amt: amount, order_currncy: s(d.currency) || "INR", order_status: status,
    order_date_time: s(d.trans_date) || s(d.order_date_time), order_option_type: s(d.payment_mode) || s(d.order_option_type), order_card_name: s(d.card_name),
    order_bank_ref_no: s(d.bank_ref_no) || s(d.order_bank_ref_no), order_bill_name: s(d.billing_name) || s(d.order_bill_name),
    order_bill_email: s(d.billing_email) || s(d.order_bill_email), order_bill_tel: s(d.billing_tel) || s(d.order_bill_tel),
  }] }).records;
  if (!(await ccaConfirmed(k, order, reference, amount))) records.forEach((r) => { r.hold = "CCAvenue did not confirm this payment yet: check it in CCAvenue, then record it."; });
  return got(records, `Payment ${reference}`);
}

function hdfcRecords(order: Dict): NoticeRecord[] {
  const id = s(order.txn_id) || s(order.id) || s(order.order_id);
  if (!id) return [];
  const refunds = Object.fromEntries((Array.isArray(order.refunds) ? order.refunds : []).filter(isObj).map((r, i) => {
    const key = s(r.unique_request_id) || s(r.id) || `refund_${i + 1}`;
    return [key, { "Refund id": key, "Amount": num(r.amount), "Status": s(r.status), "Date": toIso(r.created), "Reference": s(r.ref) }];
  }));
  const notes = Object.fromEntries(Object.entries(order).filter(([k, v]) => /^udf\d+$/.test(k) && s(v)));
  const email = s(order.customer_email), phone = s(order.customer_phone), method = s(order.payment_method_type).toLowerCase() || null;
  return [record({
    id, order_id: s(order.order_id) || null, amount: num(order.amount), currency: s(order.currency) || "INR", status: s(order.status), paid_at: toIso(order.date_created), method,
    payer: { email: email === "noreply@campustwin.org" ? null : email || null, phone: phone || null },
    detail: {
      payment: { "Payment id": id, "Order id": s(order.order_id), "Status": s(order.status), "Amount": num(order.amount) },
      method: { "Method": method, "Payment method": s(order.payment_method) || null },
      payer: { "Email": email || null, "Phone": phone || null, "Customer id": s(order.customer_id) || null },
      refunds, notes,
    },
    source: "payment", raw: order,
  })];
}
async function hdfc(k: NoticeKeys, raw: string, h: Headers): Promise<Notice> {
  const password = k.secret.webhook_secret;
  if (!password || !same(`Basic ${Buffer.from(`eternity:${password}`).toString("base64")}`, h.get("authorization") ?? "")) return BAD;
  const b = o(json(raw)), event = s(b.event_name), sent = o(o(b.content).order);
  const orderId = s(sent.order_id);
  if (!orderId || !/^(ORDER_SUCCEEDED|ORDER_REFUNDED|AUTO_REFUND_SUCCEEDED|TXN_CHARGED)$/.test(event)) return nothing(event || "notice");
  let order: Dict | null = null;
  try {
    const base = k.mode === "test" ? "https://smartgateway.hdfcuat.bank.in" : "https://smartgateway.hdfc.bank.in";
    const r = await gwFetch(`${base}/orders/${encodeURIComponent(orderId)}`, { headers: { Authorization: `Basic ${btoa(`${k.secret.api_key}:`)}`, "x-merchantid": k.config.merchant_id,
      "x-customerid": s(sent.customer_id) || "campustwin", "x-resellerid": k.config.reseller_id, Accept: "application/json" }, signal: AbortSignal.timeout(10000) });
    const j = r.ok ? o(json(await r.text())) : {};
    if (s(j.order_id) === orderId) order = j;
  } catch { /* not confirmed */ }
  const from = order ?? sent;
  if (s(from.status).toUpperCase() !== "CHARGED") return nothing(`Order ${s(from.status)}`);
  const records = hdfcRecords(from);
  if (!order) records.forEach((r) => { r.hold = "HDFC did not confirm this payment yet: check it in SmartGateway, then record it."; r.detail.refunds = {}; });
  return got(records, `${event} ${orderId}`);
}

function testNotice(k: NoticeKeys, raw: string, h: Headers): Notice {
  const secret = k.secret.webhook_secret;
  if (!secret || !same(hmac(secret, raw, "hex"), h.get("x-eternity-signature") ?? "")) return BAD;
  const b = o(json(raw)), id = s(b.id), refund = o(b.refund);
  if (!id) return nothing("notice");
  if (s(refund.id)) return got([refundOnly(id, s(refund.id), { "Refund id": s(refund.id), "Amount": num(refund.amount), "Status": "processed" }, refund)], `Refund of ${id}`);
  const name = s(b.name) || null, email = s(b.email) || null, phone = s(b.phone) || null;
  return got([record({
    id, order_id: s(b.order_id) || null, amount: num(b.amount), currency: "INR", status: "captured", paid_at: toIso(b.paid_at) ?? new Date().toISOString(), method: s(b.method) || "upi",
    payer: { name, email, phone },
    detail: { payment: { "Payment id": id, "Status": "captured", "Amount": num(b.amount) }, payer: { "Name": name, "Email": email, "Phone": phone }, notes: o(b.notes) },
    source: "payment", raw: b,
  })], `Payment ${id}`);
}

export async function readNotice(provider: string, keys: NoticeKeys, raw: string, headers: Headers): Promise<Notice> {
  switch (provider) {
    case "razorpay": return razorpay(keys, raw, headers);
    case "cashfree": return cashfree(keys, raw, headers);
    case "payu": return payu(keys, raw, headers);
    case "easebuzz": return easebuzz(keys, raw, headers);
    case "ccavenue": return ccavenue(keys, raw, headers);
    case "hdfc": return hdfc(keys, raw, headers);
    case "test": return testNotice(keys, raw, headers);
    default: return BAD;
  }
}
