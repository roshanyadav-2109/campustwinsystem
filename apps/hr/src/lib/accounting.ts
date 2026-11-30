// Payroll to accounting: turns the journal the database built (hr.acct_journal) into the shape each accounting package takes.
// Pure functions (no network, no database) so they can be tested; the Zoho calls take the fetch function as an argument.
//
// Official references:
//   Tally XML import (ENVELOPE / IMPORTDATA / REQUESTDATA / TALLYMESSAGE / VOUCHER, HTTP on port 9000):
//     https://help.tallysolutions.com/xml-integration/   and   https://help.tallysolutions.com/developer-reference/integration-capabilities/method-specific-integration/xml/
//   Zoho Books API v3 (journals, chart of accounts, OAuth scopes, data centres): https://www.zoho.com/books/api/v3/journals/  https://www.zoho.com/books/api/v3/introduction/
//   Busy, Import Voucher from Excel (Journal type): https://busy.in/faqs/data-conversion/voucher-import-export/
//   Marg ERP Bridger (import vouchers through Excel): https://care.margcompusoft.com/margerp/erp-bridger/168471/1/erp bridger
//   QuickBooks Online is no longer sold in India (closed 30 April 2023), so it is not offered: https://blogs.intuit.com/2023/03/22/discontinuation-of-quickbooks-in-india/
import { csvLine } from "./csv";

export type JLine = { side: "Dr" | "Cr"; ledger: string; cc: string | null; amount: number; keys: string[]; mapped: boolean };
export type Journal = {
  org_id: string;
  run_id: number; month: string; kind: "salary" | "payment"; date: string; reference: string; narration: string;
  lines: JLine[]; keys: { key: string; side: string; ledger: string; mapped: boolean }[];
  debit: number; credit: number; balanced: boolean; run_net: number; reconciles: boolean;
  target: string; voucher_type: string; company: string | null; create_masters: boolean; cost_centre_by: string;
};

const money = (n: number) => (Math.round(Number(n) * 100) / 100).toFixed(2);
const cents = (n: number) => Math.round(Number(n) * 100);
const tallyDate = (d: string) => d.replaceAll("-", "");

// A journal that does not balance is never written out.
export function assertBalanced(j: Journal) {
  const dr = j.lines.filter((l) => l.side === "Dr").reduce((a, l) => a + cents(l.amount), 0);
  const cr = j.lines.filter((l) => l.side === "Cr").reduce((a, l) => a + cents(l.amount), 0);
  if (!j.lines.length) throw new Error("There is nothing to post for this run.");
  if (dr !== cr) throw new Error("The entry does not balance, so it was not made. Please tell support.");
}

