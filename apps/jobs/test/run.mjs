// node --experimental-strip-types test/run.mjs
import assert from "node:assert/strict";
import { alertLine, chunk, deliverWebhook, esc, parseClaim, webhookTarget } from "../src/logic.ts";
let n = 0; const ok = async (name, fn) => { await fn(); n++; console.log("ok", name); };

await ok("chunk", () => {
  assert.deepEqual(chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  assert.deepEqual(chunk([], 100), []);
});
await ok("claim parsing keeps only well-formed items", () => {
  const c = parseClaim({ webhooks: [["hr", 5, 1], ["hr", "x", 1], ["fin", 7], null], notify: [[9, 2], [1.5, 1]], alerts: 3, errors: ["fin: x"] });
  assert.deepEqual(c, { webhooks: [["hr", 5, 1]], notify: [[9, 2]], alerts: 3, errors: ["fin: x"] });
  assert.deepEqual(parseClaim(null), { webhooks: [], notify: [], alerts: 0, errors: [] });
});
await ok("webhook addresses", () => {
  for (const good of ["https://hooks.example.com/x", "http://erp.school.in:8080/hook?a=1", "https://a.b.co/"]) assert.ok(webhookTarget(good), good);
  for (const bad of ["ftp://a.example.com/", "https://user:pw@a.example.com/", "https://127.0.0.1/", "http://10.0.0.5/x",
    "https://localhost/", "https://db.internal/", "https://printer.local/", "https://[::1]/", "https://intranet/", "not a url",
    "https://1.1.1.1.in-addr.arpa/"]) assert.equal(webhookTarget(bad), null, bad);
});
const job = { s: "hr", id: 11, attempt: 2, url: "https://hooks.example.com/x", body: '{"a": 1}', headers: { "X-Eternity-Signature": "v1=abc" } };
await ok("a webhook is sent exactly as signed and its status reported", async () => {
  let seen;
  const r = await deliverWebhook(job, async (url, init) => { seen = { url, init }; return new Response("thanks", { status: 202 }); });
  assert.deepEqual(r, { s: "hr", id: 11, attempt: 2, status: 202 });
  assert.equal(seen.url, "https://hooks.example.com/x");
  assert.equal(seen.init.method, "POST"); assert.equal(seen.init.body, '{"a": 1}'); assert.equal(seen.init.redirect, "manual");
  assert.equal(seen.init.headers["X-Eternity-Signature"], "v1=abc");
});
await ok("a redirect or an error page is reported as it is (the database retries)", async () => {
  assert.equal((await deliverWebhook(job, async () => new Response(null, { status: 302, headers: { location: "https://x.example.com" } }))).status, 302);
  assert.equal((await deliverWebhook(job, async () => new Response("no", { status: 500 }))).status, 500);
});
await ok("no answer, timeout, refused address", async () => {
  assert.deepEqual(await deliverWebhook(job, async () => { throw new TypeError("fetch failed"); }), { s: "hr", id: 11, attempt: 2, status: null, error: "No answer" });
  const t = new Error("t"); t.name = "TimeoutError";
  assert.equal((await deliverWebhook(job, async () => { throw t; })).error, "Timed out");
  let called = false;
  const r = await deliverWebhook({ ...job, url: "https://127.0.0.1/x" }, async () => { called = true; return new Response(); });
  assert.deepEqual(r, { s: "hr", id: 11, attempt: 2, status: null, error: "Address not allowed", final: true });
  assert.equal(called, false);
});
await ok("transport alert lines and escaping", () => {
  const v = { child: "Asha", stop: "Gate 2", bus: "Bus 7", minutes: 12, eta: 0, shift: "afternoon" };
  assert.equal(alertLine("approaching", v), "Bus 7 is about 1 minute(s) from Gate 2. Please have Asha ready.");
  assert.equal(alertLine("arrived", v), "Bus 7 has reached Gate 2 for the afternoon drop.");
  assert.equal(alertLine("delayed", v), "Bus 7 is running about 12 minute(s) behind schedule for Gate 2.");
  assert.equal(esc(`<b>"Tom" & 'Jo'</b>`), "&lt;b&gt;&quot;Tom&quot; &amp; &#39;Jo&#39;&lt;/b&gt;");
});
console.log(`${n} passed`);
