#!/usr/bin/env node
// Eternity Finance -> TallyPrime live sync (Node.js 18 or newer, no packages to install).
//
// Run it on a computer in your office that can reach TallyPrime. It asks Eternity Finance (over the internet, with your API key)
// for vouchers posted since the last run and hands each one to TallyPrime's own local HTTP server (default http://localhost:9000).
// Eternity never connects into your network. Nothing is changed in Eternity.
//
// Setup (once):
//   1. In TallyPrime press F1 (Help) > Settings > Connectivity (or F12 > Advanced Configuration): set "TallyPrime acts as" = Server or Both, port 9000.
//      Open the company that should receive the vouchers.
//   2. In Eternity Finance: Settings > Developer > API keys > make a key with access "vouchers:read" only. Copy it (shown once).
//   3. Try it without touching Tally:   node eternity-tally-sync.mjs --dry-run
//   4. Run for real:                    node eternity-tally-sync.mjs
//      Keep it running and check every 5 minutes:  node eternity-tally-sync.mjs --every 5
//
// Settings come from environment variables or --options:
//   ETERNITY_URL   https://finance.campustwin.org          (--url)
//   ETERNITY_KEY   efn_...                                  (--key)
//   TALLY_URL      http://localhost:9000                    (--tally)
//   TALLY_COMPANY  exact company name in Tally (optional)   (--company)
//   --since 2026-04-01T00:00:00Z   first run only: start from this posting time (default: everything)
//   --create-ledgers               also create any missing ledgers (masters) before each voucher
//   --dry-run                      read from Eternity, write the XML into ./eternity-tally-dryrun/, send nothing, remember nothing
//   --max 200                      stop after this many vouchers in one run
//   --every 5                      keep running, checking every 5 minutes
//   --state FILE / --log FILE      where the position and the log are kept (defaults beside this script)
import { readFileSync, writeFileSync, appendFileSync, mkdirSync, existsSync } from "node:fs";
import { pathToFileURL, fileURLToPath } from "node:url";
import { join, dirname } from "node:path";

// ---------------------------------------------------------------------------------------------- pure helpers (tested)
const XML_BAD = /[^\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD]/g;
export const esc = (s) => String(s ?? "").replace(XML_BAD, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
export const tallyDate = (d) => String(d).slice(0, 10).replaceAll("-", "");
const money = (n) => (Math.round(Number(n) * 100) / 100).toFixed(2);

export const VCH_TYPE = {
  sales_invoice: "Sales", purchase_bill: "Purchase", receipt: "Receipt", payment: "Payment", contra: "Contra",
  journal: "Journal", credit_note: "Credit Note", debit_note: "Debit Note", opening: "Journal", closing: "Journal",
};
const GROUP_BY_ROOT = { asset: "Current Assets", liability: "Current Liabilities", income: "Indirect Incomes", expense: "Indirect Expenses", equity: "Capital Account" };

// The ledger name Tally sees for one line: the person's name when the line belongs to a customer or vendor, else the account name.
export function ledgerOf(line) {
  return String(line.party_name || line.account_name || line.account_code || "Suspense").trim().slice(0, 100);
}
export function groupOf(line) {
  if (line.party_name) return String(line.tally_group || "").includes("Sundry") ? line.tally_group : line.root_type === "liability" ? "Sundry Creditors" : "Sundry Debtors";
  return line.tally_group || GROUP_BY_ROOT[line.root_type] || "Suspense A/c";
}

// Same cursor the server hands out: "<posted-at microseconds>_<voucher id>". Used to remember progress voucher by voucher.
export function cursorOf(v) {
  const m = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d{1,6}))?(Z|[+-]\d\d(?::?\d\d)?)?$/.exec(String(v.posted_at ?? v.created_at));
  if (!m) throw new Error("Unreadable time on voucher " + v.id);
  const tz = m[3] ? (m[3] === "Z" ? "Z" : m[3].length === 3 ? m[3] + ":00" : m[3].includes(":") ? m[3] : m[3].slice(0, 3) + ":" + m[3].slice(3)) : "Z";
  const secs = BigInt(Math.floor(Date.parse(m[1] + tz) / 1000));
  return `${secs * 1000000n + BigInt((m[2] ?? "").padEnd(6, "0"))}_${v.id}`;
}

