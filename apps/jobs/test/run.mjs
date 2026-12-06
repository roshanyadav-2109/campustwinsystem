// node --experimental-strip-types test/run.mjs
import assert from "node:assert/strict";
import { alertLine, chunk, deliverWebhook, esc, originOk, parseClaim, shardCount, shardOf, splitForShards, tokenClaims, tokenFromProtocols, topicOk, webhookTarget } from "../src/logic.ts";
import { Batcher, Gate, parseCall, settleOne, slotCount } from "../src/exam-logic.ts";
import { BEAT_KEY, beatBody, blockKey, blockMessages, blockOf, parseBlocks, parseClaimed, parseJobs, writeBlocks } from "../src/files.ts";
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
const A = "0b9d6a3e-4c1f-4a57-9b2e-6f1d2c3b4a59", B = "7e3f1c2d-5a6b-4c7d-8e9f-0a1b2c3d4e5f";
await ok("shards: stable, in range, spread", () => {
  assert.equal(shardOf(A, 8), shardOf(A, 8));
  const seen = new Set();
  for (let i = 0; i < 400; i++) { const s = shardOf(`00000000-0000-4000-8000-${String(i).padStart(12, "0")}`, 8); assert.ok(s >= 0 && s < 8); seen.add(s); }
  assert.equal(seen.size, 8);
  assert.equal(shardCount("8"), 8); assert.equal(shardCount("0"), 8); assert.equal(shardCount("x"), 8); assert.equal(shardCount("16"), 16);
});
await ok("signals split per shard: people to theirs, open topics to all", () => {
  const m = splitForShards([{ t: "chat:5", u: [A, B] }, { t: "talk:9", u: null }], 4);
  const sa = shardOf(A, 4), sb = shardOf(B, 4);
  for (let s = 0; s < 4; s++) {
    const evs = m.get(s);
    assert.ok(evs.some((e) => e.t === "talk:9" && e.u === null), "open topic everywhere");
    const chat = evs.find((e) => e.t === "chat:5");
    const want = [A, B].filter((u) => shardOf(u, 4) === s);
    if (want.length) assert.deepEqual(chat.u, want); else assert.equal(chat, undefined);
  }
  assert.ok(sa >= 0 && sb >= 0);
  assert.equal(splitForShards([], 4).size, 0);
});
await ok("topics a browser may open", () => {
  for (const t of ["notif", "talk", "chat:12", "talk:99", "talk:space:3", "bus:7", "exam:abc-1", "desk:t_9"]) assert.ok(topicOk(t), t);
  for (const t of ["", "chat:", "chat:x", "talk:space:", "admin", "notif ", "bus:1;drop", 5, null, "chat:1234567890123456789"]) assert.equal(topicOk(t), false, String(t));
});
await ok("pages allowed to connect", () => {
  for (const o of ["https://hrms.campustwin.org", "https://campustwin.org", "https://a.b.campustwin.org"]) assert.ok(originOk(o, "campustwin.org"), o);
  for (const o of [null, "http://hrms.campustwin.org", "https://campustwin.org.evil.com", "https://evilcampustwin.org", "null", "https://x.com"]) assert.equal(originOk(o, "campustwin.org"), false, String(o));
});
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const tok = (claims, header = { alg: "ES256", kid: "k1" }) => `${b64(header)}.${b64(claims)}.c2ln`;
await ok("the token travels as the second subprotocol", () => {
  const t = tok({ sub: A });
  assert.equal(tokenFromProtocols(`eternity-live, ${t}`), t);
  assert.equal(tokenFromProtocols(`${t}, eternity-live`), t);
  assert.equal(tokenFromProtocols(t), null, "without the protocol name");
  assert.equal(tokenFromProtocols("eternity-live, not-a-token"), null);
  assert.equal(tokenFromProtocols(null), null);
});
await ok("token claims: signed-in person, not expired", () => {
  const now = Date.UTC(2026, 11, 6, 12);
  const exp = now / 1000 + 600;
  assert.deepEqual(tokenClaims(tok({ sub: A, role: "authenticated", exp }), now), { header: { alg: "ES256", kid: "k1" }, sub: A });
  assert.equal(tokenClaims(tok({ sub: A, role: "authenticated", exp: now / 1000 - 1 }), now), null, "expired");
  assert.equal(tokenClaims(tok({ sub: A, role: "anon", exp }), now), null, "not signed in");
  assert.equal(tokenClaims(tok({ sub: "x", role: "authenticated", exp }), now), null, "bad id");
  assert.equal(tokenClaims("a.b.c", now), null);
});
await ok("marks files claimed: ids and since only", () => {
  assert.deepEqual(parseClaimed([{ s: 1, since: "t", body: { x: 1 } }, { s: "2", since: "t" }, { s: 3 }, null, { s: -4, since: "u" }, { s: 4, since: "u" }]), [{ s: 1, since: "t" }, { s: 4, since: "u" }]);
  assert.deepEqual(parseClaimed({}), []);
});
await ok("marks blocks: 16 students to a block, 20 blocks to a message", () => {
  assert.equal(blockOf(0), 0); assert.equal(blockOf(15), 0); assert.equal(blockOf(16), 1); assert.equal(blockOf(3833), 239);
  assert.equal(blockKey(239), "marks/v2/239.txt");
  const m = blockMessages([{ s: 17, since: "a" }, { s: 3, since: "b" }, { s: 20, since: "c" }]);
  assert.deepEqual(m, [[{ b: 0, d: [{ s: 3, since: "b" }] }, { b: 1, d: [{ s: 17, since: "a" }, { s: 20, since: "c" }] }]]);
  const many = blockMessages(Array.from({ length: 45 }, (_, i) => ({ s: i * 16, since: "x" })));
  assert.deepEqual(many.map((x) => x.length), [20, 20, 5]);
  // a student filed under the wrong block is dropped from that block
  assert.deepEqual(parseJobs([{ b: 1, d: [{ s: 17, since: "a" }, { s: 3, since: "b" }] }, { b: "2", d: [] }, null]), [{ b: 1, d: [{ s: 17, since: "a" }] }]);
});
await ok("marks blocks: written with their build time, deleted when empty, left when unchanged; a failed write is not done", async () => {
  const puts = [], dels = [];
  const bucket = {
    put: async (k, v, o) => { if (k === blockKey(3)) throw new Error("r2 down"); puts.push([k, v, o.customMetadata.built]); },
    delete: async (k) => { dels.push(k); },
  };
  const items = parseBlocks([
    { b: 1, sum: "s1", built: "T", text: "16\t{}\n17\t{}" }, { b: 2, sum: "s2", built: "T", text: null },
    { b: 3, sum: "s3", built: "T", text: "48\t{}" }, { b: 4, sum: "s4", built: "T", text: "" }, { b: 5, sum: 1, built: "T", text: "x" },
  ]);
  assert.equal(items.length, 4);
  const r = await writeBlocks(items, [{ b: 1, d: [{ s: 17, since: "a" }] }, { b: 4, d: [{ s: 64, since: "c" }] }], bucket, 2);
  assert.deepEqual(puts, [["marks/v2/1.txt", "16\t{}\n17\t{}", "T"]]);
  assert.deepEqual(dels, ["marks/v2/4.txt"]);
  assert.deepEqual(r.done.sort((x, y) => x.b - y.b), [{ b: 1, sum: "s1", d: [{ s: 17, since: "a" }] }, { b: 2, sum: "s2", d: [] }, { b: 4, sum: "s4", d: [{ s: 64, since: "c" }] }]);
  assert.equal(r.written, 1); assert.equal(r.deleted, 1); assert.equal(r.unchanged, 1); assert.equal(r.failed, 1);
});
await ok("marks beat", () => {
  assert.equal(BEAT_KEY, "marks/v2/_beat.json");
  assert.deepEqual(JSON.parse(beatBody(new Date("2026-12-06T10:00:00Z"), { "11": "2026-12-06T09:59:00Z" })), { at: "2026-12-06T10:00:00.000Z", oldest: { "11": "2026-12-06T09:59:00Z" } });
});
await ok("punches: only ok is final; unknown, bad, rate and errors are retried; a failed call retries all", async () => {
  const { punches } = await import("../src/consumers.ts");
  const msgs = ["ok", "unknown", "bad", "rate", "error", undefined].map((st, i) => ({ body: { sn: "SN" + i, tok: null, rows: [], ip: "1.2.3.4" }, st, acked: false, retried: null,
    ack() { this.acked = true; }, retry(o) { this.retried = o.delaySeconds; } }));
  const env = { REST_URL: "https://db.example/rest/v1", SERVICE_KEY: "k" };
  const real = globalThis.fetch;
  let sent;
  globalThis.fetch = async (url, init) => { sent = { url, body: JSON.parse(init.body) }; return Response.json(msgs.slice(0, 5).map((m) => ({ status: m.st }))); };
  try {
    await punches({ messages: msgs, retryAll() { throw new Error("not expected"); } }, env);
  } finally { globalThis.fetch = real; }
  assert.equal(sent.url, "https://db.example/rest/v1/rpc/punch_ingest_many");
  assert.equal(sent.body.p_items.length, 6);
  assert.deepEqual(msgs.map((m) => [m.acked, m.retried]), [[true, null], [false, 30], [false, 30], [false, 60], [false, 30], [false, 30]]);
  let all = null;
  globalThis.fetch = async () => new Response("down", { status: 503 });
  try { await punches({ messages: msgs, retryAll(o) { all = o.delaySeconds; } }, env); } finally { globalThis.fetch = real; }
  assert.equal(all, 60);
});

