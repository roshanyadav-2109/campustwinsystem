// CSV helpers for the export and import screens of the knowledge base, API and import package. No imports: browser and server both load it.

// One cell for a CSV line: quoted when it holds a comma, quote or line break; a leading = + - @ is made harmless for spreadsheets.
export function csvCell(v: unknown): string {
  const s0 = v === null || v === undefined ? "" : String(v);
  const s = /^[=+@]/.test(s0) || (/^-/.test(s0) && !/^-?\d+(\.\d+)?$/.test(s0)) ? "'" + s0 : s0;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export const csvLine = (cells: unknown[]) => cells.map(csvCell).join(",");

// Small CSV reader (quotes, commas inside quotes, CRLF). Returns rows of cells; blank lines are skipped.
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && text[i + 1] === "\n") i++; row.push(cell); cell = ""; if (row.some((c) => c.trim())) rows.push(row); row = []; }
    else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim())) rows.push(row);
  return rows;
}

// The columns a ticket import understands. Headers are matched after folding: "Requester Name" -> requester_name.
export const IMPORT_FIELDS = [
  "subject", "description", "kind", "priority", "status", "type", "category", "requester_name", "requester_email", "requester_phone",
  "source_ref", "created_at", "resolved_at",
] as const;
const SYN: Record<string, string> = {
  title: "subject", summary: "subject", issue: "subject", details: "description", body: "description", text: "description",
  name: "requester_name", from: "requester_name", requester: "requester_name", email: "requester_email", phone: "requester_phone", mobile: "requester_phone",
  id: "source_ref", ticket_id: "source_ref", ticket_no: "source_ref", reference: "source_ref", number: "source_ref", created: "created_at", date: "created_at", closed_at: "resolved_at", resolved: "resolved_at",
  type_name: "type", request_type: "type", category_name: "category", state: "status",
};
export const headerKey = (h: string) => {
  const k = h.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  return SYN[k] ?? k;
};
export const IMPORT_SAMPLE = {
  head: ["source_ref", "subject", "description", "requester_name", "requester_email", "type", "priority", "status", "created_at"],
  row: ["OLD-1001", "Fee receipt missing", "Paid on 1 Dec, no receipt.", "Asha K", "asha@example.in", "Fee query", "normal", "closed", "2026-12-01"],
};
