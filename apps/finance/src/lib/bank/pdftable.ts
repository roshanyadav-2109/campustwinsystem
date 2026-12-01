// Text-based PDF statements: text pieces with positions (from pdf.js, see pdf.ts) to rows of cells. Pure functions; no imports.
// Scanned PDFs (pictures of paper) have no text and are not supported. The result goes through the same column mapping and
// preview as any other file; the column edges can be changed by the person if the automatic split is wrong.
import { parseDate } from "./maps";

export type Piece = { s: string; x: number; x2: number; y: number; page: number };
export type Line = { y: number; page: number; pieces: Piece[] };

// Pieces to visual lines: same page, baseline within a tolerance, left to right; pages in order, top of page first.
export function toLines(pieces: Piece[]): Line[] {
  const items = pieces.filter((p) => p.s.trim() !== "").sort((a, b) => a.page - b.page || b.y - a.y || a.x - b.x);
  const lines: Line[] = [];
  for (const p of items) {
    const last = lines[lines.length - 1];
    if (last && last.page === p.page && Math.abs(last.y - p.y) <= 2.5) last.pieces.push(p);
    else lines.push({ y: p.y, page: p.page, pieces: [p] });
  }
  for (const l of lines) l.pieces.sort((a, b) => a.x - b.x);
  return lines;
}

const HEAD = /^(date|txn date|tran date|transaction date|value (date|dt)|narration|description|particulars|remarks|transaction (details|remarks)|chq|cheque|ref|debit|credit|dr|cr|withdrawal|deposit|balance|amount|closing balance)/i;

// Header-like text pieces on a line, merged when they nearly touch ("Withdrawal" + "Amt.").
function cellsOf(line: Line, gap: number): { s: string; x: number; x2: number }[] {
  const out: { s: string; x: number; x2: number }[] = [];
  for (const p of line.pieces) {
    const l = out[out.length - 1];
    if (l && p.x - l.x2 < gap) { l.s += (p.x - l.x2 > 1 ? " " : "") + p.s.trim(); l.x2 = Math.max(l.x2, p.x2); }
    else out.push({ s: p.s.trim(), x: p.x, x2: p.x2 });
  }
  return out;
}

// Column edges (x positions between columns) from the header line, else from a typical data line.
export function guessEdges(lines: Line[]): number[] {
  let best = null as ReturnType<typeof cellsOf> | null;
  for (const l of lines.slice(0, 400)) {
    const cs = cellsOf(l, 6);
    const hits = cs.filter((c) => HEAD.test(c.s)).length;
    if (hits >= 3 && cs.length >= 4 && (!best || cs.length > best.length)) { best = cs; break; }
  }
  if (!best) {
    for (const l of lines.slice(0, 600)) {
      const cs = cellsOf(l, 6);
      if (cs.length >= 4 && parseDate(cs[0].s)) { if (!best || cs.length > best.length) best = cs; }
    }
  }
  if (!best) return [];
  const edges: number[] = [];
  for (let i = 0; i + 1 < best.length; i++) edges.push(Math.round(((best[i].x2 + best[i + 1].x) / 2) * 10) / 10);
  return edges;
}

// Lines to rows of cells using the edges. A piece goes to the column its middle falls in.
export function linesToRows(lines: Line[], edges: number[]): string[][] {
  const e = [...edges].sort((a, b) => a - b);
  const cols = e.length + 1;
  const rows: string[][] = [];
  for (const l of lines) {
    const row: string[] = Array.from({ length: cols }, () => "");
    for (const p of l.pieces) {
      const mid = (p.x + p.x2) / 2;
      let c = 0;
      while (c < e.length && mid > e[c]) c++;
      row[c] = row[c] ? `${row[c]} ${p.s.trim()}` : p.s.trim();
    }
    rows.push(row);
  }
  return rows;
}

export function pdfRows(pieces: Piece[], edges?: number[]): { rows: string[][]; edges: number[]; lines: Line[] } {
  if (pieces.filter((p) => p.s.trim()).length < 20) throw new Error("This PDF has no readable text (it is probably a scan). Download the CSV or Excel statement from net banking instead.");
  const lines = toLines(pieces);
  const used = edges ?? guessEdges(lines);
  if (!used.length) throw new Error("The table in this PDF could not be found. Set the column edges by hand, or use the CSV or Excel statement.");
  return { rows: linesToRows(lines, used), edges: used, lines };
}
