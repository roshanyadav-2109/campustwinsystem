// One entry point for every spreadsheet-like statement file: tells the real format from the first bytes (a bank's ".xls" is often
// HTML or tab text), and returns rows of cells. PDF is handled separately (pdf.ts) because it needs the browser. No imports of
// browser APIs at load time: used by the node test too.
import { parseDelimited } from "./csv";
import { readXlsx } from "./xlsx";
import { readXls, isOle } from "./xls";

export type Kind = "csv" | "xlsx" | "xls" | "html" | "pdf";

export function sniffKind(b: Uint8Array): Kind {
  if (b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) return "pdf";
  if (b[0] === 0x50 && b[1] === 0x4b) return "xlsx";
  if (isOle(b)) return "xls";
  const head = new TextDecoder("latin1").decode(b.subarray(0, 2000)).toLowerCase();
  if (/<table|<html|<\?xml|<workbook/.test(head)) return "html";
  return "csv";
}

// Text in UTF-8, or Windows-1252 when the bytes are not valid UTF-8 (older bank exports).
export function decodeText(b: Uint8Array): string {
  try { return new TextDecoder("utf-8", { fatal: true }).decode(b); } catch { return new TextDecoder("windows-1252").decode(b); }
}

const unesc = (s: string) => s.replace(/&nbsp;/gi, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&amp;/g, "&");
const clean = (s: string) => unesc(s.replace(/<br\s*\/?>/gi, " ").replace(/<[^>]*>/g, "")).replace(/\s+/g, " ").trim();

// HTML tables and Excel 2003 XML (SpreadsheetML): the table with the most rows.
export function readHtmlTable(text: string): string[][] {
  const rows: string[][] = [];
  if (/<Workbook/i.test(text) && /<Row\b/i.test(text)) {
    const sheet = /<Worksheet\b[\s\S]*?<\/Worksheet>/i.exec(text)?.[0] ?? text;
    for (const rm of sheet.matchAll(/<Row\b[^>]*>([\s\S]*?)<\/Row>/gi)) {
      const row: string[] = [];
      for (const cm of rm[1].matchAll(/<Cell\b([^>]*?)(?:\/>|>([\s\S]*?)<\/Cell>)/gi)) {
        const idx = /ss:Index="(\d+)"/i.exec(cm[1])?.[1];
        if (idx) while (row.length < Number(idx) - 1) row.push("");
        row.push(clean(cm[2] ?? ""));
      }
      if (row.some((x) => x !== "")) rows.push(row);
    }
    return rows;
  }
  let best: string[][] = [];
  for (const tm of text.matchAll(/<table\b[\s\S]*?<\/table>/gi)) {
    const t: string[][] = [];
    for (const rm of tm[0].matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
      const row = [...rm[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) => clean(c[1]));
      if (row.some((x) => x !== "")) t.push(row);
    }
    if (t.length > best.length) best = t;
  }
  return best;
}

// Rows from a spreadsheet-like file. Throws a plain sentence when the file cannot be read.
export async function readStatementFile(bytes: Uint8Array): Promise<{ rows: string[][]; kind: Kind }> {
  const kind = sniffKind(bytes);
  if (kind === "xlsx") return { rows: await readXlsx(bytes), kind };
  if (kind === "xls") return { rows: readXls(bytes), kind };
  if (kind === "html") {
    const rows = readHtmlTable(decodeText(bytes));
    if (!rows.length) throw new Error("No table was found in this file.");
    return { rows, kind };
  }
  if (kind === "pdf") throw new Error("pdf");
  return { rows: parseDelimited(decodeText(bytes)), kind };
}
