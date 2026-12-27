// Offline test of Paytm, SabPaisa and Instamojo signing and answer reading. No network, no keys of anyone.
// Run: node --experimental-strip-types --test scripts/test-payment-connectors.mjs
// Answers are shaped as the official guides show them (read 27 Dec 2026, named in paytm.ts, sabpaisa.ts, instamojo.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createDecipheriv, createHash, createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  PAYTM_IV, attemptId, instamojoPayment, instamojoPurpose, instamojoRequest, orderOf, paytmChecksum, paytmRead, sabpaisaChecksum, sabpaisaRead, together,
} from "../src/core/payments/answers.ts";

const ID = "0123456789abcdef01234567";
const status = (a) => a.status;
const GARBLED = [null, undefined, "", "<html>Server Down</html>", 42, [], {}, { body: null }, { body: {} }, { status: "SUCCESS" }, { success: true }];

test("Paytm checksum follows Paytm's library", () => {
  const key = "abcdefgh12345678", body = '{"mid":"M","orderId":"O"}';
  const d = createDecipheriv("aes-128-cbc", Buffer.from(key), Buffer.from(PAYTM_IV));
  const plain = Buffer.concat([d.update(paytmChecksum(body, key), "base64"), d.final()]).toString();
  const salt = plain.slice(-4);
  assert.equal(plain, createHash("sha256").update(`${body}|${salt}`).digest("hex") + salt);
  assert.equal(paytmChecksum(body, key, "AbCd"), paytmChecksum(body, key, "AbCd"));
  assert.notEqual(paytmChecksum(body, key, "AbCd"), paytmChecksum(body.replace("O", "P"), key, "AbCd"));
  const finance = readFileSync(new URL("../apps/finance/src/lib/gateway-signing.ts", import.meta.url), "utf8").replace(/\r/g, "");
  const core = readFileSync(new URL("../src/core/payments/answers.ts", import.meta.url), "utf8").replace(/\r/g, "");
  assert.ok(core.includes(finance.slice(finance.indexOf("export const PAYTM_IV")).trim()), "Finance's Paytm checksum differs");
});

const paytm = (over = {}, result = {}) => ({
  body: { resultInfo: { resultStatus: "TXN_SUCCESS", resultCode: "01", ...result }, txnId: "T1", orderId: ID, mid: "MID1", txnAmount: "100.00", paymentMode: "UPI", txnDate: "2026-12-27 12:35:20.0", ...over },
});
const wantP = { orderId: ID, mid: "MID1", amount: 100 };

test("Paytm: paid only for our order, merchant and amount", () => {
  const ok = paytmRead(paytm(), wantP);
  assert.deepEqual([ok.status, ok.paymentId, ok.amount, ok.paidAt], ["paid", "T1", 100, "2026-12-27T07:05:20.000Z"]);
  for (const bad of [{ txnAmount: "1.00" }, { txnAmount: "100.01" }, { txnAmount: "abc" }, { orderId: "other" }, { mid: "MID2" }, { txnId: "" }]) assert.equal(status(paytmRead(paytm(bad), wantP)), "unknown");
  assert.equal(status(paytmRead(paytm({}, { resultCode: "400" }), wantP)), "unknown");
});
test("Paytm: pending, declined, not found and garbled", () => {
  assert.equal(status(paytmRead(paytm({}, { resultStatus: "PENDING", resultCode: "402" }), wantP)), "pending");
  assert.equal(status(paytmRead(paytm({}, { resultStatus: "TXN_FAILURE", resultCode: "227" }), wantP)), "failed");
  // "Server Down" and "Mid is invalid" also say TXN_FAILURE: they are not an answer about the money
  for (const code of ["501", "335", "999"]) assert.equal(status(paytmRead(paytm({}, { resultStatus: "TXN_FAILURE", resultCode: code }), wantP)), "unknown");
  assert.equal(status(paytmRead(paytm({}, { resultStatus: "TXN_FAILURE", resultCode: "334" }), wantP)), "none");
  assert.equal(status(paytmRead({ body: { resultInfo: { resultStatus: "NO_RECORD_FOUND", resultCode: "331" } } }, wantP)), "none");
  for (const g of GARBLED) assert.equal(status(paytmRead(g, wantP)), "unknown");
});