// Masters: one LEDGER per distinct ledger name in the voucher (Tally ignores ones that exist).
export function buildMastersXml(v, company) {
  const seen = new Map();
  for (const l of v.lines ?? []) { const n = ledgerOf(l); if (!seen.has(n)) seen.set(n, groupOf(l)); }
  let msgs = "";
  for (const [name, parent] of seen) {
    msgs += `<TALLYMESSAGE xmlns:UDF="TallyUDF"><LEDGER NAME="${esc(name)}" ACTION="Create"><NAME>${esc(name)}</NAME><PARENT>${esc(parent)}</PARENT></LEDGER></TALLYMESSAGE>`;
  }
  return envelope("All Masters", msgs, company);
}

// One voucher in Tally's Import Data format. A debit is a negative amount with ISDEEMEDPOSITIVE Yes.
export function buildVoucherXml(v, company) {
  const vt = VCH_TYPE[v.kind] ?? "Journal";
  const lines = (v.lines ?? []).filter((l) => Number(l.debit) > 0 || Number(l.credit) > 0);
  if (lines.length < 2) throw new Error(`Voucher ${v.id} has fewer than two entries`);
  // merge lines of the same ledger and side so Tally gets one entry each
  const merged = new Map();
  for (const l of lines) {
    const dr = Number(l.debit) > 0;
    const key = ledgerOf(l) + "|" + (dr ? "D" : "C");
    const amt = dr ? Number(l.debit) : Number(l.credit);
    const cur = merged.get(key);
    if (cur) cur.amount += amt; else merged.set(key, { ledger: ledgerOf(l), debit: dr, amount: amt });
  }
  let entries = "";
  for (const e of merged.values()) {
    entries += `<ALLLEDGERENTRIES.LIST><LEDGERNAME>${esc(e.ledger)}</LEDGERNAME><ISDEEMEDPOSITIVE>${e.debit ? "Yes" : "No"}</ISDEEMEDPOSITIVE><AMOUNT>${e.debit ? "-" : ""}${money(e.amount)}</AMOUNT></ALLLEDGERENTRIES.LIST>`;
  }
  const narr = [v.reference, v.narration].filter(Boolean).join(" - ").slice(0, 500);
  const guid = `eternity-finance-${v.id}`;
  const msg = `<TALLYMESSAGE xmlns:UDF="TallyUDF"><VOUCHER REMOTEID="${guid}" VCHTYPE="${esc(vt)}" ACTION="Create" OBJVIEW="Accounting Voucher View">`
    + `<DATE>${tallyDate(v.date)}</DATE><GUID>${guid}</GUID><VOUCHERTYPENAME>${esc(vt)}</VOUCHERTYPENAME><VOUCHERNUMBER>${esc(v.number ?? "")}</VOUCHERNUMBER>`
    + `<NARRATION>${esc(narr)}</NARRATION><PERSISTEDVIEW>Accounting Voucher View</PERSISTEDVIEW>${entries}</VOUCHER></TALLYMESSAGE>`;
  return envelope("Vouchers", msg, company);
}

function envelope(report, msgs, company) {
  const sv = company ? `<STATICVARIABLES><SVCURRENTCOMPANY>${esc(company)}</SVCURRENTCOMPANY></STATICVARIABLES>` : "";
  return `<?xml version="1.0" encoding="UTF-8"?>\n<ENVELOPE><HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER><BODY><IMPORTDATA><REQUESTDESC><REPORTNAME>${report}</REPORTNAME>${sv}</REQUESTDESC><REQUESTDATA>${msgs}</REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>\n`;
}

