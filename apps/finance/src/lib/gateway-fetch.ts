import "server-only";
import { createHash } from "node:crypto";
import { gwFetch } from "@/lib/gateway-relay";
import { aesKey, hex, unhex, IV, type GatewayKeys } from "@/lib/gateway-test";
import {
  parseRazorpayPayments, parseRazorpayRecon, parseRazorpayRefunds, parseRazorpayDisputes, parseCashfreeRecon, parseCashfreePayments,
  parsePayu, parseEasebuzz, parseCcavenue, testPayments, istDay, isObj, type GwRecord, type Sample,
} from "@/lib/gateway-parse";

// Past payments from the institution's own gateway, one page at a time (the screen calls again with `next` until it is null, so
// each call stays short and within the Worker's limits). Only reads; nothing changes at the gateway. Official APIs:
//   Razorpay  GET /v1/payments, /v1/settlements/recon/combined, /v1/refunds, /v1/disputes
//   Cashfree  POST /pg/recon (settled payments, their refunds and disputes), GET /pg/orders/{id}/payments (method details)
//   PayU      postservice.php get_Transaction_Details
//   Easebuzz  POST /transaction/v2/retrieve/date
//   CCAvenue  orderLookup (CCAvenue answers only from a server address it has registered)
//   HDFC SmartGateway has no date-range listing with an API key: its report is uploaded as CSV.
// Keys and answers are never logged; errors carry only the gateway's status and a short message.
export type Cursor = Record<string, unknown>;
export type Page = { records: GwRecord[]; next: Cursor | null; note?: string };
export type FetchOpts = { email?: string; samples?: Sample[] };

const sha512 = (s: string) => createHash("sha512").update(s).digest("hex");
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const unix = (d: string, end = false) => Math.floor(Date.parse(`${d}T${end ? "23:59:59" : "00:00:00"}+05:30`) / 1000);
const dmy = (d: string) => d.split("-").reverse().join("-");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const inRange = (r: GwRecord, from: string, to: string) => r.amount === null || !r.paid_at || (istDay(r.paid_at) >= from && istDay(r.paid_at) <= to);

export class GatewayError extends Error {}

async function call(label: string, url: string, init: RequestInit & { body?: string }): Promise<{ status: number; text: string }> {
  for (let attempt = 0; ; attempt++) {
    let r: Response;
    try { r = await gwFetch(url, { ...init, signal: AbortSignal.timeout(20000) }); }
    catch { throw new GatewayError(`${label} could not be reached. Try again shortly.`); }
    if (r.status === 429) {                                   // too fast: wait as asked, once or twice
      if (attempt >= 2) throw new GatewayError(`${label} is limiting requests. Wait a minute and press Continue.`);
      await sleep(Math.min(Number(r.headers.get("retry-after")) || 2, 5) * 1000);
      continue;
    }
    return { status: r.status, text: await r.text() };
  }
}
function json(label: string, r: { status: number; text: string }): unknown {
  let j: unknown = null;
  try { j = JSON.parse(r.text); } catch { /* not JSON */ }
  if (r.status === 401 || r.status === 403) throw new GatewayError(`${label} did not accept these keys for reading payments (answer ${r.status}). Check the keys, or upload the report as CSV.`);
  if (r.status < 200 || r.status > 299 || j === null) {
    const e = isObj(j) ? (isObj(j.error) ? j.error.description : j.message ?? j.msg) : null;
    throw new GatewayError(`${label} answered ${r.status}${e ? `: ${String(e).slice(0, 160)}` : ""}`);
  }
  return j;
}

