// Adapter test for 0307 with MOCKED provider responses (no real keys, no network). node scripts/test-0307-adapters.mjs
// What this proves: request shape (URL, headers, body), status mapping, idempotency reference, webhook signature checks, failure handling.
// What it cannot prove: that the live provider accepts the request; see the notes in each adapter.
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { ADAPTERS } from "../apps/hr/src/lib/payouts/index.ts";

const item = { id: 7, ref: "ETH55A1", name: "Asha O'Neil 2nd", account: "111122223333", ifsc: "SBIN0001234", amount: 45000.5, mode: "NEFT", code: "E01", month: "Oct 2026" };
const mock = (...answers) => {
  const calls = [];
  const f = async (url, init = {}) => {
    calls.push({ url, init, body: init.body && String(init.body).startsWith("{") || String(init.body ?? "").startsWith("[") ? JSON.parse(init.body) : init.body });
    const a = answers.length > 1 ? answers.shift() : answers[0];
    if (a instanceof Error) throw a;
    return new Response(JSON.stringify(a.body ?? {}), { status: a.status ?? 200, headers: { "content-type": "application/json" } });
  };
  return { f, calls };
};
const creds = (provider, mode, secrets, config = {}) => ({ provider, mode, secrets, config });
const header = (h) => (n) => h[n.toLowerCase()] ?? null;
let n = 0; const ok = (what) => { n++; console.log("ok", what); };

// ---------------- RazorpayX
{
  const a = ADAPTERS.razorpayx, c = creds("razorpayx", "test", { key_id: "rzp_test_x", key_secret: "s", webhook_secret: "whsec" }, { account_number: "2323230000000001" });
  const m = mock({ body: { id: "pout_1", status: "processing", utr: null } });
  const [o] = await a.send(c, [item], m.f);
  assert.equal(m.calls[0].url, "https://api.razorpay.com/v1/payouts");
  assert.equal(m.calls[0].init.headers["X-Payout-Idempotency"], "ETH55A1");
  assert.equal(m.calls[0].init.headers.Authorization, "Basic " + Buffer.from("rzp_test_x:s").toString("base64"));
  assert.equal(m.calls[0].body.amount, 4500050); assert.equal(m.calls[0].body.mode, "NEFT"); assert.equal(m.calls[0].body.purpose, "salary");
  assert.equal(m.calls[0].body.reference_id, "ETH55A1"); assert.match(m.calls[0].body.narration, /^[A-Za-z0-9 ]{1,30}$/);
  assert.deepEqual([o.id, o.status, o.providerRef], [7, "processing", "pout_1"]); ok("razorpayx send shape and mapping");
  assert.equal((await a.send(c, [item], mock({ body: { id: "p", status: "processed", utr: "U1" } }).f))[0].status, "paid");
  assert.equal((await a.send(c, [item], mock({ status: 400, body: { error: { description: "Invalid IFSC" } } }).f))[0].reason, "Invalid IFSC");
  assert.equal((await a.send(c, [item], mock({ status: 400, body: { error: { description: "bad" } } }).f))[0].status, "failed");
  assert.equal((await a.send(c, [item], mock({ status: 503 }).f))[0].status, "queued"); ok("razorpayx refusal fails, 5xx stays unsent");
  assert.equal((await a.send(c, [item], mock(new Error("net")).f))[0].status, "queued"); ok("razorpayx network error stays unsent");
  const body = JSON.stringify({ event: "payout.processed", payload: { payout: { entity: { id: "pout_1", reference_id: "ETH55A1", status: "processed", utr: "U9" } } } });
  const sig = createHmac("sha256", "whsec").update(body).digest("hex");
  assert.equal(await a.verify(body, header({ "x-razorpay-signature": sig }), c), true);
  assert.equal(await a.verify(body + " ", header({ "x-razorpay-signature": sig }), c), false);
  assert.equal(await a.verify(body, header({}), c), false);
  assert.deepEqual(a.parse(body), [{ ref: "ETH55A1", providerRef: "pout_1", status: "paid", utr: "U9", reason: undefined }]); ok("razorpayx webhook signature and parse");
  assert.deepEqual(a.parse("not json"), []);
  assert.equal((await a.test(c, mock({ status: 401 }).f)).ok, false); assert.equal((await a.test(c, mock({ body: {} }).f)).ok, true); ok("razorpayx test connection");
}