// What Tally answered: ok when something was created or changed and nothing failed.
export function readTallyAnswer(text) {
  const num = (tag) => { const m = new RegExp(`<${tag}>\\s*(\\d+)\\s*</${tag}>`, "i").exec(text); return m ? Number(m[1]) : 0; };
  const errors = num("ERRORS"), created = num("CREATED"), altered = num("ALTERED"), ignored = num("IGNORED");
  const line = /<LINEERROR>([\s\S]*?)<\/LINEERROR>/i.exec(text)?.[1]?.trim();
  return { ok: errors === 0 && created + altered > 0, errors, created, altered, ignored, message: line ?? (errors ? "Tally reported errors" : created + altered === 0 ? "Tally created nothing" : "") };
}

// ---------------------------------------------------------------------------------------------- the run
// deps: { fetch, now, log, readState, writeState, writeDry } so tests can run it with no network and no files.
export async function run(cfg, deps) {
  const log = deps.log;
  const state = deps.readState() ?? {};
  let cursor = state.cursor ?? null;
  const stats = { seen: 0, sent: 0, skipped: 0, failed: 0 };
  const headers = { Authorization: `Bearer ${cfg.key}`, Accept: "application/json" };
  const base = cfg.url.replace(/\/+$/, "") + "/api/v1";
  let stop = false;
  while (!stop) {
    const q = new URLSearchParams({ status: "posted", lines: "1", limit: "50" });
    if (cursor) q.set("cursor", cursor); else if (cfg.since) q.set("posted_since", cfg.since);
    const page = await getJson(deps.fetch, `${base}/vouchers?${q}`, headers, log, deps.sleep);
    for (const v of page.data) {
      if (stats.seen >= cfg.max) { stop = true; break; }
      stats.seen++;
      try {
        const xml = buildVoucherXml(v, cfg.company);
        if (cfg.dryRun) {
          deps.writeDry(`${v.id}.xml`, xml);
          log(`DRY RUN voucher ${v.id} ${v.kind} ${v.number ?? ""} ${v.date}: ${v.lines.length} entries, XML written`);
        } else {
          if (cfg.createLedgers) {
            const m = await postTally(deps.fetch, cfg.tally, buildMastersXml(v, cfg.company));
            if (!m.ok && m.errors) log(`ledger note for voucher ${v.id}: ${m.message}`);
          }
          const a = await postTally(deps.fetch, cfg.tally, xml);
          if (!a.ok) { stats.failed++; log(`FAILED voucher ${v.id} ${v.kind} ${v.number ?? ""}: ${a.message}. Stopping so nothing is skipped; fix it in Tally (often a missing ledger: use --create-ledgers) and run again.`); stop = true; break; }
          stats.sent++;
          log(`sent voucher ${v.id} ${v.kind} ${v.number ?? ""} ${v.date} (${a.created ? "created" : "updated"})`);
        }
      } catch (e) {
        stats.failed++; log(`FAILED voucher ${v.id}: ${e.message}`); stop = true; break;
      }
      if (!cfg.dryRun) { cursor = cursorOf(v); deps.writeState({ cursor, at: deps.now() }); }
      else cursor = cursorOf(v);
    }
    if (stop) break;
    if (!page.next_cursor) break;
    cursor = page.next_cursor;
    if (!cfg.dryRun) deps.writeState({ cursor, at: deps.now() });
  }
  log(`${cfg.dryRun ? "dry run" : "run"} finished: ${stats.seen} read, ${stats.sent} sent, ${stats.failed} failed`);
  return stats;
}