// ------------------------------------------------------------ Razorpay
async function razorpay(k: GatewayKeys, from: string, to: string, c: Cursor): Promise<Page> {
  const headers = { Authorization: `Basic ${btoa(`${k.config.key_id}:${k.secret.key_secret}`)}`, Accept: "application/json" };
  const get = async (path: string) => json("Razorpay", await call("Razorpay", `https://api.razorpay.com/v1${path}`, { headers }));
  const phase = String(c.phase ?? "payments"), skip = Number(c.skip ?? 0);
  if (phase === "payments") {
    const q = `from=${unix(from)}&to=${unix(to, true)}&count=100&skip=${skip}`;
    let body: unknown;
    try { body = await get(`/payments?${q}&expand[]=card&expand[]=emi`); }
    catch (e) { if (!(e instanceof GatewayError) || !/answered 400/.test(e.message)) throw e; body = await get(`/payments?${q}`); }
    const all = parseRazorpayPayments(body);
    const count = isObj(body) && Array.isArray(body.items) ? body.items.length : 0;
    return { records: all.filter((r) => r.status === "captured"), next: count === 100 ? { phase, skip: skip + 100 } : { phase: "recon", month: from.slice(0, 7), skip: 0 } };
  }
  // the rest only adds detail; a key without access to it must not lose the payments
  try {
    if (phase === "recon") {
      const month = String(c.month);
      const body = await get(`/settlements/recon/combined?year=${month.slice(0, 4)}&month=${month.slice(5, 7)}&count=1000&skip=${skip}`);
      const count = isObj(body) && Array.isArray(body.items) ? body.items.length : 0;
      // money is settled a few days after it is paid: read on to the month after the range
      const last = [addDays(to, 15), istDay(new Date().toISOString())].sort()[0].slice(0, 7);
      const after = addDays(`${month}-28`, 7).slice(0, 7);
      return { records: parseRazorpayRecon(body), next: count === 1000 ? { phase, month, skip: skip + 1000 } : after <= last ? { phase, month: after, skip: 0 } : { phase: "refunds", skip: 0 } };
    }
    if (phase === "refunds") {
      const body = await get(`/refunds?from=${unix(from)}&to=${Math.floor(Date.now() / 1000)}&count=100&skip=${skip}`);
      const count = isObj(body) && Array.isArray(body.items) ? body.items.length : 0;
      return { records: parseRazorpayRefunds(body), next: count === 100 && skip < 4900 ? { phase, skip: skip + 100 } : { phase: "disputes", skip: 0 } };
    }
    const body = await get(`/disputes?count=100&skip=${skip}`);
    const count = isObj(body) && Array.isArray(body.items) ? body.items.length : 0;
    return { records: parseRazorpayDisputes(body), next: count === 100 && skip < 900 ? { phase, skip: skip + 100 } : null };
  } catch (e) {
    if (!(e instanceof GatewayError)) throw e;
    const what = phase === "recon" ? "Settlement details" : phase === "refunds" ? "Refunds" : "Disputes";
    return { records: [], next: phase === "recon" ? { phase: "refunds", skip: 0 } : phase === "refunds" ? { phase: "disputes", skip: 0 } : null, note: `${what} could not be read from Razorpay.` };
  }
}

// ------------------------------------------------------------ Cashfree
async function cashfree(k: GatewayKeys, mode: string, from: string, to: string, c: Cursor): Promise<Page> {
  const base = mode === "test" ? "https://sandbox.cashfree.com/pg" : "https://api.cashfree.com/pg";
  const headers = { "x-client-id": k.config.app_id, "x-client-secret": k.secret.secret_key, "x-api-version": "2026-01-01", Accept: "application/json", "Content-Type": "application/json" };
  // the report is by settlement, a few days after the payment: ask a week past the range, in 30-day windows
  const last = [addDays(to, 7), istDay(new Date().toISOString())].sort()[0];
  const start = String(c.start ?? from);
  const end = [addDays(start, 29), last].sort()[0];
  const body = json("Cashfree", await call("Cashfree", `${base}/recon`, {
    method: "POST", headers,
    body: JSON.stringify({ pagination: { limit: 25, cursor: c.cursor ?? null }, filters: { start_date: new Date(unix(start) * 1000).toISOString(), end_date: new Date(unix(end, true) * 1000).toISOString() } }),
  }));
  const records = parseCashfreeRecon(body).filter((r) => inRange(r, from, to));
  const extra: GwRecord[] = [];
  let note: string | undefined;
  const orders = [...new Set(records.filter((r) => r.amount !== null && r.order_id).map((r) => r.order_id!))];
  for (let i = 0; i < orders.length; i += 4) {                 // four at a time
    await Promise.all(orders.slice(i, i + 4).map(async (o) => {
      try {
        const j = json("Cashfree", await call("Cashfree", `${base}/orders/${encodeURIComponent(o)}/payments`, { headers }));
        extra.push(...parseCashfreePayments(j));
      } catch { note = "Card and UPI details of some payments could not be read from Cashfree."; }
    }));
  }
  const cursor = isObj(body) && typeof body.cursor === "string" && body.cursor && Array.isArray(body.data) && body.data.length ? body.cursor : null;
  const after = addDays(end, 1);
  return { records: [...records, ...extra], next: cursor ? { start, cursor } : after <= last ? { start: after } : null, note };
}

