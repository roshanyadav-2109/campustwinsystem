// Node checks for 0344 (run from apps/finance:  set -a; . ../../.env.tokens.local; set +a; node .test-0344.mjs)
//  1. the documented webhook signature (Node HMAC over "timestamp.body") equals what the database signs with; tampering and replay fail
//  2. the cursor the helper computes from a voucher equals the one the server hands out; paging through a mock API reads every voucher once
//  3. Tally XML built from API-shaped data balances, escapes, merges and uses the right sign; a failing Tally stops the run without losing place
//  4. dry run writes XML and remembers nothing
import { createHmac, timingSafeEqual } from "node:crypto";
import { esc, buildVoucherXml, buildMastersXml, cursorOf, readTallyAnswer, run, ledgerOf, groupOf } from "./public/tally-sync/eternity-tally-sync.mjs";

let bad = 0;
const ok = (c, m) => { if (!c) { bad++; console.error("FAIL " + m); } else console.log("ok   " + m); };

// the documented verifier (same as the Developer guide)
function verify(raw, headers, secret, now = Date.now()) {
  const ts = headers["x-eternity-timestamp"];
  if (Math.abs(now / 1000 - Number(ts)) > 300) return false;
  const want = "v1=" + createHmac("sha256", secret).update(ts + "." + raw).digest("hex");
  const got = headers["x-eternity-signature"];
  return got.length === want.length && timingSafeEqual(Buffer.from(got), Buffer.from(want));
}

const ref = process.env.SUPABASE_REF, tok = process.env.SUPABASE_ACCESS_TOKEN;
async function sql(q) {
  const r = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/query`, { method: "POST", headers: { Authorization: `Bearer ${tok}`, "Content-Type": "application/json" }, body: JSON.stringify({ query: q }) });
  const j = await r.json();
  if (!Array.isArray(j)) throw new Error(JSON.stringify(j).slice(0, 600));
  return j;
}

// ---- 1. signature
const secret = "whsec_" + "ab".repeat(32), ts = Math.floor(Date.now() / 1000);
let body = '{"id":"x","type":"voucher.posted","data":{"b":1,"a":[1,2]}}', sig = "v1=" + createHmac("sha256", secret).update(ts + "." + body).digest("hex");
if (ref && tok) {
  const [row] = await sql(`select p::text as body, 'v1=' || encode(extensions.hmac('${ts}.' || p::text, '${secret}', 'sha256'), 'hex') as sig from (select '{"id":"x","type":"voucher.posted","data":{"b":1,"a":[1,2]}}'::jsonb as p) q`);
  body = row.body; sig = row.sig;
  console.log("(using the database's own signature)");
} else console.log("(no database token: signature checked locally only)");
const h = { "x-eternity-timestamp": String(ts), "x-eternity-signature": sig };
ok(verify(body, h, secret), "node verifies the signature");
ok(!verify(body + " ", h, secret), "tampered body fails");
ok(!verify(body, h, "whsec_" + "cd".repeat(32)), "wrong secret fails");
ok(!verify(body, h, secret, Date.now() + 10 * 60 * 1000), "replay after 10 minutes fails");
ok(!verify(body, { ...h, "x-eternity-timestamp": String(ts - 1) }, secret), "changed timestamp fails");

// ---- 2. cursor parity with the server
const stamps = ["2026-12-01T03:21:52.520189+00:00", "2026-12-01T03:21:52+00:00", "2026-04-01T00:00:00.5+05:30", "2026-11-30T23:59:59.999999Z"];
if (ref && tok) {
  for (const t of stamps) {
    const [row] = await sql(`select floor(extract(epoch from '${t}'::timestamptz) * 1000000)::bigint::text as k`);
    ok(cursorOf({ id: 7, posted_at: t }) === `${row.k}_7`, `cursor equals the server's for ${t}`);
  }
} else ok(cursorOf({ id: 7, posted_at: "1970-01-01T00:00:01.000002+00:00" }) === "1000002_7", "cursor microseconds");

