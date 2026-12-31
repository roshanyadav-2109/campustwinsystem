// Which answers from Zoho are accepted. Run: node --experimental-strip-types --test scripts/test-zoho-sign-in.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { zohoEmail, zohoServer } from "../src/app/auth/zoho/zoho.ts";
const now = Date.parse("2026-12-31T12:00:00Z"), good = { iss: "accounts.zoho.in", aud: "me", exp: now / 1000 + 600, email: " Asha@Uni.ac.in ", email_verified: true, first_name: "Asha", last_name: "Rao" };
const ask = (over) => zohoEmail({ ...good, ...over }, "me", "n1", now);
test("a proven email is used", () => { assert.deepEqual(ask({}), { email: "asha@uni.ac.in", name: "Asha Rao" }); assert.ok("email" in ask({ iss: "https://accounts.zoho.com", nonce: "n1", email_verified: "true" })); });
test("anything else is refused", () => {
  for (const [over, why] of [[{ email_verified: false }, "unverified"], [{ email_verified: undefined }, "unverified"], [{ email: "" }, "unverified"], [{ aud: "other" }, "failed"], [{ aud: ["me", "other"] }, "failed"],
    [{ iss: "accounts.zoho.in.evil.com" }, "failed"], [{ iss: undefined }, "failed"], [{ exp: now / 1000 - 3600 }, "failed"], [{ exp: undefined }, "failed"], [{ nonce: "n2" }, "failed"]]) assert.equal(ask(over).why, why, JSON.stringify(over));
  assert.equal(zohoEmail(null, "me", "n1").why, "failed"); assert.equal(zohoEmail({ ...good, aud: "" }, "", "n1", now).why, "failed");
});
test("only Zoho's own servers are contacted", () => { assert.equal(zohoServer(null), "https://accounts.zoho.in"); assert.equal(zohoServer("https://accounts.zoho.com/"), "https://accounts.zoho.com"); for (const x of ["https://evil.com", "https://accounts.zoho.in.evil.com", "http://accounts.zoho.in", "https://accounts.zoho.in@evil.com"]) assert.equal(zohoServer(x), null); });