// ------------------------------------------------------------ PayU
async function payu(k: GatewayKeys, mode: string, from: string, to: string, c: Cursor): Promise<Page> {
  const api = mode === "test" ? "https://test.payu.in/merchant/postservice.php?form=2" : "https://info.payu.in/merchant/postservice.php?form=2";
  const command = "get_Transaction_Details", key = k.config.key;
  const records: GwRecord[] = [];
  let day = String(c.day ?? from);
  for (let n = 0; n < 7 && day <= to; n++, day = addDays(day, 1)) {      // a day per request, a week per step
    const seen = new Set<string>();
    for (let page = 1; page <= 20; page++) {
      const form: Record<string, string> = { key, command, var1: day, var2: day, hash: sha512(`${key}|${command}|${day}|${k.secret.salt}`), ...(page > 1 ? { var3: String(page) } : {}) };
      const j = json("PayU", await call("PayU", api, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" }, body: new URLSearchParams(form).toString() }));
      if (!isObj(j) || String(j.status) !== "1") throw new GatewayError(`PayU did not give the transactions${isObj(j) && j.msg ? `: ${String(j.msg).slice(0, 160)}` : ""}`);
      const list = Array.isArray(j.Transaction_details) ? j.Transaction_details : [];
      const fresh = list.filter((x) => isObj(x) && !seen.has(String(x.id)));
      fresh.forEach((x) => seen.add(String((x as { id: unknown }).id)));
      records.push(...parsePayu({ Transaction_details: fresh }));
      if (!fresh.length || list.length < 100) break;            // a short answer is the whole day
    }
  }
  return { records, next: day <= to ? { day } : null };
}

// ------------------------------------------------------------ Easebuzz
async function easebuzz(k: GatewayKeys, mode: string, from: string, to: string, c: Cursor, email: string): Promise<Page> {
  if (!email) throw new GatewayError("Enter the email of the Easebuzz account.");
  const base = mode === "test" ? "https://testdashboard.easebuzz.in" : "https://dashboard.easebuzz.in";
  const start = dmy(from), end = dmy(to), key = k.config.key;
  const j = json("Easebuzz", await call("Easebuzz", `${base}/transaction/v2/retrieve/date`, {
    method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ key, hash: sha512([key, email, start, end, k.secret.salt].join("|")), merchant_email: email, date_range: { start_date: start, end_date: end },
      additional_data: "transaction_charges,payout_details,settlement_amount", ...(c.page ? { page: c.page } : {}) }),
  }));
  if (!isObj(j) || !j.status) throw new GatewayError(`Easebuzz did not give the transactions${isObj(j) ? `: ${String(j.msg ?? j.message ?? j.error_desc ?? "check the key, salt and account email").slice(0, 160)}` : ""}`);
  const next = typeof j.next === "string" && j.next ? j.next : null;
  return { records: parseEasebuzz(j), next: next && next !== c.page ? { page: next } : null };
}

// ------------------------------------------------------------ CCAvenue
async function ccavenue(k: GatewayKeys, mode: string, from: string, to: string, c: Cursor): Promise<Page> {
  const api = `https://${mode === "test" ? "apitest" : "api"}.ccavenue.com/apis/servlet/DoWebTrans`;
  const key = await aesKey(k.secret.working_key);
  const page = Number(c.page ?? 1);
  const enc = hex(await crypto.subtle.encrypt({ name: "AES-CBC", iv: IV }, key, new TextEncoder().encode(JSON.stringify({ from_date: dmy(from), to_date: dmy(to), page_number: page }))));
  const r = await call("CCAvenue", api, {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ enc_request: enc, access_code: k.config.access_code, command: "orderLookup", request_type: "JSON", response_type: "JSON", version: "1.2" }).toString(),
  });
  if (r.status !== 200) throw new GatewayError(`CCAvenue answered ${r.status}`);
  const p = new URLSearchParams(r.text.trim());
  const answer = (p.get("enc_response") ?? "").trim();
  if (p.get("status") !== "0") throw new GatewayError(`CCAvenue refused: ${answer.slice(0, 160) || "no reason given"}. CCAvenue answers only from a registered server address; you can upload its report as CSV instead.`);
  let j: unknown;
  try { j = JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-CBC", iv: IV }, key, unhex(answer))).replace(/\0+$/, "")); }
  catch { throw new GatewayError("CCAvenue's answer could not be read with this working key."); }
  const out = parseCcavenue(j);
  if (out.error && !/no record|not found/i.test(out.error)) throw new GatewayError(`CCAvenue: ${out.error.slice(0, 160)}`);
  return { records: out.records, next: page < out.pages && page < 200 ? { page: page + 1 } : null };
}

export async function fetchPayments(provider: string, keys: GatewayKeys, mode: string, from: string, to: string, cursor: Cursor = {}, opts: FetchOpts = {}): Promise<Page> {
  switch (provider) {
    case "test": return { records: testPayments(from, to, opts.samples ?? []), next: null };
    case "razorpay": return razorpay(keys, from, to, cursor);
    case "cashfree": return cashfree(keys, mode, from, to, cursor);
    case "payu": return payu(keys, mode, from, to, cursor);
    case "easebuzz": return easebuzz(keys, mode, from, to, cursor, opts.email ?? "");
    case "ccavenue": return ccavenue(keys, mode, from, to, cursor);
    default: throw new GatewayError("This gateway cannot list past payments. Upload its report as CSV.");
  }
}