// ---------------------------------------------------------------- the exam room (0845)
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const it = (a, q, v) => ({ op: "save", a, q, v, c: { sub: "x", role: "authenticated" }, h: {} });
await ok("exam room: only well-formed calls, only their own fields", () => {
  assert.deepEqual(parseCall({ op: "save", a: 5, q: 9, v: [1, 2], c: { sub: "forged" }, h: { x: 1 } }), { op: "save", a: 5, q: 9, v: [1, 2] });
  assert.deepEqual(parseCall({ op: "save", a: 5, q: 9 }), { op: "save", a: 5, q: 9, v: null });
  assert.deepEqual(parseCall({ op: "ping", a: 5, pos: 2, vis: true }), { op: "ping", a: 5, pos: 2, vis: true, lat: null, lng: null, acc: null });
  assert.deepEqual(parseCall({ op: "ping", a: 5, pos: null, vis: false, lat: 28.6, lng: 77.2, acc: 9 }), { op: "ping", a: 5, pos: null, vis: false, lat: 28.6, lng: 77.2, acc: 9 });
  for (const bad of [null, 5, {}, { op: "save", a: "5", q: 1 }, { op: "save", a: 0, q: 1 }, { op: "save", a: 5 }, { op: "save", a: 1.5, q: 1 },
    { op: "ping", a: 5, vis: "yes" }, { op: "ping", a: 5, vis: true, lat: "x" }, { op: "ping", a: 5, vis: true, pos: 1.5 }, { op: "drop", a: 5 }]) assert.equal(parseCall(bad), null, JSON.stringify(bad));
});
await ok("exam room: the database's answers; lock waits and cancels go back to the direct way", () => {
  assert.deepEqual(settleOne({ ok: true }), { ok: true });
  assert.deepEqual(settleOne({ ok: true, data: { submitted: false } }), { ok: true, data: { submitted: false } });
  assert.deepEqual(settleOne({ ok: false, code: "P0001", error: "Time is up" }), { ok: false, code: "P0001", error: "Time is up" });
  for (const code of ["55P03", "57014", "40001", "40P01"]) assert.deepEqual(settleOne({ ok: false, code, error: "x" }), { fallback: true });
  for (const junk of [null, "x", {}, { ok: "yes" }, { ok: false }]) assert.deepEqual(settleOne(junk), { fallback: true });
});
await ok("exam room: calls arriving together go as one batch, each gets its own answer", async () => {
  const sent = [];
  const b = new Batcher(async (items) => { sent.push(items.map((x) => x.v)); return items.map((x) => (x.v === "bad" ? { ok: false, code: "P0001", error: "That answer does not fit the question" } : { ok: true })); }, 50, 10);
  const r = await Promise.all([b.add(it(1, 1, "a")), b.add(it(2, 1, "bad")), b.add(it(3, 1, "c"))]);
  assert.deepEqual(sent, [["a", "bad", "c"]]);
  assert.deepEqual(r, [{ ok: true }, { ok: false, code: "P0001", error: "That answer does not fit the question" }, { ok: true }]);
});
await ok("exam room: one batch at a time, in arrival order; those that wait go right after; at most 50 a batch", async () => {
  const sent = []; let inFlight = 0, most = 0;
  const b = new Batcher(async (items) => { inFlight++; most = Math.max(most, inFlight); sent.push(items.map((x) => x.v)); await wait(20); inFlight--; return items.map(() => ({ ok: true })); }, 50, 5);
  const all = [];
  for (let i = 0; i < 120; i++) all.push(b.add(it(1, 1, i)));
  await Promise.all(all);
  assert.equal(most, 1);
  assert.deepEqual(sent.map((x) => x.length), [50, 50, 20]);
  assert.deepEqual(sent.flat(), [...Array(120).keys()]);
  const late = [b.add(it(1, 1, "x"))]; await wait(1); late.push(b.add(it(1, 1, "y")));
  await Promise.all(late);
  assert.deepEqual(sent.slice(3), [["x", "y"]]);
});
await ok("exam room: the database not reached, a wrong-sized answer or a thrown error: every call goes the direct way", async () => {
  for (const send of [async () => { throw new Error("HTTP 503"); }, async () => [{ ok: true }], async () => null]) {
    const b = new Batcher(send, 50, 1);
    assert.deepEqual(await Promise.all([b.add(it(1, 1, 1)), b.add(it(2, 1, 1))]), [{ fallback: true }, { fallback: true }]);
  }
  let calls = 0;
  const b = new Batcher(async (items) => { if (++calls === 1) throw new Error("down"); return items.map(() => ({ ok: true })); }, 50, 1);
  assert.deepEqual(await b.add(it(1, 1, 1)), { fallback: true });
  assert.deepEqual(await b.add(it(1, 1, 2)), { ok: true });
});
await ok("exam start places: up to the slots at once, the rest in arrival order; given back, or by themselves after the lease", async () => {
  const g = new Gate(2, 60);
  const t1 = await g.acquire(1000), t2 = await g.acquire(1000);
  assert.ok(t1 && t2 && t1 !== t2);
  const order = [];
  const w3 = g.acquire(1000).then((t) => { order.push(3); return t; }), w4 = g.acquire(1000).then((t) => { order.push(4); return t; });
  assert.deepEqual(g.stats, { held: 2, waiting: 2, slots: 2 });
  assert.equal(g.release(t1), true); assert.equal(g.release(t1), false);
  const t3 = await w3; assert.ok(t3); assert.deepEqual(order, [3]);
  const t4 = await w4; assert.ok(t4); assert.deepEqual(order, [3, 4]);   // t2's lease ran out: its place went to 4
  assert.equal(await new Gate(1, 1000).acquire(0).then(() => "ok"), "ok");
  const full = new Gate(1, 1000); await full.acquire(10);
  assert.equal(await full.acquire(20), null);                             // waited its time: the page asks again
  assert.deepEqual(full.stats, { held: 1, waiting: 0, slots: 1 });
  assert.equal(slotCount("10"), 10); assert.equal(slotCount("0"), 10); assert.equal(slotCount("x"), 10); assert.equal(slotCount("4"), 4);
});
console.log(`${n} passed`);
