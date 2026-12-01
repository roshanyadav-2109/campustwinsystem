// One place for writing CSV safely. A text cell that starts with = + - @ tab or carriage return can
// be run as a formula by a spreadsheet, so it gets a single quote in front. Real numbers (typed as
// numbers) are written as they are; text is always escaped and quoted.
const DANGEROUS = /^[=+\-@\t\r]/;

export function csvCell(x: unknown): string {
  if (typeof x === "number") return Number.isFinite(x) ? String(x) : '""';
  let s = String(x ?? "");
  if (DANGEROUS.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

export const csvLine = (cells: unknown[]) => cells.map(csvCell).join(",");

// For CSV text that was built elsewhere (the database): read it cell by cell and escape the text
// cells that could run as a formula. Plain numbers (including negative ones) are left alone.
const PLAIN_NUMBER = /^-?\d+(\.\d+)?$/;
export function sanitizeCsv(text: string): string {
  let out = "";
  let i = 0;
  const n = text.length;
  while (i <= n) {
    let cell = "";
    let quoted = false;
    if (text[i] === '"') {
      quoted = true;
      i++;
      for (; i < n; i++) {
        if (text[i] === '"') {
          if (text[i + 1] === '"') { cell += '"'; i++; } else { i++; break; }
        } else cell += text[i];
      }
    } else {
      while (i < n && text[i] !== "," && text[i] !== "\n" && text[i] !== "\r") cell += text[i++];
    }
    if (DANGEROUS.test(cell) && !PLAIN_NUMBER.test(cell)) cell = `'${cell}`;
    const needsQuote = quoted || /[",\n\r]/.test(cell);
    out += needsQuote ? `"${cell.replace(/"/g, '""')}"` : cell;
    if (i >= n) break;
    const c = text[i];
    if (c === "\r" && text[i + 1] === "\n") { out += "\r\n"; i += 2; }
    else { out += c; i++; }
    if (i >= n) break;
  }
  return out;
}
