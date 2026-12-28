// Voucher import (Busy, Marg, Zoho Books, generic): which file column feeds which field. No imports, so the browser and the server can both load it.
// Presets are only a starting guess from common header names; the person sees the map and can change every field before anything is staged.

export type Layout = "lines" | "docs";
export type Format = "busy" | "marg" | "zoho" | "generic";

export type Field = { key: string; label: string; need?: Layout[]; hint?: string };
export const FIELDS: Field[] = [
  { key: "type", label: "Voucher type", hint: "Journal, Receipt, Sales, Purchase, Credit note ..." },
  { key: "number", label: "Voucher or invoice number", need: ["lines", "docs"] },
  { key: "date", label: "Date", need: ["lines", "docs"] },
  { key: "party", label: "Customer or vendor name", need: ["docs"] },
  { key: "ledger", label: "Ledger (account) name or code", need: ["lines"] },
  { key: "debit", label: "Debit" },
  { key: "credit", label: "Credit" },
  { key: "amount", label: "Amount (taxable value for invoices and bills)", need: ["docs"] },
  { key: "drcr", label: "Dr / Cr marker (when there is one amount column)" },
  { key: "tax_rate", label: "Tax rate %" },
  { key: "tax_amount", label: "Tax amount" },
  { key: "cgst", label: "CGST amount" },
  { key: "sgst", label: "SGST amount" },
  { key: "igst", label: "IGST amount" },
  { key: "total", label: "Total (checked against taxable value plus tax)" },
  { key: "account", label: "Income or expense account (invoice lines)" },
  { key: "narration", label: "Narration" },
  { key: "reference", label: "Reference" },
  { key: "memo", label: "Line description" },
  { key: "gstin", label: "GSTIN of the party" },
];

const norm = (h: string) => h.toLowerCase().replace(/[^a-z0-9]+/g, "");

// Header names each tool is known to use (normalised: lower case, letters and digits only). First match in column order wins.
const COMMON: Record<string, string[]> = {
  type: ["vouchertype", "vchtype", "transactiontype", "entrytype", "type", "voucherseries"],
  number: ["voucherno", "vchno", "vouchernumber", "invoiceno", "invoicenumber", "billno", "billnumber", "bill", "invoice", "creditnote", "creditnoteno", "number", "refno", "documentno", "vchnumber"],
  date: ["date", "voucherdate", "vchdate", "invoicedate", "billdate", "creditnotedate", "transactiondate", "entrydate", "docdate"],
  narration: ["narration", "remarks", "particularsnarration", "notes", "description"],
  reference: ["reference", "referenceno", "refnumber", "purchaseorder", "ponumber"],
  gstin: ["gstin", "gstno", "gstnumber", "gstidentificationnumbergstin", "partygstin", "gstinuin"],
  tax_rate: ["taxrate", "taxpercentage", "itemtax", "itemtaxpercent", "gstrate", "gst", "taxrateper"],
  tax_amount: ["taxamount", "itemtaxamount", "totaltax", "gstamount"],
  cgst: ["cgst", "cgstamount", "cgstamt"],
  sgst: ["sgst", "sgstamount", "sgstamt", "utgst"],
  igst: ["igst", "igstamount", "igstamt"],
  total: ["total", "invoicetotal", "billtotal", "netamount", "grossamount", "invoiceamount", "billamount", "totalamount"],
  memo: ["itemdesc", "itemdescription", "itemname", "lineitemdescription", "productname", "item"],
};
const BY_FORMAT: Record<Format, Record<string, string[]>> = {
  busy: {
    ledger: ["particulars", "accountname", "account", "ledger", "ledgername", "accounthead"], debit: ["debit", "dr", "debitamount"], credit: ["credit", "cr", "creditamount"],
    party: ["partyname", "party"], amount: ["amount"], drcr: ["drcr", "drcrflag"],
  },
  marg: {
    party: ["partyname", "party", "accountname", "customername", "suppliername", "name"], amount: ["taxablevalue", "taxableamount", "taxable", "basicamount", "basic", "goodsvalue", "amount", "netamount"],
    ledger: ["ledger", "particulars"], debit: ["debit"], credit: ["credit"], account: ["account", "saleaccount", "purchaseaccount"],
  },
  zoho: {
    party: ["customername", "vendorname", "displayname", "contactname"], amount: ["itemtotal", "itemprice", "rate", "itemrate", "subtotal", "amount", "lineitemtotal"],
    account: ["account", "accountname", "itemaccount", "salesaccount", "purchaseaccount", "expenseaccount"], ledger: ["ledger"], debit: ["debit"], credit: ["credit"],
    type: ["vouchertype", "transactiontype", "type", "entity", "entitytype"],
  },
  generic: {
    party: ["party", "partyname", "customername", "vendorname", "customer", "vendor", "name"], ledger: ["ledger", "ledgername", "account", "accountname", "particulars"],
    debit: ["debit", "dr", "debitamount"], credit: ["credit", "cr", "creditamount"], amount: ["amount", "taxablevalue", "taxableamount"], account: ["account", "accountcode"], drcr: ["drcr"],
  },
};