async function getJson(fetchFn, url, headers, log, sleep = (ms) => new Promise((r) => setTimeout(r, ms))) {
  for (let i = 0; i < 4; i++) {
    let r;
    try { r = await fetchFn(url, { headers }); } catch (e) { log(`network problem reaching Eternity (${e.message}); retrying`); await sleep(2000 * (i + 1)); continue; }
    if (r.status === 429) { const w = Number(r.headers.get("retry-after") ?? 5); log(`Eternity asked us to slow down; waiting ${w}s`); await sleep(w * 1000); continue; }
    if (r.status >= 500) { log(`Eternity answered ${r.status}; retrying`); await sleep(2000 * (i + 1)); continue; }
    const j = await r.json().catch(() => null);
    if (!r.ok) throw new Error(`Eternity refused (${r.status}): ${j?.error?.message ?? "no message"}`);
    return j;
  }
  throw new Error("Eternity did not answer after four tries");
}

async function postTally(fetchFn, url, xml) {
  let r;
  try { r = await fetchFn(url, { method: "POST", headers: { "Content-Type": "text/xml; charset=utf-8" }, body: xml }); }
  catch (e) { return { ok: false, errors: 1, created: 0, altered: 0, ignored: 0, message: `Cannot reach TallyPrime at ${url} (${e.message}). Is Tally open with the company loaded and the server on?` }; }
  return readTallyAnswer(await r.text());
}

// ---------------------------------------------------------------------------------------------- command line
function parseArgs(argv, env) {
  const a = { dryRun: false, createLedgers: false, every: 0, max: Infinity };
  const val = (i) => argv[i + 1];
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === "--dry-run") a.dryRun = true;
    else if (k === "--create-ledgers") a.createLedgers = true;
    else if (k === "--url") a.url = val(i++);
    else if (k === "--key") a.key = val(i++);
    else if (k === "--tally") a.tally = val(i++);
    else if (k === "--company") a.company = val(i++);
    else if (k === "--since") a.since = val(i++);
    else if (k === "--max") a.max = Number(val(i++));
    else if (k === "--every") a.every = Number(val(i++));
    else if (k === "--state") a.state = val(i++);
    else if (k === "--log") a.log = val(i++);
    else if (k === "--help" || k === "-h") a.help = true;
    else throw new Error("Unknown option " + k);
  }
  return {
    ...a,
    url: a.url ?? env.ETERNITY_URL ?? "https://finance.campustwin.org",
    key: a.key ?? env.ETERNITY_KEY,
    tally: a.tally ?? env.TALLY_URL ?? "http://localhost:9000",
    company: a.company ?? env.TALLY_COMPANY,
  };
}

async function main() {
  const dir = dirname(fileURLToPath(import.meta.url));
  const cfg = parseArgs(process.argv.slice(2), process.env);
  if (cfg.help) { console.log(readFileSync(new URL(import.meta.url), "utf8").split("\n").filter((l) => l.startsWith("//")).map((l) => l.slice(3)).join("\n")); return; }
  if (!cfg.key || !/^efn_[0-9a-f]{48}$/.test(cfg.key)) { console.error("Set ETERNITY_KEY (or --key) to your Eternity Finance API key (starts with efn_)."); process.exit(2); }
  const stateFile = cfg.state ?? join(dir, "eternity-tally-state.json");
  const logFile = cfg.log ?? join(dir, "eternity-tally-sync.log");
  const dryDir = join(dir, "eternity-tally-dryrun");
  const deps = {
    fetch: globalThis.fetch, now: () => new Date().toISOString(),
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    log: (m) => { const line = `${new Date().toISOString()} ${m}`; console.log(line); try { appendFileSync(logFile, line + "\n"); } catch { /* the log is a convenience */ } },
    readState: () => { try { return existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, "utf8")) : null; } catch { return null; } },
    writeState: (s) => writeFileSync(stateFile, JSON.stringify(s)),
    writeDry: (name, xml) => { mkdirSync(dryDir, { recursive: true }); writeFileSync(join(dryDir, name), xml); },
  };
  for (;;) {
    try { const s = await run(cfg, deps); if (s.failed && !cfg.every) process.exitCode = 1; }
    catch (e) { deps.log("ERROR " + e.message); if (!cfg.every) { process.exitCode = 1; break; } }
    if (!cfg.every) break;
    await deps.sleep(cfg.every * 60000);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
