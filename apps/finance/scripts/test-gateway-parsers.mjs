// Parsers of past gateway payments, on responses shaped as each gateway's documentation shows them (shortened).
// Run: npm test (node 22.18+ reads the .ts file as it is).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parseRazorpayPayments, parseRazorpayRecon, parseRazorpayRefunds, parseCashfreeRecon, parseCashfreePayments,
  parsePayu, parseEasebuzz, parseCcavenue, parseReport, testPayments, scrub, toIso, istDay,
} from "../src/lib/gateway-parse.ts";

test("times: unix seconds and Indian local text", () => {
  assert.equal(toIso(1567674599), "2019-09-05T09:09:59.000Z");
  assert.equal(toIso("2020-10-20 01:00:00"), "2020-10-19T19:30:00.000Z");
  assert.equal(toIso("20-10-2020 13:05"), "2020-10-20T07:35:00.000Z");
  assert.equal(toIso("5 Dec 2026 1:00 PM"), "2026-12-05T07:30:00.000Z");
  assert.equal(istDay("2026-12-04T19:00:00Z"), "2026-12-05");
  assert.equal(toIso("soon"), null);
});

test("full card and account numbers and secrets are never kept", () => {
  const s = scrub({ card_no: "4111111111111111", cardnum: "512345XXXXXX2346", netbanking_account_number: "123456789012", hash: "abc", key: "k", udf1: "4111 1111 1111 1111", bank_ref_no: "123456789012" });
  assert.deepEqual(s, { card_no: "XXXX1111", cardnum: "512345XXXXXX2346", netbanking_account_number: "XXXX9012", udf1: "XXXX1111", bank_ref_no: "123456789012" });
});

test("Razorpay payments (paise), settlement recon and refunds", () => {
  const [p] = parseRazorpayPayments({ entity: "collection", count: 1, items: [{ id: "pay_1", entity: "payment", amount: 100000, currency: "INR", status: "captured", order_id: "order_1", method: "card",
    email: "Gaurav@example.com", contact: "+919000090000", fee: 2360, tax: 360, created_at: 1606985209, captured: true, notes: { admission_no: "A-12" }, amount_refunded: 0,
    card: { last4: "4366", network: "Visa", type: "credit", issuer: "UTIB", name: "Gaurav" }, acquirer_data: { auth_code: "0125" } }] });
  assert.equal(p.amount, 1000);
  assert.equal(p.fee, 23.6);
  assert.equal(p.payer.email, "gaurav@example.com");
  assert.equal(p.detail.method["Card network"], "Visa");
  assert.equal(p.detail.method["Card last 4"], "4366");
  assert.equal(p.detail.fees["GST on fee"], 3.6);
  assert.equal(p.detail.notes.admission_no, "A-12");
  assert.equal(p.raw.payment.id, "pay_1");
  const [s] = parseRazorpayRecon({ items: [{ entity_id: "pay_1", type: "payment", credit: 97640, fee: 2360, tax: 360, settled: true, settled_at: 1568176960, settlement_id: "setl_1", settlement_utr: "1568176960vxp0rj" }] });
  assert.equal(s.amount, null);
  assert.equal(s.detail.settlement.UTR, "1568176960vxp0rj");
  assert.equal(s.detail.settlement["Net settled amount"], 976.4);
  const [r] = parseRazorpayRefunds({ items: [{ id: "rfnd_1", payment_id: "pay_1", amount: 5000, status: "processed", created_at: 1568176960 }] });
  assert.equal(r.id, "pay_1");
  assert.equal(r.detail.refunds.rfnd_1.Amount, 50);
});

test("Cashfree reconciliation events and order payments", () => {
  const rows = parseCashfreeRecon({ cursor: "x", limit: 10, data: [
    { event_details: { event_type: "PAYMENT", event_settlement_amount: 9.76, event_amount: 10, event_time: "2022-07-20T10:00:00+05:30" }, order_details: { order_id: "order_9", order_amount: 10, order_tags: { admission_no: "A-1" } },
      customer_details: { customer_name: "Asha", customer_email: "asha@example.com", customer_phone: "9000000001", customer_bank_account_number: "1234567890" },
      payment_details: { cf_payment_id: 885, payment_amount: 10, payment_currency: "INR", payment_time: "2022-07-20T10:00:00+05:30", payment_group: "upi", status: "SUCCESS", payment_service_charge: 0.2, payment_service_tax: 0.04 },
      settlement_details: { cf_settlement_id: 17, utr: "UTR9", settlement_date: "2022-07-21T10:00:00+05:30" } },
    { event_details: { event_type: "REFUND", event_amount: 4, event_status: "SUCCESS" }, payment_details: { cf_payment_id: 885 }, refund_details: { refund_id: "rf1", refund_arn: "ARN1" } },
  ] });
  assert.equal(rows.length, 2);
  assert.equal(rows[0].id, "885");
  assert.equal(rows[0].fee, 0.24);
  assert.equal(rows[0].detail.settlement.UTR, "UTR9");
  assert.equal(rows[0].detail.notes.admission_no, "A-1");
  assert.equal(rows[0].raw.settlement.customer_details.customer_bank_account_number, "XXXX7890");
  assert.equal(rows[1].amount, null);
  assert.equal(rows[1].detail.refunds.rf1.ARN, "ARN1");
  const [d] = parseCashfreePayments([{ cf_payment_id: 885, payment_status: "SUCCESS", is_captured: true, payment_method: { card: { card_network: "rupay", card_number: "XXXXXXXXXXXX1111", card_type: "debit_card", card_bank_name: "SBI" } } }, { cf_payment_id: 886, payment_status: "FAILED" }]);
  assert.equal(d.detail.method["Card last 4"], "1111");
  assert.equal(d.detail.method.Method, "card");
});

