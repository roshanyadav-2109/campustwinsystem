// CSV helpers for package F (imports and exports). No imports, so the browser and the server can both load it.

// One cell for a CSV line: quoted when it holds a comma, quote or line break; a leading = + - @ is made harmless for spreadsheets.
export function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? "" : String(v);
  if (/^[=+@]/.test(s) || (/^-/.test(s) && !/^-?\d+(\.\d+)?$/.test(s))) s = "'" + s;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export const csvLine = (cells: unknown[]) => cells.map(csvCell).join(",");
export const toCsv = (head: string[], rows: unknown[][]) => [head, ...rows].map(csvLine).join("\r\n") + "\r\n";

// Header text to a key: "Account Code" -> account_code; known synonyms fold to the name the database expects.
const SYN: Record<string, string> = {
  account_code: "account", ac_code: "account", ledger: "account", gl_code: "account", dr: "debit", cr: "credit", debit_amount: "debit", credit_amount: "credit",
  account_name: "name", ledger_name: "name", party_name: "party", customer: "party", vendor: "party", account_type_: "account_type",
  root_type: "type", nature: "type", category: "type", parent_code: "parent", parent_account: "parent", is_group: "group",
  gst_number: "gstin", gstin_no: "gstin", mobile: "phone", phone_no: "phone", email_id: "email", state_code: "state", narration: "memo", remarks: "memo",
};
export const headerKey = (h: string) => {
  const k = h.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  return SYN[k] ?? k;
};

// First row = headers. Returns objects keyed by header key, skipping blank lines.
export function rowsToObjects(rows: string[][]): Record<string, string>[] {
  if (!rows.length) return [];
  const keys = rows[0].map(headerKey);
  return rows.slice(1).filter((r) => r.some((c) => c.trim() !== "")).map((r) => {
    const o: Record<string, string> = {};
    keys.forEach((k, i) => { if (k && o[k] === undefined) o[k] = (r[i] ?? "").trim(); });
    return o;
  });
}

// The other headings that mean the same field, for matching by hand or by itself.
export const aliasesFor = (key: string) => Object.entries(SYN).filter(([, v]) => v === key).map(([k]) => k);

export const CSV_TEMPLATES: Record<"chart" | "parties" | "opening", { head: string[]; sample: string[][] }> = {
  chart: { head: ["code", "name", "type", "parent", "account_type", "group"], sample: [["6100", "Library books", "expense", "5000", "", "no"]] },
  parties: { head: ["name", "kind", "gstin", "state", "email", "phone", "address"], sample: [["Sample Parent", "customer", "", "29", "parent@example.com", "9000000000", ""]] },
  opening: { head: ["account", "party", "debit", "credit", "memo"], sample: [["1121", "", "100000.00", "", "Bank balance"], ["3100", "", "", "100000.00", "Corpus"]] },
};
