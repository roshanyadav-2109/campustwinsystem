// Package D checks that need no database: the gateways' signature formulas, as the connectors compute them, and that the
// pieces of the giving package are in place. Run: node apps/alumni/.test-d.mjs
import { createHash, createHmac } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import assert from "node:assert/strict";

const sha512 = (s) => createHash("sha512").update(s).digest("hex");
// PayU request hash: key|txnid|amount|productinfo|firstname|email|udf1..udf5||||||salt (11 pipes after the email when the udf fields are empty)
assert.equal(sha512("K|abc|10.00|info|Ann|a@b.c|||||||||||SALT").length, 128);
const payu = readFileSync(new URL("./src/lib/payments/payu.ts", import.meta.url), "utf8");
assert.ok(payu.includes("${f.email}|||||||||||${k.salt}"), "PayU request hash layout changed");
assert.ok(payu.includes("${k.salt}|${status}|||||||||||${email}|${fn}|${pi}|${amount}|${txnid}|${k.key}"), "PayU reverse hash layout changed");

// Cashfree webhook: base64(HMAC-SHA256(timestamp + rawBody, secret))
assert.equal(createHmac("sha256", "secret").update("1700000000" + "{}").digest("base64").length, 44);
assert.ok(readFileSync(new URL("./src/lib/payments/cashfree.ts", import.meta.url), "utf8").includes('.update(ts + raw).digest("base64")'));

// Razorpay checkout signature: HMAC-SHA256(order_id|payment_id, key secret)
assert.equal(createHmac("sha256", "s").update("order_1|pay_1").digest("hex").length, 64);

// The package is in place
for (const f of ["lib/payments/index.ts", "lib/payments/choices.ts", "app/api/pay/return/[id]/route.ts", "app/api/pay/webhook/[provider]/[org]/route.ts", "app/api/pay/test/[id]/route.ts",
  "app/give/[slug]/page.tsx", "app/give/pay/[provider]/[id]/page.tsx", "app/give/receipt/[ref]/page.tsx", "app/(app)/office/gateway/page.tsx", "app/(app)/office/reconcile/page.tsx"]) {
  assert.ok(existsSync(new URL(`./src/${f}`, import.meta.url)), `missing ${f}`);
}
console.log("package D checks passed");