export const LAYOUT_OF: Record<Format, Layout> = { busy: "lines", marg: "docs", zoho: "docs", generic: "lines" };
export const FORMAT_LABEL: Record<Format, string> = { busy: "Busy", marg: "Marg ERP", zoho: "Zoho Books", generic: "Generic template" };
export const FORMAT_HELP: Record<Format, string> = {
  busy: "Busy: Display, Day Book (or Voucher Register) exported to Excel or CSV, one row per ledger line. Each voucher becomes a journal.",
  marg: "Marg ERP: Sales Register or Purchase Register exported to Excel or CSV, one row per invoice. Choose whether they are sales or purchases below.",
  zoho: "Zoho Books: Invoices, Bills or Credit Notes exported as CSV (Export, All columns). One row per item line is fine; rows with the same number are one document.",
  generic: "Our template: one row per ledger line (type, number, date, ledger, debit, credit, narration), or per invoice line. Download it below.",
};

// Guess the map for a header row. Returns field key -> column index (or -1).
export function autoMap(headers: string[], format: Format): Record<string, number> {
  const n = headers.map(norm);
  const map: Record<string, number> = {};
  const used = new Set<number>();
  for (const f of FIELDS) {
    const want = [...(BY_FORMAT[format][f.key] ?? []), ...(COMMON[f.key] ?? [])];
    let at = -1;
    for (const w of want) { const i = n.findIndex((h, ix) => h === w && !used.has(ix)); if (i >= 0) { at = i; break; } }
    map[f.key] = at;
    if (at >= 0) used.add(at);
  }
  return map;
}

// What the person chose before for a heading comes first. A target is a field key, "extra" (kept) or "out".
export function applyRemembered(headers: string[], map: Record<string, number>, remembered: Record<string, string>): { map: Record<string, number>; out: number[] } {
  const next = { ...map }, out: number[] = [];
  headers.forEach((h, i) => {
    const t = remembered[norm(h)];
    if (!t) return;
    for (const k of Object.keys(next)) if (next[k] === i) next[k] = -1;
    if (t === "out") out.push(i); else if (FIELDS.some((f) => f.key === t)) next[t] = i;
  });
  return { map: next, out };
}
/** Where each column goes: a field, kept, or left out. */
export const vchTargets = (headers: string[], map: Record<string, number>, out: number[]) =>
  headers.map((_, i) => FIELDS.find((f) => map[f.key] === i)?.key ?? (out.includes(i) ? "out" : "extra"));

// Rows (first row = headers) to the objects the database function reads. `fixedType` fills the type when the file has no type column.
export function applyMap(rows: string[][], map: Record<string, number>, fixedType: string): Record<string, string>[] {
  return rows.slice(1).filter((r) => r.some((c) => c.trim() !== "")).map((r) => {
    const o: Record<string, string> = {};
    for (const f of FIELDS) { const i = map[f.key]; if (i != null && i >= 0) o[f.key] = (r[i] ?? "").trim(); }
    if (fixedType && !o.type) o.type = fixedType;
    return o;
  });
}

export const DOC_TYPES: [string, string][] = [["Sales invoice", "Sales invoices"], ["Purchase bill", "Purchase bills"], ["Credit note", "Credit notes (sales returns)"], ["Debit note", "Debit notes (purchase returns)"]];

export const TEMPLATES: Record<Layout, { head: string[]; sample: string[][] }> = {
  lines: {
    head: ["type", "number", "date", "ledger", "debit", "credit", "narration"],
    sample: [["Journal", "J-1", "15-04-2026", "5240", "1000.00", "", "Stationery"], ["Journal", "J-1", "15-04-2026", "1110", "", "1000.00", "Stationery"]],
  },
  docs: {
    head: ["type", "number", "date", "party", "amount", "tax_rate", "account", "memo", "gstin"],
    sample: [["Sales invoice", "S-101", "15-04-2026", "Sample Customer", "5000.00", "18", "4200", "Hall hire", ""], ["Purchase bill", "B-77", "16-04-2026", "Sample Vendor", "2000.00", "18", "5240", "Stationery", ""]],
  },
};
