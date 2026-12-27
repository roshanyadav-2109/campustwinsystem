import "server-only";
import { createHash } from "node:crypto";
import { gwFetch } from "@/lib/gateway-relay";
import { paytmChecksum } from "@/lib/gateway-signing";

// 0864 (fee merge P2c): "Test connection" for each payment gateway the office connects in Finance. Each check only asks the
// gateway something harmless with the institution's own keys (an order that does not exist, a status lookup); nothing is paid
// and nothing changes at the gateway. They are the same checks CampusTwin's connectors run (src/core/payments/*.ts, test()); the
// connectors themselves, which take payments, stay in CampusTwin: families pay there, never in Finance.
export type GatewayKeys = { config: Record<string, string>; secret: Record<string, string> };
export type TestResult = { ok: true; note?: string } | { ok: false; error: string };

const sha512 = (s: string) => createHash("sha512").update(s).digest("hex");

async function postForm(url: string, body: Record<string, string>): Promise<{ ok: boolean; status: number; text: string }> {
  try {
    const r = await gwFetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: new URLSearchParams(body).toString(),
      signal: AbortSignal.timeout(15000),
    });
    return { ok: r.ok, status: r.status, text: await r.text() };
  } catch {
    return { ok: false, status: 0, text: "" };
  }
}

async function razorpay(k: GatewayKeys): Promise<TestResult> {
  try {
    const r = await gwFetch("https://api.razorpay.com/v1/orders?count=1", {
      headers: { Authorization: `Basic ${btoa(`${k.config.key_id}:${k.secret.key_secret}`)}` }, signal: AbortSignal.timeout(15000),
    });
    if (r.ok) return { ok: true };
    return { ok: false, error: r.status === 401 ? "Razorpay did not accept these keys. Check the Key ID and Key Secret." : `Razorpay answered ${r.status}. Try again shortly.` };
  } catch {
    return { ok: false, error: "Razorpay could not be reached. Try again shortly." };
  }
}

async function payu(k: GatewayKeys, mode: string): Promise<TestResult> {
  const api = mode === "test" ? "https://test.payu.in/merchant/postservice.php?form=2" : "https://info.payu.in/merchant/postservice.php?form=2";
  const key = k.config.key, txn = "campustwincheck", command = "verify_payment";
  const r = await postForm(api, { key, command, var1: txn, hash: sha512(`${key}|${command}|${txn}|${k.secret.salt}`) });
  if (r.status === 403) return { ok: true, note: "Keys saved. PayU does not accept checks from our servers, so make one small test payment to confirm them." };
  if (!r.ok) return { ok: false, error: `PayU could not be reached (answer ${r.status}). Try again shortly.` };
  let j: { status?: number; msg?: string } = {};
  try { j = JSON.parse(r.text); } catch { return { ok: false, error: "PayU's answer could not be read. Try again shortly." }; }
  return j.status === 1 ? { ok: true } : { ok: false, error: `PayU did not accept these keys (${j.msg ?? "check the key and salt"}). Check test or live mode too.` };
}

async function cashfree(k: GatewayKeys, mode: string): Promise<TestResult> {
  const base = mode === "test" ? "https://sandbox.cashfree.com/pg" : "https://api.cashfree.com/pg";
  try {
    // an order that does not exist: 404 means the keys were accepted, 401 that they were not
    const r = await gwFetch(`${base}/orders/campustwin_connection_check`, {
      headers: { "x-client-id": k.config.app_id, "x-client-secret": k.secret.secret_key, "x-api-version": "2026-01-01", Accept: "application/json" },
      signal: AbortSignal.timeout(15000),
    });
    if (r.ok || r.status === 404) return { ok: true };
    return { ok: false, error: r.status === 401 ? "Cashfree did not accept these keys. Check the App ID and Secret key (and test or live mode)." : `Cashfree answered ${r.status}. Try again shortly.` };
  } catch {
    return { ok: false, error: "Cashfree could not be reached. Try again shortly." };
  }
}