// ---------------- Cashfree
{
  const a = ADAPTERS.cashfree, c = creds("cashfree", "test", { client_id: "id", client_secret: "sec" }, { fundsource_id: "FS1" });
  const m = mock({ body: { transfer_id: "ETH55A1", cf_transfer_id: 99, status: "RECEIVED" } });
  const [o] = await a.send(c, [item], m.f);
  assert.equal(m.calls[0].url, "https://sandbox.cashfree.com/payout/transfers");
  assert.equal(m.calls[0].init.headers["x-client-id"], "id"); assert.equal(m.calls[0].init.headers["x-api-version"], "2024-01-01");
  assert.equal(m.calls[0].body.transfer_id, "ETH55A1"); assert.equal(m.calls[0].body.transfer_amount, 45000.5); assert.equal(m.calls[0].body.transfer_mode, "neft");
  assert.equal(m.calls[0].body.fundsource_id, "FS1"); assert.equal(m.calls[0].body.beneficiary_details.beneficiary_name, "Asha O Neil nd");
  assert.deepEqual([o.status, o.providerRef], ["processing", "99"]); ok("cashfree send shape (sandbox host, letters-only name)");
  const live = mock({ body: { transfer_id: "x", status: "SUCCESS", status_code: "COMPLETED", transfer_utr: "U" } });
  const [p] = await a.send({ ...c, mode: "live" }, [item], live.f);
  assert.equal(live.calls[0].url, "https://api.cashfree.com/payout/transfers"); assert.equal(p.status, "paid"); ok("cashfree live host, COMPLETED = paid");
  assert.equal((await a.send(c, [item], mock({ body: { transfer_id: "x", status: "SUCCESS", status_code: "SENT_TO_BENEFICIARY" } }).f))[0].status, "processing"); ok("cashfree SENT_TO_BENEFICIARY is not paid yet");
  assert.equal((await a.send(c, [item], mock({ body: { transfer_id: "x", status: "REVERSED", status_code: "BENE_BANK_DECLINED", status_description: "Bank declined" } }).f))[0].status, "reversed");
  const dup = mock({ status: 409, body: { message: "transfer_id already exists" } }, { body: { transfer_id: "ETH55A1", status: "SUCCESS", status_code: "COMPLETED" } });
  assert.equal((await a.send(c, [item], dup.f))[0].status, "paid"); assert.match(dup.calls[1].url, /transfers\?transfer_id=ETH55A1$/); ok("cashfree duplicate transfer_id asks status instead of paying twice");
  assert.equal((await a.send(c, [item], mock({ status: 400, body: { message: "bad ifsc" } }).f))[0].reason, "bad ifsc");
  assert.equal((await a.send(c, [item], mock({ status: 500 }).f))[0].status, "queued");
  const body = JSON.stringify({ type: "TRANSFER_SUCCESS", data: { transfer_id: "ETH55A1", cf_transfer_id: "99", status: "SUCCESS", status_code: "COMPLETED", transfer_utr: "U1" } });
  const ts = "1700000000", sig = createHmac("sha256", "sec").update(ts + body).digest("base64");
  assert.equal(await a.verify(body, header({ "x-webhook-signature": sig, "x-webhook-timestamp": ts }), c), true);
  assert.equal(await a.verify(body, header({ "x-webhook-signature": sig, "x-webhook-timestamp": "1700000001" }), c), false);
  assert.equal(a.parse(body)[0].status, "paid");
  assert.deepEqual(a.parse(JSON.stringify({ type: "TRANSFER_ACKNOWLEDGED", data: { transfer_id: "x" } })), []); ok("cashfree webhook signature (timestamp + body, base64) and parse");
  assert.equal((await a.test(c, mock({ status: 403 }).f)).ok, false); assert.equal((await a.test(c, mock({ status: 404 }).f)).ok, true);
}

