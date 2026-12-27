// Reading a file from another software: every column is matched to a field, kept, or left out by choice; none is dropped.
// Plain rules only (no imports), so the screen and scripts/test-product-import-columns.mjs share it.
// The same file is in apps/finance/src/lib/columns.ts (the products are sold separately); the test keeps them equal.

export const EXTRA = "extra";
export const OUT = "out";

export type Field = { key: string; label: string; required?: boolean; aliases?: string[] };
export type Sheet = { headings: string[]; data: { line: number; cells: string[] }[] };
export type Extra = { heading: string; value: string };

export const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");
const tidy = (s: string) => s.replace(/\s+/g, " ").trim();

/** A cell as text; a date from Excel as YYYY-MM-DD. */
export function cellString(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? "" : v.toISOString().slice(0, 10);
  return String(v).trim();
}

/** The file as headings and rows. Every column that has a heading or any value is here, each under its own heading. */
export function readSheet(table: unknown[][]): Sheet {
  const cells = table.map((r) => Array.from(r ?? [], cellString));
  const head = cells.findIndex((r) => r.some((x) => tidy(x) !== ""));
  if (head < 0) return { headings: [], data: [] };
  const rows = cells.map((r, i) => ({ line: i + 1, cells: r })).slice(head + 1).filter((r) => r.cells.some((x) => x !== ""));
  let width = cells[head].length;
  for (const r of rows) width = Math.max(width, r.cells.length);
  const at: number[] = [];
  for (let i = 0; i < width; i++) if (tidy(cells[head][i] ?? "") !== "" || rows.some((r) => (r.cells[i] ?? "") !== "")) at.push(i);
  const seen = new Map<string, number>();
  const headings = at.map((i) => {
    const h = tidy(cells[head][i] ?? "").slice(0, 110) || `Column ${i + 1}`;
    const n = (seen.get(h.toLowerCase()) ?? 0) + 1;
    seen.set(h.toLowerCase(), n);
    return n > 1 ? `${h} (${n})` : h;
  });
  return { headings, data: rows.map((r) => ({ line: r.line, cells: at.map((i) => r.cells[i] ?? "") })) };
}

const SECRET = /passw|\bpwd\b|\botp\b|\bcvv\b/i;
export const isSecret = (heading: string) => SECRET.test(heading);
/** Aadhaar is never kept in full, whatever column it comes in; a password is never kept at all. */
export function safeValue(heading: string, value: string): string {
  if (isSecret(heading)) return "";
  return /a?adh?a+r|(^|[^a-z])uid(ai)?([^a-z]|$)/i.test(heading) && !/name/i.test(heading) ? value.replace(/\d(?=(?:[ -]?\d){4})/g, "X") : value;
}

/** Where each column goes by itself: what was remembered for this organisation first, then our names and the usual
 *  spellings. A field is used once; whatever is left is kept. */
export function autoMatch(fields: Field[], headings: string[], remembered: Record<string, string> = {}): string[] {
  const header = headings.map(squash);
  const out: (string | null)[] = headings.map((h) => (isSecret(h) ? OUT : null));
  const used = new Set<string>();
  const claim = (i: number, key: string) => { out[i] = key; used.add(key); };
  header.forEach((h, i) => {
    const t = remembered[h];
    if (out[i] !== null || !t) return;
    if (t === EXTRA || t === OUT) out[i] = t;
    else if (!used.has(t) && fields.some((f) => f.key === t)) claim(i, t);
  });
  for (const names of [(f: Field) => [f.label, f.key], (f: Field) => f.aliases ?? []]) {
    for (const f of fields) {
      if (used.has(f.key)) continue;
      const list = names(f).map(squash);
      const i = header.findIndex((h, n) => out[n] === null && h !== "" && list.includes(h));
      if (i >= 0) claim(i, f.key);
    }
  }
  return out.map((t) => t ?? EXTRA);
}

export const missingFields = (fields: Field[], targets: string[]) => fields.filter((f) => f.required && !targets.includes(f.key));

/** What to remember: heading (letters and digits) to where the person sent it. */
export function matchingMap(headings: string[], targets: string[]): Record<string, string> {
  const m: Record<string, string> = {};
  headings.forEach((h, i) => { const k = squash(h).slice(0, 120); if (k) m[k] = targets[i]; });
  return m;
}

export type Split = { line: number; v: Record<string, string>; from: Record<string, string>; extras: Extra[]; raw: string[] };
/** Each row: the matched values, the details to keep, and the row as received. */
export function splitRows(sheet: Sheet, targets: string[]): Split[] {
  return sheet.data.map(({ line, cells }) => {
    const row: Split = { line, v: {}, from: {}, extras: [], raw: cells.map((x, i) => safeValue(sheet.headings[i], x).slice(0, 4000)) };
    targets.forEach((t, i) => {
      const value = tidy(cells[i] ?? "");
      if (t === OUT || !value) return;
      if (t === EXTRA) { const safe = safeValue(sheet.headings[i], value); if (safe) row.extras.push({ heading: sheet.headings[i], value: safe.slice(0, 4000) }); }
      else { row.v[t] = value; row.from[t] = sheet.headings[i]; }
    });
    return row;
  });
}

const csvCell = (s: string) => {
  const t = /^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s) ? "'" + s : s;
  return /[",\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
};
export const csvText = (head: string[], rows: string[][]) => [head, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";

/** The rows as received (all of them), or only the ones that were left out, with the reason. */
export function receivedCsv(headings: string[], rows: { raw: string[]; note?: string | null }[], onlyLeftOut = false): string {
  const list = onlyLeftOut ? rows.filter((r) => r.note) : rows;
  const why = list.some((r) => r.note);
  return csvText(why ? [...headings, "Reason"] : headings, list.map((r) => {
    const cells = headings.map((_, i) => r.raw[i] ?? "");
    return why ? [...cells, r.note ?? ""] : cells;
  }));
}

/** Parts small enough for one request: at most `most` rows and about 400 kB. */
export function inParts<T>(items: T[], most: number, size = 400_000): T[][] {
  const parts: T[][] = [];
  let part: T[] = [], bytes = 0;
  for (const item of items) {
    const n = JSON.stringify(item).length * 2;
    if (part.length && (part.length >= most || bytes + n > size)) { parts.push(part); part = []; bytes = 0; }
    part.push(item); bytes += n;
  }
  if (part.length) parts.push(part);
  return parts;
}