async function easebuzz(k: GatewayKeys, mode: string): Promise<TestResult> {
  // Easebuzz's status lookup says "not found" even for wrong keys, so a Rs 1 link is asked for: it checks the key and the salt and
  // expires unused after 15 minutes
  const base = mode === "test" ? "https://testpay.easebuzz.in" : "https://pay.easebuzz.in";
  const f = { key: k.config.key, txnid: `ctcheck${Date.now()}`, amount: "1.00", productinfo: "Connection check", firstname: "Eternity", email: "noreply@campustwin.org",
    phone: "9999999999", surl: "https://campustwin.org/", furl: "https://campustwin.org/" };
  const hash = sha512([f.key, f.txnid, f.amount, f.productinfo, f.firstname, f.email, "", "", "", "", "", "", "", "", "", "", k.secret.salt].join("|"));
  const r = await postForm(`${base}/payment/initiateLink`, { ...f, hash });
  let j: { status?: number; error_desc?: string } = {};
  try { j = JSON.parse(r.text); } catch { return { ok: false, error: "Easebuzz could not be reached. Try again shortly." }; }
  return j.status === 1 ? { ok: true } : { ok: false, error: `Easebuzz did not accept these keys${j.error_desc ? ` (${j.error_desc})` : ""}. Check the key, salt and test or live mode.` };
}

// CCAvenue: AES-128-CBC with the MD5 of the working key and the fixed IV 00..0f, sent and answered as hex
export const IV = new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
export const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
export const unhex = (s: string) => { const o = new Uint8Array(s.length / 2); for (let i = 0; i < o.length; i++) o[i] = parseInt(s.slice(2 * i, 2 * i + 2), 16); return o; };
export async function aesKey(workingKey: string) {
  return crypto.subtle.importKey("raw", new Uint8Array(createHash("md5").update(workingKey).digest()), { name: "AES-CBC" }, false, ["encrypt", "decrypt"]);
}
async function ccavenue(k: GatewayKeys, mode: string): Promise<TestResult> {
  const api = `https://${mode === "test" ? "apitest" : "api"}.ccavenue.com/apis/servlet/DoWebTrans`;
  const key = await aesKey(k.secret.working_key);
  const enc = hex(await crypto.subtle.encrypt({ name: "AES-CBC", iv: IV }, key, new TextEncoder().encode(JSON.stringify({ order_no: "campustwincheck", reference_no: "" }))));
  const r = await postForm(api, { enc_request: enc, access_code: k.config.access_code, command: "orderStatusTracker", request_type: "JSON", response_type: "JSON", version: "1.2" });
  if (!r.ok) return { ok: false, error: `CCAvenue could not be reached (answer ${r.status}). Try again shortly.` };
  const p = new URLSearchParams(r.text.trim());
  const answer = p.get("enc_response") ?? "";
  if (p.get("status") === "1") {
    if (/access code|ip|merchant/i.test(answer)) return { ok: false, error: `CCAvenue did not accept these keys (${answer.slice(0, 120)}). Check the access code, the working key and test or live mode.` };
    return { ok: true, note: `Keys saved. CCAvenue answered: ${answer.slice(0, 120)}. Make one small test payment to confirm them.` };
  }
  if (!/^([0-9a-fA-F]{32})+$/.test(answer.trim())) return { ok: false, error: "CCAvenue's answer could not be read with this working key. Check the working key (it belongs to the access code)." };
  try {
    await crypto.subtle.decrypt({ name: "AES-CBC", iv: IV }, key, unhex(answer.trim()));
    return { ok: true };
  } catch {
    return { ok: false, error: "CCAvenue's answer could not be read with this working key. Check the working key (it belongs to the access code)." };
  }
}

async function hdfc(k: GatewayKeys, mode: string): Promise<TestResult> {
  const base = mode === "test" ? "https://smartgateway.hdfcuat.bank.in" : "https://smartgateway.hdfc.bank.in";
  try {
    const r = await gwFetch(`${base}/orders/campustwincheck01`, {
      headers: { Authorization: `Basic ${btoa(`${k.secret.api_key}:`)}`, "x-merchantid": k.config.merchant_id, "x-customerid": "campustwincheck",
        "x-resellerid": k.config.reseller_id, Accept: "application/json" },
      signal: AbortSignal.timeout(15000),
    });
    if (r.ok || r.status === 404 || r.status === 400) return { ok: true };
    if (r.status === 401 || r.status === 403) return { ok: false, error: "HDFC SmartGateway did not accept these keys. Check the merchant id, the API key and test or live mode." };
    return { ok: false, error: `HDFC SmartGateway answered ${r.status}. Try again shortly.` };
  } catch {
    return { ok: false, error: "HDFC SmartGateway could not be reached. Try again shortly." };
  }
}