test("SabPaisa checksum", () => {
  assert.equal(sabpaisaChecksum("k", "M1", ID, 10000, "INR", 1700000000), createHmac("sha256", "k").update(`M1|${ID}|10000|INR|1700000000`).digest("hex"));
});
const sab = (over = {}) => ({ success: true, txnId: "SP1", merchantId: "M1", merchantTxnId: ID, amountPaise: 10000, currency: "INR", status: "SUCCESS", paymentMode: "UPI", requestAmount: 100, paidAmount: 101.18, completedAt: "2026-12-27T07:05:20Z", ...over });
const wantS = { txnId: ID, merchantId: "M1", amount: 100 };
test("SabPaisa: paid only for our order and amount", () => {
  const ok = sabpaisaRead(200, sab(), wantS);
  assert.deepEqual([ok.status, ok.paymentId, ok.amount], ["paid", "SP1", 100]);
  for (const bad of [{ amountPaise: 100 }, { amountPaise: 10001 }, { paidAmount: 1 }, { paidAmount: "x" }, { merchantTxnId: "other" }, { merchantId: "M2" }, { currency: "USD" }, { txnId: "" }]) assert.equal(status(sabpaisaRead(200, sab(bad), wantS)), "unknown");
});
test("SabPaisa: other answers", () => {
  for (const s of ["PENDING", "PROCESSING"]) assert.equal(status(sabpaisaRead(200, sab({ status: s }), wantS)), "pending");
  assert.equal(status(sabpaisaRead(200, sab({ status: "FAILED" }), wantS)), "failed");
  for (const s of ["TIMEOUT", "NEW_WORD", ""]) assert.equal(status(sabpaisaRead(200, sab({ status: s }), wantS)), "unknown");
  assert.equal(status(sabpaisaRead(404, { success: false, error: { code: "TRANSACTION_NOT_FOUND" } }, wantS)), "none");
  assert.equal(status(sabpaisaRead(404, {}, wantS)), "unknown");
  assert.equal(status(sabpaisaRead(500, sab(), wantS)), "unknown");
  for (const g of GARBLED) assert.equal(status(sabpaisaRead(200, g, wantS)), "unknown");
});
test("several attempts", () => {
  const paid = { status: "paid", paymentId: "a", amount: 1 }, failed = { status: "failed", reason: "x" };
  assert.equal(status(together([{ status: "unknown" }, paid])), "paid");
  assert.equal(status(together([failed, { status: "unknown" }])), "unknown");
  assert.equal(status(together([failed, { status: "pending" }, { status: "none" }])), "pending");
  assert.equal(status(together([failed, { status: "none" }])), "failed");
  assert.equal(status(together([{ status: "none" }, { status: "none" }])), "unknown");
  assert.equal(attemptId(ID, 1, "_"), ID);
  assert.equal(orderOf(attemptId(ID, 3, "-")), ID);
  assert.equal(orderOf(`${ID}x`), null);
});

const base = "https://api.instamojo.com";
const req = (over = {}) => ({ id: "req12345", purpose: instamojoPurpose(ID), amount: "100.00", status: "Completed", longurl: "https://www.instamojo.com/@a/req12345", payments: [`${base}/v2/payments/MOJO1/`], ...over });
const wantR = { base, id: "req12345", publicId: ID, amount: 100 };
const pay = (over = {}) => ({ id: "MOJO1", payment_request: `${base}/v2/payment_requests/req12345/`, status: true, currency: "INR", amount: "100.00", instrument_type: "UPI", fees: "2.00", created_at: "2026-12-27T07:05:20Z", ...over });
const wantI = { requestId: "req12345", amount: 100 };
test("Instamojo: the request must be ours", () => {
  assert.ok(instamojoRequest(req(), wantR));
  assert.equal(instamojoPurpose(ID).length, 29);
  for (const bad of [{ id: "other" }, { purpose: "Fees x" }, { amount: "1.00" }, { payments: "x" }, { payments: ["https://evil.example/v2/payments/MOJO1/"] }, { payments: [`${base}/v2/payments/../x/`] }]) assert.equal(instamojoRequest(req(bad), wantR), null);
  for (const g of GARBLED) assert.equal(instamojoRequest(g, wantR), null);
});
test("Instamojo: paid only for our request and amount", () => {
  const ok = instamojoPayment(pay(), wantI);
  assert.deepEqual([ok.status, ok.paymentId, ok.amount, ok.providerOrderId, ok.fee], ["paid", "MOJO1", 100, "req12345", 2]);
  for (const bad of [{ amount: "1.00" }, { currency: "USD" }, { status: "true" }, { payment_request: `${base}/v2/payment_requests/other/` }, { id: "" }]) assert.equal(status(instamojoPayment(pay(bad), wantI)), "unknown");
  assert.equal(status(instamojoPayment(pay({ status: null }), wantI)), "pending");
  assert.equal(status(instamojoPayment(pay({ status: false }), wantI)), "failed");
  for (const g of GARBLED) assert.equal(status(instamojoPayment(g, wantI)), "unknown");
});

test("Admissions runs the same connector code", () => {
  for (const f of ["answers", "paytm", "sabpaisa", "instamojo"]) {
    const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8").replace(/\r/g, "");
    assert.equal(read(`../apps/admissions/src/lib/payments/${f}.ts`), read(`../src/core/payments/${f}.ts`), f);
  }
});
