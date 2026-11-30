// Tests for src/lib/accounting.ts (Tally XML, CSV layouts, Zoho Books with a mocked HTTP). Run: node .test-accounting.mjs   (no network, no keys)
import ts from "typescript";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "acct-"));
for (const f of ["csv", "accounting"]) {
  const src = fs.readFileSync(new URL(`./src/lib/${f}.ts`, import.meta.url), "utf8");
  fs.writeFileSync(path.join(dir, f + ".mjs"), ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText.replace('"./csv"', '"./csv.mjs"'));
}
const A = await import(path.join(dir, "accounting.mjs").replaceAll("\\", "/").replace(/^([A-Za-z]):/, "file:///$1:"));

const L = (side, ledger, amount, cc = null, keys = []) => ({ side, ledger, amount, cc, keys, mapped: true });
const J = {
  run_id: 12, month: "2026-10-01", kind: "salary", date: "2026-10-31", reference: "ETH-RUN-12", narration: "Salary for Oct 2026 (payroll run 12)",
  lines: [L("Dr", "Sales Salaries", 40000.5, "Sales", ["expense:comp:BASIC"]), L("Dr", "Salaries & Others <Ops>", 20000, "Ops", ["expense:default"]), L("Dr", "PF Employer Cost", 1800, "Sales", ["employer_expense:PF_ER"]),
    L("Cr", "PF Payable", 3600, null, ["payable:PF_EE"]), L("Cr", "Employee Loans and Advances", 1000, null, ["payable:LOAN_EMI"]), L("Cr", "Salary Payable", 57200.5, null, ["net_payable"])],
  keys: [], debit: 61800.5, credit: 61800.5, balanced: true, run_net: 57200.5, reconciles: true, target: "tally", voucher_type: "Journal", company: "Sample Co", create_masters: true, cost_centre_by: "department",
};

// balanced
const sum = (j, s) => j.lines.filter((l) => l.side === s).reduce((a, l) => a + Math.round(l.amount * 100), 0);
assert.equal(sum(J, "Dr"), sum(J, "Cr"));
assert.throws(() => A.tallyXml({ ...J, lines: J.lines.slice(1) }), /does not balance/);
assert.throws(() => A.journalCsv({ ...J, lines: [] }), /nothing to post/);

// Tally XML: structure, escaping, signs
const x = A.tallyXml(J, { company: "Sample & Co", masters: true });
assert.match(x, /<TALLYREQUEST>Import Data<\/TALLYREQUEST>/);
assert.match(x, /<SVCURRENTCOMPANY>Sample &amp; Co<\/SVCURRENTCOMPANY>/);
assert.match(x, /<VOUCHER VCHTYPE="Journal" ACTION="Create"/);
assert.match(x, /<DATE>20261031<\/DATE>/);
assert.match(x, /Salaries &amp; Others &lt;Ops&gt;/);
assert.ok(!/<Ops>/.test(x));
let dr = 0, cr = 0;
for (const m of x.matchAll(/<ALLLEDGERENTRIES\.LIST><LEDGERNAME>[^<]*<\/LEDGERNAME><ISDEEMEDPOSITIVE>(Yes|No)<\/ISDEEMEDPOSITIVE><AMOUNT>(-?[0-9.]+)<\/AMOUNT>/g)) {
  const c = Math.round(Number(m[2]) * 100);
  if (m[1] === "Yes") { assert.ok(c < 0); dr += -c; } else { assert.ok(c > 0); cr += c; }
}
assert.equal(dr, cr);
assert.equal(dr, 6180050);
assert.match(x, /<LEDGER NAME="PF Payable" ACTION="Create"><NAME>PF Payable<\/NAME><PARENT>Current Liabilities<\/PARENT>/);
assert.match(x, /<LEDGER NAME="Sales Salaries"[^>]*><NAME>Sales Salaries<\/NAME><PARENT>Indirect Expenses<\/PARENT><ISCOSTCENTRESON>Yes/);
assert.match(x, /<COSTCENTRE NAME="Sales"/);
assert.match(x, /<PARENT>Loans &amp; Advances \(Asset\)<\/PARENT>/);
const noMasters = A.tallyXml(J, { masters: false });
assert.ok(!/<LEDGER /.test(noMasters) && !/SVCURRENTCOMPANY/.test(noMasters));
const mastersOnly = A.tallyXml(J, { part: "masters" });
assert.ok(!/<VOUCHER /.test(mastersOnly) && /<REPORTNAME>All Masters/.test(mastersOnly));
// well formed: every opened tag closes (cheap check with a stack)
const stack = [];
for (const t of x.replace(/<\?xml[^>]*\?>/, "").matchAll(/<(\/?)([A-Za-z.]+)([^>]*?)(\/?)>/g)) {
  if (t[4]) continue;
  if (t[1]) assert.equal(stack.pop(), t[2]); else stack.push(t[2]);
}
assert.equal(stack.length, 0);