// ---------------------------------------------------------------- Tally
const XML_BAD = /[^\u0009\u000A\u000D -퟿-�]/g;
export const xmlEsc = (s: string) => s.replace(XML_BAD, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");

function parentGroup(j: Journal, ledger: string): string {
  const k = j.keys.filter((x) => x.ledger === ledger).map((x) => x.key);
  const own = j.lines.find((l) => l.ledger === ledger)?.keys ?? [];
  const all = [...k, ...own];
  if (all.some((x) => x === "bank")) return "Bank Accounts";
  if (all.some((x) => x.startsWith("expense:") || x.startsWith("employer_expense:"))) return "Indirect Expenses";
  if (all.some((x) => x === "payable:LOAN_EMI" || x === "payable:ADVANCE")) return "Loans & Advances (Asset)";
  return "Current Liabilities";
}

// part "masters": only the ledgers and cost centres (import these first, once). part "all": masters (when asked) and the voucher.
export function tallyXml(j: Journal, opt: { company?: string | null; voucherType?: string; masters?: boolean; part?: "all" | "masters" | "voucher" } = {}): string {
  assertBalanced(j);
  const part = opt.part ?? "all";
  const vt = opt.voucherType === "Payroll" ? "Payroll" : "Journal";
  const ccOn = new Set(j.lines.filter((l) => l.cc).map((l) => l.ledger));
  const ledgers = [...new Set(j.lines.map((l) => l.ledger))];
  const costCentres = [...new Set(j.lines.map((l) => l.cc).filter((x): x is string => !!x))];
  let msgs = "";
  if (part === "masters" || (part === "all" && opt.masters)) {
    for (const c of costCentres) msgs += `<TALLYMESSAGE xmlns:UDF="TallyUDF"><COSTCENTRE NAME="${xmlEsc(c)}" ACTION="Create"><NAME>${xmlEsc(c)}</NAME><CATEGORY>Primary Cost Category</CATEGORY></COSTCENTRE></TALLYMESSAGE>`;
    for (const l of ledgers) {
      msgs += `<TALLYMESSAGE xmlns:UDF="TallyUDF"><LEDGER NAME="${xmlEsc(l)}" ACTION="Create"><NAME>${xmlEsc(l)}</NAME><PARENT>${xmlEsc(parentGroup(j, l))}</PARENT>`
        + `<ISCOSTCENTRESON>${ccOn.has(l) ? "Yes" : "No"}</ISCOSTCENTRESON></LEDGER></TALLYMESSAGE>`;
    }
  }
  if (part !== "masters") {
    let entries = "";
    for (const l of j.lines) {
      const debit = l.side === "Dr";
      const amt = (debit ? "-" : "") + money(l.amount);       // Tally: a debit is a negative amount with ISDEEMEDPOSITIVE Yes
      entries += `<ALLLEDGERENTRIES.LIST><LEDGERNAME>${xmlEsc(l.ledger)}</LEDGERNAME><ISDEEMEDPOSITIVE>${debit ? "Yes" : "No"}</ISDEEMEDPOSITIVE><AMOUNT>${amt}</AMOUNT>`;
      if (l.cc) entries += `<CATEGORYALLOCATIONS.LIST><CATEGORY>Primary Cost Category</CATEGORY><ISDEEMEDPOSITIVE>${debit ? "Yes" : "No"}</ISDEEMEDPOSITIVE>`
        + `<COSTCENTREALLOCATIONS.LIST><NAME>${xmlEsc(l.cc)}</NAME><AMOUNT>${amt}</AMOUNT></COSTCENTREALLOCATIONS.LIST></CATEGORYALLOCATIONS.LIST>`;
      entries += `</ALLLEDGERENTRIES.LIST>`;
    }
    msgs += `<TALLYMESSAGE xmlns:UDF="TallyUDF"><VOUCHER VCHTYPE="${vt}" ACTION="Create" OBJVIEW="Accounting Voucher View"><DATE>${tallyDate(j.date)}</DATE>`
      + `<VOUCHERTYPENAME>${vt}</VOUCHERTYPENAME><VOUCHERNUMBER>${xmlEsc(j.reference)}</VOUCHERNUMBER><NARRATION>${xmlEsc(j.narration)}</NARRATION>`
      + `<PERSISTEDVIEW>Accounting Voucher View</PERSISTEDVIEW>${entries}</VOUCHER></TALLYMESSAGE>`;
  }
  const company = opt.company ? `<STATICVARIABLES><SVCURRENTCOMPANY>${xmlEsc(opt.company)}</SVCURRENTCOMPANY></STATICVARIABLES>` : "";
  return `<?xml version="1.0" encoding="UTF-8"?>\n<ENVELOPE><HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER><BODY><IMPORTDATA><REQUESTDESC><REPORTNAME>${part === "masters" ? "All Masters" : "Vouchers"}</REPORTNAME>${company}</REQUESTDESC><REQUESTDATA>${msgs}</REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>\n`;
}

// ---------------------------------------------------------------- CSV (generic, Busy, Marg)
export type CsvLayout = "generic" | "busy" | "marg";
const dmy = (d: string, sep: string) => { const [y, m, dd] = d.split("-"); return `${dd}${sep}${m}${sep}${y}`; };
export function journalCsv(j: Journal, layout: CsvLayout = "generic", codeByLedger: Record<string, string> = {}): string {
  assertBalanced(j);
  const date = layout === "busy" ? dmy(j.date, "-") : layout === "marg" ? dmy(j.date, "/") : j.date;
  const head = layout === "generic" ? ["Voucher No", "Date", "Voucher Type", "Ledger", "Account Code", "Debit", "Credit", "Cost Centre", "Narration"]
    : layout === "busy" ? ["Voucher No", "Date", "Voucher Type", "Account Name", "Debit Amount", "Credit Amount", "Cost Centre", "Narration"]
    : ["Voucher No", "Date", "Voucher Type", "Ledger Name", "Debit", "Credit", "Narration"];
  const rows = j.lines.map((l) => {
    const dr = l.side === "Dr" ? Number(money(l.amount)) : "";
    const cr = l.side === "Cr" ? Number(money(l.amount)) : "";
    const base = [j.reference, date, "Journal", l.ledger];
    if (layout === "generic") return [...base, codeByLedger[l.ledger] ?? "", dr, cr, l.cc ?? "", j.narration];
    if (layout === "busy") return [...base, dr, cr, l.cc ?? "", j.narration];
    return [...base, dr, cr, j.narration];
  });
  return [head, ...rows].map(csvLine).join("\r\n") + "\r\n";
}

// ---------------------------------------------------------------- Zoho Books
export const ZOHO_DCS = ["in", "com", "eu", "com.au", "jp"] as const;
export type Dc = (typeof ZOHO_DCS)[number];
export const zohoAccounts = (dc: string) => `https://accounts.zoho.${dc}`;
export const zohoApi = (dc: string) => `https://www.zohoapis.${dc}/books/v3`;
export const ZOHO_SCOPE = "ZohoBooks.accountants.CREATE,ZohoBooks.accountants.READ,ZohoBooks.settings.READ";

export function zohoJournalBody(j: Journal, accountIds: Record<string, string>) {
  assertBalanced(j);
  return {
    journal_date: j.date,
    reference_number: j.reference,
    notes: j.narration,
    line_items: j.lines.map((l) => {
      const id = accountIds[l.ledger.trim().toLowerCase()];
      if (!id) throw new Error(`Zoho Books has no account named "${l.ledger}".`);
      return { account_id: id, debit_or_credit: l.side === "Dr" ? "debit" : "credit", amount: Number(money(l.amount)),
               description: l.cc ? `${j.narration} - ${l.cc}` : j.narration };
    }),
  };
}

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;
export type ZohoCreds = { dc: string; zoho_org_id: string; secrets: { refresh?: string; access?: string; expires?: string } };

async function json(r: Response): Promise<any> { // eslint-disable-line @typescript-eslint/no-explicit-any
  const t = await r.text();
  try { return JSON.parse(t); } catch { return { message: t.slice(0, 200) }; }
}

// An access token: the stored one while it is good for another minute, else a new one from the refresh token.
export async function zohoAccess(c: ZohoCreds, app: { id: string; secret: string }, f: Fetch, keep?: (access: string, expires: Date) => Promise<void>): Promise<string> {
  const exp = c.secrets.expires ? Date.parse(c.secrets.expires) : 0;
  if (c.secrets.access && exp > Date.now() + 60_000) return c.secrets.access;
  if (!c.secrets.refresh) throw new Error("Zoho Books is not connected.");
  const body = new URLSearchParams({ grant_type: "refresh_token", refresh_token: c.secrets.refresh, client_id: app.id, client_secret: app.secret });
  const r = await f(`${zohoAccounts(c.dc)}/oauth/v2/token`, { method: "POST", body, headers: { "Content-Type": "application/x-www-form-urlencoded" } });
  const d = await json(r);
  if (!d.access_token) throw new Error("Zoho Books did not accept the saved connection. Connect it again.");
  if (keep) await keep(d.access_token, new Date(Date.now() + (Number(d.expires_in) || 3600) * 1000));
  return d.access_token;
}

export async function zohoAccountIds(c: ZohoCreds, token: string, f: Fetch): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (let page = 1; page <= 20; page++) {
    const r = await f(`${zohoApi(c.dc)}/chartofaccounts?organization_id=${c.zoho_org_id}&per_page=200&page=${page}`, { headers: { Authorization: `Zoho-oauthtoken ${token}` } });
    const d = await json(r);
    if (d.code !== 0 || !Array.isArray(d.chartofaccounts)) throw new Error(`Zoho Books: ${d.message ?? "could not read the chart of accounts"}`);
    for (const a of d.chartofaccounts) if (a.account_name && a.account_id) out[String(a.account_name).trim().toLowerCase()] = String(a.account_id);
    if (!d.page_context?.has_more_page) break;
  }
  return out;
}