// Paytm, SabPaisa and Instamojo: the same checks as CampusTwin's connectors (src/core/payments/{paytm,sabpaisa,instamojo}.ts)
async function paytm(k: GatewayKeys, mode: string): Promise<TestResult> {
  if (Buffer.byteLength(k.secret.merchant_key, "utf8") !== 16) return { ok: false, error: "A Paytm merchant key has 16 characters. Copy it again from the Paytm dashboard." };
  // a Rs 1 payment token is asked for: it checks the merchant ID and the key, and nothing is charged
  const mid = k.config.merchant_id, orderId = `ctcheck${Date.now()}`;
  const host = mode === "test" ? "https://securestage.paytmpayments.com" : "https://secure.paytmpayments.com";
  const body = JSON.stringify({ requestType: "Payment", mid, websiteName: mode === "test" ? "WEBSTAGING" : "DEFAULT", orderId,
    callbackUrl: "https://campustwin.org/", txnAmount: { value: "1.00", currency: "INR" }, userInfo: { custId: "ctcheck" } });
  try {
    const r = await gwFetch(`${host}/theia/api/v1/initiateTransaction?mid=${encodeURIComponent(mid)}&orderId=${orderId}`, {
      method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(15000),
      body: `{"body":${body},"head":{"signature":${JSON.stringify(paytmChecksum(body, k.secret.merchant_key))}}}`,
    });
    const i = ((await r.json()) as { body?: { resultInfo?: { resultStatus?: string; resultCode?: string } } }).body?.resultInfo;
    if (i?.resultStatus === "S") return { ok: true };
    return { ok: false, error: `Paytm did not accept these keys (code ${String(i?.resultCode ?? "").slice(0, 12)}). Check the merchant ID, the merchant key and test or live mode.` };
  } catch {
    return { ok: false, error: "Paytm could not be reached. Try again shortly." };
  }
}

async function sabpaisa(k: GatewayKeys, mode: string): Promise<TestResult> {
  // asking for a transaction that does not exist: "not found" means the API key and client code were accepted
  const base = mode === "test" ? "https://staging-sb-merchant-api.sabpaisa.in" : "https://merchant-api.sabpaisa.in";
  try {
    const r = await gwFetch(`${base}/api/v2/payments/enquiry`, {
      method: "POST", headers: { "X-Api-Key": k.secret.api_key, "Content-Type": "application/json", Accept: "application/json" }, signal: AbortSignal.timeout(15000),
      body: JSON.stringify({ clientCode: k.config.merchant_id, merchantTxnId: `ctcheck${Date.now()}` }),
    });
    const j = (await r.json().catch(() => null)) as { error?: { code?: string } } | null;
    if (r.status === 404 && j?.error?.code === "TRANSACTION_NOT_FOUND") return { ok: true, note: "SabPaisa accepted the API key and client code. The secret key is proven only by a payment." };
    if (r.status === 401 || r.status === 403) return { ok: false, error: "SabPaisa did not accept these keys. Check the client code, the API key and test or live mode." };
    return { ok: false, error: `SabPaisa answered ${r.status}. Try again shortly.` };
  } catch {
    return { ok: false, error: "SabPaisa could not be reached. Try again shortly." };
  }
}

async function instamojo(k: GatewayKeys, mode: string): Promise<TestResult> {
  const base = mode === "test" ? "https://test.instamojo.com" : "https://api.instamojo.com";
  const r = await postForm(`${base}/oauth2/token/`, { grant_type: "client_credentials", client_id: k.config.client_id, client_secret: k.secret.client_secret });
  if (r.ok && /"access_token"/.test(r.text)) return { ok: true };
  return { ok: false, error: r.status === 400 || r.status === 401 ? "Instamojo did not accept these keys. Check the client ID, the client secret and test or live mode." : "Instamojo could not be reached. Try again shortly." };
}

export async function testGatewayKeys(provider: string, mode: string, k: GatewayKeys): Promise<TestResult> {
  switch (provider) {
    case "test": return { ok: true, note: "The test gateway moves no money; nothing to check." };
    case "razorpay": return razorpay(k);
    case "payu": return payu(k, mode);
    case "cashfree": return cashfree(k, mode);
    case "easebuzz": return easebuzz(k, mode);
    case "ccavenue": return ccavenue(k, mode);
    case "hdfc": return hdfc(k, mode);
    case "paytm": return paytm(k, mode);
    case "sabpaisa": return sabpaisa(k, mode);
    case "instamojo": return instamojo(k, mode);
    default: return { ok: false, error: "A connection test is not available for this gateway." };
  }
}