// CSV layouts
const g = A.journalCsv(J, "generic", { "PF Payable": "2100" }).trim().split("\r\n");
assert.equal(g.length, 7);
assert.match(g[0], /"Voucher No","Date","Voucher Type","Ledger","Account Code","Debit","Credit"/);
assert.match(g.find((r) => r.includes("PF Payable")), /"2100","",3600/);
assert.match(A.journalCsv(J, "busy"), /"31-10-2026"/);
assert.match(A.journalCsv(J, "marg"), /"31\/10\/2026"/);
// a ledger that looks like a formula is neutralised
assert.match(A.journalCsv({ ...J, lines: [L("Dr", "=cmd()", 5), L("Cr", "X", 5)] }), /"'=cmd\(\)"/);

// Zoho Books with a mocked server
const calls = [];
let posted = 0;
const accounts = [["Sales Salaries", "1"], ["Salaries & Others <Ops>", "2"], ["PF Employer Cost", "3"], ["PF Payable", "4"], ["Employee Loans and Advances", "5"], ["Salary Payable", "6"]];
function mock({ existing = false, missing = null } = {}) {
  return async (url, init = {}) => {
    calls.push({ url, method: init.method ?? "GET", auth: init.headers?.Authorization });
    const ok = (o) => new Response(JSON.stringify(o), { status: 200 });
    if (url.includes("/oauth/v2/token")) return ok({ access_token: "NEWTOKEN", expires_in: 3600 });
    if (url.includes("/chartofaccounts")) return ok({ code: 0, chartofaccounts: accounts.filter((a) => a[0] !== missing).map(([n, id]) => ({ account_name: n, account_id: id })), page_context: { has_more_page: false } });
    if (url.includes("/journals?") && (init.method ?? "GET") === "GET") return ok({ code: 0, journals: existing ? [{ journal_id: "999", reference_number: "ETH-RUN-12" }] : [{ journal_id: "1", reference_number: "OTHER" }] });
    if (url.includes("/journals?") && init.method === "POST") { posted++; const b = JSON.parse(init.body); assert.equal(b.journal_date, "2026-10-31"); assert.equal(b.reference_number, "ETH-RUN-12");
      const d = b.line_items.filter((l) => l.debit_or_credit === "debit").reduce((a, l) => a + Math.round(l.amount * 100), 0);
      const c = b.line_items.filter((l) => l.debit_or_credit === "credit").reduce((a, l) => a + Math.round(l.amount * 100), 0);
      assert.equal(d, c); return ok({ code: 0, journal: { journal_id: "460000000038001" } }); }
    throw new Error("unexpected " + url);
  };
}
const app = { id: "cid", secret: "csecret" };
const creds = { dc: "in", zoho_org_id: "60000001", secrets: { refresh: "R", access: "OLD", expires: new Date(Date.now() - 1000).toISOString() } };
let kept = null;
const id = await A.zohoPostJournal(creds, J, app, mock(), async (t) => { kept = t; });
assert.equal(id, "460000000038001"); assert.equal(posted, 1); assert.equal(kept, "NEWTOKEN");
assert.ok(calls[0].url.startsWith("https://accounts.zoho.in/oauth/v2/token"));
assert.ok(calls.some((c) => c.url.startsWith("https://www.zohoapis.in/books/v3/journals") && c.method === "POST" && c.auth === "Zoho-oauthtoken NEWTOKEN"));
// a good stored token is reused (no refresh call)
calls.length = 0;
await A.zohoPostJournal({ ...creds, secrets: { ...creds.secrets, access: "GOOD", expires: new Date(Date.now() + 3600e3).toISOString() } }, J, app, mock());
assert.ok(!calls.some((c) => c.url.includes("/oauth/v2/token")));
// already in Zoho (an earlier send that timed out): no second journal
posted = 0;
assert.equal(await A.zohoPostJournal(creds, J, app, mock({ existing: true })), "999"); assert.equal(posted, 0);
// an account missing in Zoho: a plain message, nothing posted
await assert.rejects(() => A.zohoPostJournal(creds, J, app, mock({ missing: "PF Payable" })), /PF Payable/); assert.equal(posted, 0);
// the data centre decides the domain
assert.equal(A.zohoApi("com"), "https://www.zohoapis.com/books/v3");
console.log("accounting tests passed");