// ---- 3. Tally XML from API-shaped data
const line = (o) => ({ account_id: 1, account_code: "1121", account_name: "Bank - HDFC", tally_group: "Bank Accounts", root_type: "asset", party_id: null, party_name: null, debit: 0, credit: 0, narration: null, is_reversal: false, ...o });
const mk = (id, extra = {}) => ({
  id, kind: "sales_invoice", number: `SI-${id}`, date: "2026-12-01", status: "posted", reference: "ERP & Co <1>", narration: 'Term "2" fees', created_at: "2026-12-01T03:00:00+00:00",
  posted_at: `2026-12-01T03:${String(10 + id).padStart(2, "0")}:00.${String(id).padStart(6, "0")}+00:00`,
  lines: [line({ account_code: "1200", account_name: "Student receivable", tally_group: "Sundry Debtors", party_name: "Asha K", debit: 1001 }),
          line({ account_code: "4200", account_name: "Tuition fees", tally_group: "Direct Incomes", root_type: "income", credit: 600.5 }),
          line({ account_code: "4200", account_name: "Tuition fees", tally_group: "Direct Incomes", root_type: "income", credit: 400.5 })], ...extra,
});
const x = buildVoucherXml(mk(1), "Demo School");
const amounts = [...x.matchAll(/<AMOUNT>(-?[0-9.]+)<\/AMOUNT>/g)].map((m) => Number(m[1]));
ok(Math.abs(amounts.reduce((a, b) => a + b, 0)) < 0.005, "voucher XML balances to zero");
ok(amounts.length === 2 && amounts.includes(-1001) && amounts.includes(1001), "same-ledger credits merged, debit is negative: " + amounts.join(","));
ok(x.includes('<LEDGERNAME>Asha K</LEDGERNAME><ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE><AMOUNT>-1001.00</AMOUNT>'), "party ledger carries the debit");
ok(x.includes("<VOUCHERTYPENAME>Sales</VOUCHERTYPENAME>") && x.includes("<VOUCHERNUMBER>SI-1</VOUCHERNUMBER>") && x.includes("<DATE>20261201</DATE>"), "type, number, date");
ok(x.includes("ERP &amp; Co &lt;1&gt; - Term &quot;2&quot; fees"), "narration escaped");
ok(x.includes("<SVCURRENTCOMPANY>Demo School</SVCURRENTCOMPANY>") && x.includes("eternity-finance-1"), "company and guid");
ok(esc("a\u0001b") === "ab", "control characters dropped");
ok(buildVoucherXml(mk(2, { kind: "receipt" })).includes("<VOUCHERTYPENAME>Receipt</VOUCHERTYPENAME>"), "receipt type");
ok(buildVoucherXml(mk(3, { kind: "closing" })).includes("<VOUCHERTYPENAME>Journal</VOUCHERTYPENAME>"), "other types become Journal");
let threw = false; try { buildVoucherXml(mk(4, { lines: [line({ debit: 5 })] })); } catch { threw = true; }
ok(threw, "a voucher with one entry is refused");
const m = buildMastersXml(mk(1));
ok((m.match(/<LEDGER /g) ?? []).length === 2 && m.includes("<PARENT>Sundry Debtors</PARENT>") && m.includes("<PARENT>Direct Incomes</PARENT>"), "masters: one ledger per name, with groups");
ok(groupOf(line({ party_name: "V", root_type: "liability", tally_group: null })) === "Sundry Creditors" && ledgerOf(line({ party_name: null })) === "Bank - HDFC", "ledger and group fallbacks");
ok(readTallyAnswer("<RESPONSE><CREATED>1</CREATED><ALTERED>0</ALTERED><ERRORS>0</ERRORS></RESPONSE>").ok, "tally answer: created");
const bad1 = readTallyAnswer("<RESPONSE><CREATED>0</CREATED><ERRORS>1</ERRORS><LINEERROR>Ledger 'X' does not exist</LINEERROR></RESPONSE>");
ok(!bad1.ok && bad1.message.includes("does not exist"), "tally answer: error with its message");
ok(!readTallyAnswer("<RESPONSE></RESPONSE>").ok, "tally answer: nothing created is not ok");

