// Accounting export to TallyPrime and Zoho Books (0947). Shared by the export screens, their actions and the download route.

export type AcxTarget = "tally" | "zoho";
export const ACX_TARGETS: [AcxTarget, string][] = [["tally", "TallyPrime"], ["zoho", "Zoho Books"]];
export const acxTargetName = (t: string) => (t === "zoho" ? "Zoho Books" : "TallyPrime");

// Voucher types the export can take (the database checks the same list). "fees" = fee receipts and refunds with no voucher
// (Finance Basic, or receipts taken before the books started).
export const ACX_BOOK_TYPES: [string, string][] = [
  ["receipt", "Receipts"], ["payment", "Payments"], ["journal", "Journals"], ["contra", "Contra"],
  ["sales", "Sales invoices"], ["purchase", "Purchase bills"], ["credit_note", "Credit notes"], ["debit_note", "Debit notes"],
];
export const ACX_FEE_TYPE: [string, string] = ["fees", "Fee receipts and refunds (no voucher)"];
export const ACX_ALL_TYPES = new Set([...ACX_BOOK_TYPES.map(([k]) => k), ACX_FEE_TYPE[0]]);

export const FEE_SLOT_LABEL: Record<string, string> = {
  fee_bank_ledger: "Bank ledger", fee_cash_ledger: "Cash ledger", fee_income_ledger: "Fee income ledger", fee_refund_ledger: "Refund ledger",
};

export type AcxSetting = {
  saved: boolean; target: AcxTarget; company: string | null; campus_cc: boolean; cc_category: string; zoho_tag: string;
  zoho_status: "draft" | "published"; debtors_by_party: boolean; creditors_by_party: boolean;
  fee_bank_ledger: string | null; fee_cash_ledger: string | null; fee_income_ledger: string | null; fee_refund_ledger: string | null;
};
export type AcxAccount = { id: number; code: string; name: string; root: string; type: string | null; tally: string | null; zoho: string | null; suggest: string | null; used: boolean };
export type AcxCampus = { id: number; name: string; tally: string | null; zoho: string | null };
export type AcxHistory = {
  id: number; target: AcxTarget; kind: "vouchers" | "masters"; from: string | null; to: string | null; types: string[]; campus: string | null;
  only_new: boolean; docs: number; file: string; hash: string; at: string; by: string | null;
};
export type AcxOverview = {
  setting: AcxSetting; books: boolean; basic_receipts: boolean; limited: boolean; can_edit: boolean;
  accounts: AcxAccount[]; campuses: AcxCampus[]; names: { tally: number; zoho: number }; history: AcxHistory[];
};
export type AcxCheck = {
  docs: number; already: number; cancels: number; by_type: Record<string, number>; debit: number;
  unmapped: { id: number; code: string; name: string; entries: number }[]; missing: string[]; no_campus: number; campus: number | null; limit: number;
};

// Their ledger names from an uploaded file: a Tally masters / List of Accounts XML (LEDGER NAME="..."), or a Zoho chart of
// accounts CSV (the "Account Name" column), or plain text (one name a line).
export function namesFromText(text: string): string[] {
  const out: string[] = [];
  const un = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
  if (/<LEDGER[\s>]/i.test(text)) {
    for (const m of text.matchAll(/<LEDGER\b[^>]*\bNAME="([^"]+)"/gi)) out.push(un(m[1]));
    if (!out.length) for (const m of text.matchAll(/<LEDGER\b[\s\S]*?<NAME>([^<]+)<\/NAME>/gi)) out.push(un(m[1]));
  } else {
    const lines = text.split(/\r?\n/);
    const head = (lines[0] ?? "").split(",").map((h) => h.replace(/^"|"$/g, "").trim().toLowerCase());
    const col = head.indexOf("account name");
    if (col >= 0) {
      for (const line of lines.slice(1)) {
        const cells = line.match(/("([^"]|"")*"|[^,]*)(,|$)/g)?.map((c) => c.replace(/,$/, "").replace(/^"|"$/g, "").replace(/""/g, '"')) ?? [];
        if (cells[col]) out.push(cells[col]);
      }
    } else {
      out.push(...lines);
    }
  }
  const seen = new Set<string>();
  return out.map((s) => s.replace(/\s+/g, " ").trim().slice(0, 100)).filter((s) => s && !seen.has(s.toLowerCase()) && seen.add(s.toLowerCase())).slice(0, 20000);
}