// Posts the journal once. If Zoho already holds a journal with this reference number (a send that timed out), that one is returned instead of a second.
export async function zohoPostJournal(c: ZohoCreds, j: Journal, app: { id: string; secret: string }, f: Fetch, keep?: (access: string, expires: Date) => Promise<void>): Promise<string> {
  assertBalanced(j);
  const token = await zohoAccess(c, app, f, keep);
  const auth = { Authorization: `Zoho-oauthtoken ${token}` };
  const found = await json(await f(`${zohoApi(c.dc)}/journals?organization_id=${c.zoho_org_id}&reference_number=${encodeURIComponent(j.reference)}`, { headers: auth }));
  const same = Array.isArray(found.journals) ? found.journals.find((x: { reference_number?: string; journal_id?: string }) => x.reference_number === j.reference) : null;
  if (same?.journal_id) return String(same.journal_id);
  const ids = await zohoAccountIds(c, token, f);
  const missing = [...new Set(j.lines.map((l) => l.ledger.trim()))].filter((n) => !ids[n.toLowerCase()]);
  if (missing.length) throw new Error(`These accounts are not in Zoho Books yet: ${missing.join(", ")}. Create them there (or change the ledger name in Eternity) and try again.`);
  const r = await f(`${zohoApi(c.dc)}/journals?organization_id=${c.zoho_org_id}`, {
    method: "POST", headers: { ...auth, "Content-Type": "application/json" }, body: JSON.stringify(zohoJournalBody(j, ids)),
  });
  const d = await json(r);
  if (d.code !== 0 || !d.journal?.journal_id) throw new Error(`Zoho Books: ${d.message ?? "the journal was not accepted"}`);
  return String(d.journal.journal_id);
}