// ---- 2b/3b/4. paging and failure handling through a mock Eternity and a mock Tally
const all = Array.from({ length: 7 }, (_, i) => mk(i + 1));
function eternity(urlStr, init) {
  const u = new URL(urlStr);
  if (init?.headers?.Authorization !== "Bearer efn_" + "a".repeat(48)) return Promise.resolve(new Response(JSON.stringify({ error: { message: "bad key" } }), { status: 401 }));
  const lim = Number(u.searchParams.get("limit"));
  const cur = u.searchParams.get("cursor");
  const start = cur ? all.findIndex((v) => cursorOf(v) === cur) + 1 : 0;
  // the mock hands out pages of 3 whatever the caller asks, as a busy server may
  const rows = all.slice(start, start + Math.min(lim, 3));
  const next = start + rows.length < all.length ? cursorOf(rows[rows.length - 1]) : null;
  return Promise.resolve(new Response(JSON.stringify({ data: rows, next_cursor: next }), { status: 200, headers: { "content-type": "application/json" } }));
}
function world(failOn = null) {
  const sentIds = [], files = {}; let state = null; const logs = [];
  const fetch = (u, init) => {
    if (String(u).startsWith("http://tally")) {
      const id = Number(/eternity-finance-(\d+)/.exec(init.body)?.[1] ?? 0);
      if (id && id === failOn) return Promise.resolve(new Response("<RESPONSE><CREATED>0</CREATED><ERRORS>1</ERRORS><LINEERROR>Ledger missing</LINEERROR></RESPONSE>"));
      if (id) sentIds.push(id);
      return Promise.resolve(new Response("<RESPONSE><CREATED>1</CREATED><ERRORS>0</ERRORS></RESPONSE>"));
    }
    return eternity(u, init);
  };
  return { sentIds, files, logs, get state() { return state; }, deps: { fetch, now: () => "t", sleep: async () => {}, log: (s) => logs.push(s), readState: () => state, writeState: (s) => { state = s; }, writeDry: (n, xml) => { files[n] = xml; } } };
}
const cfg = { url: "https://eternity.test", key: "efn_" + "a".repeat(48), tally: "http://tally", max: Infinity, dryRun: false, createLedgers: false };

let w = world();
let s = await run(cfg, w.deps);
ok(s.sent === 7 && w.sentIds.join() === "1,2,3,4,5,6,7", "all 7 vouchers read once and sent in order across 3 pages: " + w.sentIds.join());
ok(w.state?.cursor === cursorOf(all[6]), "position remembered after the last voucher");
s = await run(cfg, w.deps);
ok(s.seen === 0 && w.sentIds.length === 7, "a second run finds nothing new");

w = world(4);
s = await run(cfg, w.deps);
ok(s.failed === 1 && w.sentIds.join() === "1,2,3" && w.state.cursor === cursorOf(all[2]), "a Tally failure stops at voucher 4 and keeps the place after 3");
w.sentIds.length = 0;
const w2 = { ...w, deps: { ...w.deps, fetch: (u, i) => w.deps.fetch(u, i) } };
// Tally fixed: next run continues at 4 with no repeats
const fixed = world(); fixed.deps.readState = () => w.state;
s = await run(cfg, fixed.deps);
ok(fixed.sentIds.join() === "4,5,6,7", "after the fix the run continues at voucher 4: " + fixed.sentIds.join());
void w2;

w = world();
s = await run({ ...cfg, createLedgers: true, max: 2 }, w.deps);
ok(s.sent === 2 && w.sentIds.join() === "1,2", "--max stops after 2");

w = world();
s = await run({ ...cfg, dryRun: true }, w.deps);
ok(Object.keys(w.files).length === 7 && w.sentIds.length === 0 && w.state === null, "dry run writes 7 XML files, sends nothing, remembers nothing");

w = world();
let refused = false; try { await run({ ...cfg, key: "efn_" + "b".repeat(48) }, w.deps); } catch (e) { refused = /401|refused/.test(e.message); }
ok(refused, "a wrong key stops the run with a clear message");

console.log(bad ? `\n${bad} FAILED` : "\nall ok");
process.exit(bad ? 1 : 0);