test("PayU get_Transaction_Details keeps successful payments only", () => {
  const rows = parsePayu({ status: 1, msg: "Transaction Fetched Successfully", Transaction_details: [
    { id: "403993715521937565", status: "captured", txnid: "abc123", firstname: "Ashish", lastname: "K", addedon: "2020-10-20 10:00:00", amount: "500.00", mode: "CC", card_no: "512345XXXXXX2346", bank_name: "Credit Card", email: "a@example.com", phone: "9000000002", mer_service_fee: "10.00", mer_service_tax: "1.80", udf1: "A-7" },
    { id: "2", status: "failed", amount: "1.00" },
  ] });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].amount, 500);
  assert.equal(rows[0].fee, 11.8);
  assert.equal(rows[0].order_id, "abc123");
  assert.equal(rows[0].payer.name, "Ashish K");
  assert.equal(rows[0].detail.notes.udf1, "A-7");
});

test("Easebuzz transaction date answer", () => {
  const rows = parseEasebuzz({ status: true, count: 2, next: null, data: [
    { txnid: "TXN_001", easepayid: "E240510", firstname: "Akriti", email: "m@example.com", phone: "9000000003", amount: "500.0", net_debit_amount: "505.0", status: "success", addedon: "2026-05-10 12:00:00", upi_va: "a@upi", mode: "UPI", udf2: "R-1" },
    { txnid: "TXN_002", easepayid: "E240511", status: "userCancelled", amount: "10" },
  ] });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].amount, 500);
  assert.equal(rows[0].detail.method["UPI id"], "a@upi");
  assert.equal(rows[0].detail.notes.udf2, "R-1");
});

test("CCAvenue orderLookup answer, list or wrapped", () => {
  const order = { reference_no: "204000163469", order_no: "66068092", order_currncy: "INR", order_amt: 1.0, order_date_time: "2015-09-16 15:05:55.573", order_bill_name: "Shashi", order_bill_email: "s@example.com", order_bill_tel: "9000000004", order_status: "Successful", order_option_type: "OPTCRDC", order_fee_perc_value: 0.02, order_fee_flat: 0, order_tax: 0.0028, param_value1: "A-3" };
  const a = parseCcavenue({ order_Status_List: [order, { reference_no: "9", order_status: "Aborted" }], page_count: 2, total_records: 2 });
  assert.equal(a.records.length, 1);
  assert.equal(a.pages, 2);
  assert.equal(a.records[0].method, "CRDC");
  assert.equal(a.records[0].detail.notes.param_value1, "A-3");
  const b = parseCcavenue({ Order_Lookup_Result: { order_Status_List: { order: [order] }, page_count: 1 } });
  assert.equal(b.records.length, 1);
  assert.equal(parseCcavenue({ status: 1, error_code: "51313", error_desc: "Invalid Parameter" }).error, "Invalid Parameter");
});

test("downloaded reports: columns found by their names", () => {
  const r = parseReport([["id", "amount", "currency", "status", "order_id", "method", "email", "contact", "notes", "fee", "tax", "created_at"],
    ["pay_2", "1,500.00", "INR", "captured", "order_2", "upi", "p@example.com", "+919000000005", '{"admission_no":"A-9"}', "35.40", "5.40", "05/12/2026 14:00:00"],
    ["pay_3", "10", "INR", "failed", "", "upi", "", "", "", "", "", "05/12/2026 14:00:00"]]);
  assert.equal(r.error, null);
  assert.equal(r.records.length, 1);
  assert.equal(r.skipped, 1);
  assert.equal(r.records[0].amount, 1500);
  assert.equal(r.records[0].fee, 35.4);
  assert.equal(r.records[0].order_id, "order_2");
  assert.equal(r.records[0].detail.notes.admission_no, "A-9");
  const cf = parseReport([["Order Id", "Reference Id", "Order Amount", "Transaction Status", "Transaction Time", "Payment Mode", "Customer Phone", "Service Charge", "Service Tax"],
    ["o1", "cf1", "200", "SUCCESS", "2026-12-01 09:00:00", "UPI", "9000000006", "4", "0.72"]]);
  assert.equal(cf.records[0].id, "cf1");
  assert.equal(cf.records[0].order_id, "o1");
  assert.equal(cf.records[0].fee, 4.72);
  assert.match(parseReport([["a", "b"], ["1", "2"]]).error, /payment id/);
});

test("test gateway: the same range gives the same payments", () => {
  const a = testPayments("2026-12-01", "2026-12-20", [{ admission_no: "A-1", name: "Asha" }]);
  assert.equal(a.length, 5);
  assert.deepEqual(a.map((x) => x.id), testPayments("2026-12-01", "2026-12-20", []).map((x) => x.id));
  assert.equal(a[0].detail.notes.admission_no, "A-1");
  assert.ok(a.every((x) => x.paid_at && x.amount > 0));
});