// ---------------- PayU
{
  const a = ADAPTERS.payu, c = creds("payu", "test", { client_id: "id", client_secret: "sec" }, { merchant_id: "M1" });
  const m = mock({ body: { access_token: "TOK" } }, { body: { status: 0, msg: "ok" } });
  const [o] = await a.send(c, [item], m.f);
  assert.equal(m.calls[0].url, "https://uat-accounts.payu.in/oauth/token");
  assert.match(String(m.calls[0].body), /grant_type=client_credentials/); assert.match(String(m.calls[0].body), /scope=create_payout_transactions/);
  assert.equal(m.calls[1].url, "https://uatoneapi.payu.in/payout/v2/payment");
  assert.equal(m.calls[1].init.headers.authorization, "Bearer TOK"); assert.equal(m.calls[1].init.headers.payoutMerchantId, "M1");
  assert.ok(Array.isArray(m.calls[1].body)); assert.equal(m.calls[1].body[0].merchantRefId, "ETH55A1"); assert.equal(m.calls[1].body[0].amount, "45000.50");
  assert.equal(o.status, "processing"); ok("payu token then array payment, accepted = processing");
  const bad = mock({ body: { access_token: "T" } }, { body: { status: 1, data: [{ merchantRefId: "ETH55A1", error: "Invalid IFSC", code: 1004 }] } });
  assert.deepEqual((await a.send(c, [item], bad.f)).map((x) => [x.status, x.reason]), [["failed", "Invalid IFSC"]]);
  assert.equal((await a.send(c, [item], mock({ status: 401 }).f))[0].status, "failed"); ok("payu bad keys fail with a plain reason");
  const st = mock({ body: { access_token: "T" } }, { body: { data: { transactionDetails: [{ txnStatus: "SUCCESS", txnId: "t1", bankTransactionRefNo: "UTRX" }] } } });
  const s = await a.status(c, { id: 7, ref: "ETH55A1" }, st.f);
  assert.deepEqual([s.status, s.utr], ["paid", "UTRX"]);
  const st2 = mock({ body: { access_token: "T" } }, { body: { data: { transactionDetails: [{ txnStatus: "WEIRD" }] } } });
  assert.equal((await a.status(c, { id: 7, ref: "x" }, st2.f)).status, "processing"); ok("payu status: unknown word is never paid");
  assert.equal(await a.verify("{}", header({}), c), false);
  assert.deepEqual(a.parse(JSON.stringify({ merchantReferenceId: "ETH55A1", payuRefId: "z" })), [{ ref: "ETH55A1" }]); ok("payu webhook is a nudge only (no status trusted)");
}

// ---------------- Decentro
{
  const a = ADAPTERS.decentro, c = creds("decentro", "test", { client_id: "i", client_secret: "s", module_secret: "m", provider_secret: "p" }, { from_account: "VA123" });
  const m = mock({ body: { transactionStatus: "pending", decentroTxnId: "D1" } });
  const [o] = await a.send({ ...c, mode: "live" }, [{ ...item, mode: "RTGS", amount: 250000 }], m.f);
  assert.equal(m.calls[0].url, "https://in.decentro.tech/core_banking/money_transfer/initiate");
  assert.deepEqual(["client_id", "client_secret", "module_secret", "provider_secret"].map((k) => m.calls[0].init.headers[k]), ["i", "s", "m", "p"]);
  assert.equal(m.calls[0].body.reference_id, "ETH55A1"); assert.equal(m.calls[0].body.transfer_type, "RTGS"); assert.equal(m.calls[0].body.transfer_amount, "250000.00");
  assert.match(m.calls[0].body.purpose_message, /^[A-Za-z0-9 ]{5,35}$/);
  assert.deepEqual([o.status, o.providerRef], ["processing", "D1"]); ok("decentro send shape");
  assert.equal((await a.send(c, [item], mock({ body: { transactionStatus: "success", bankReferenceNumber: "B1" } }).f))[0].status, "paid");
  assert.equal((await a.send(c, [item], mock({ body: { transactionStatus: "failure", providerResponse: "Invalid account" } }).f))[0].reason, "Invalid account");
  assert.equal((await a.send(c, [item], mock({ status: 502 }).f))[0].status, "queued");
  assert.equal(await a.verify("{}", header({}), c), false); ok("decentro statuses and unsigned callback");
}

// nothing but failures or nothing recorded as paid from an empty answer
for (const a of Object.values(ADAPTERS)) assert.notEqual((await a.send(creds(a.id, "test", { client_id: "x", client_secret: "y", key_id: "k", key_secret: "s", module_secret: "m", provider_secret: "p" }, { merchant_id: "m" }), [item], mock({ body: {} }).f))[0]?.status, "paid");
ok("an empty provider answer is never taken as paid");
console.log(`\nALL ${n} CHECKS PASSED (mocked HTTP)`);
