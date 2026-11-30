// Reading a punch file from the machine software: CSV, text, or Excel (.xlsx).
// Plain functions with no browser or server imports, so they can be tested alone.
// (Only erasable TypeScript syntax is used here, so Node can run this file directly.)

export const MAX_ROWS = 200000;

export function parseCsv(text: string): string[][] {
  const first = text.slice(0, 2000);
  const delim = (first.match(/\t/g)?.length ?? 0) > (first.match(/,/g)?.length ?? 0) ? "\t" : (first.match(/;/g)?.length ?? 0) > (first.match(/,/g)?.length ?? 0) ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === delim) { row.push(cell.trim()); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell.trim()); cell = "";
      if (row.some((x) => x !== "")) rows.push(row);
      row = [];
      if (rows.length > MAX_ROWS) break;
    } else cell += c;
  }
  row.push(cell.trim());
  if (row.some((x) => x !== "")) rows.push(row);
  return rows;
}

const p2 = (n: number) => String(n).padStart(2, "0");

// One Excel cell as text. read-excel-file gives dates as the date written in the sheet,
// carried in UTC fields (so no time zone shifts them); a cell with only a time comes
// back as a date in 1899 or 1900. Numbers stay numbers as text (a code, or a serial date
// that readStamp understands).
export function cellText(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) {
    if (Number.isNaN(v.getTime())) return "";
    const y = v.getUTCFullYear();
    const time = `${p2(v.getUTCHours())}:${p2(v.getUTCMinutes())}:${p2(v.getUTCSeconds())}`;
    if (y < 1950) return time;
    const day = `${String(y).padStart(4, "0")}-${p2(v.getUTCMonth() + 1)}-${p2(v.getUTCDate())}`;
    return v.getUTCHours() || v.getUTCMinutes() || v.getUTCSeconds() ? `${day} ${time}` : day;
  }
  if (typeof v === "number") return String(v);
  return String(v).trim();
}

// The rows of a sheet as text, empty rows dropped.
export function tableToRows(table: unknown[][]): string[][] {
  const out: string[][] = [];
  for (const r of table) {
    const cells = (r ?? []).map(cellText);
    if (cells.some((x) => x !== "")) out.push(cells);
    if (out.length > MAX_ROWS) break;
  }
  return out;
}

export type Order = "dmy" | "mdy" | "ymd";

// An Excel serial date (days since 30 Dec 1899), with the time as the fraction.
function fromSerial(n: number): { y: number; mo: number; d: number; h: number; mi: number; se: number } | null {
  if (!(n > 20000 && n < 80000)) return null;
  const ms = Math.round((n - 25569) * 86400) * 1000;
  const dt = new Date(ms);
  return { y: dt.getUTCFullYear(), mo: dt.getUTCMonth() + 1, d: dt.getUTCDate(), h: dt.getUTCHours(), mi: dt.getUTCMinutes(), se: dt.getUTCSeconds() };
}

export function parseStamp(dateStr: string, timeStr: string, order: Order): string | null {
  let y: number, mo: number, d: number, h = 0, mi = 0, se = 0;
  let haveTime = false;
  const ds = dateStr.trim();
  if (/^\d{5}(\.\d+)?$/.test(ds)) {
    const s = fromSerial(Number(ds));
    if (!s) return null;
    ({ y, mo, d } = s);
    if (/\./.test(ds)) { h = s.h; mi = s.mi; se = s.se; haveTime = true; }
  } else {
    const dm = /^(\d{1,4})[/.\-](\d{1,2})[/.\-](\d{1,4})/.exec(ds);
    if (!dm) return null;
    const [a, b, c] = [Number(dm[1]), Number(dm[2]), Number(dm[3])];
    if (order === "ymd" || dm[1].length === 4) { y = a; mo = b; d = c; } else if (order === "mdy") { mo = a; d = b; y = c; } else { d = a; mo = b; y = c; }
    if (y < 100) y += 2000;
  }
  const ts = timeStr.trim();
  if (/^0?\.\d+$/.test(ts)) {
    const secs = Math.round(Number(ts) * 86400);
    h = Math.floor(secs / 3600); mi = Math.floor((secs % 3600) / 60); se = secs % 60;
    haveTime = true;
  } else {
    const tm = /(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AaPp][Mm])?/.exec(ts);
    if (tm) {
      h = Number(tm[1]); mi = Number(tm[2]); se = Number(tm[3] ?? 0);
      if (tm[4]) { const pm = tm[4].toLowerCase() === "pm"; if (pm && h < 12) h += 12; if (!pm && h === 12) h = 0; }
      haveTime = true;
    }
  }
  if (!haveTime) return null;
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || se > 59) return null;
  return `${String(y).padStart(4, "0")}-${p2(mo)}-${p2(d)}T${p2(h)}:${p2(mi)}:${p2(se)}+05:30`;
}

// The punch time of one row: from separate date and time columns, or one column that has both.
export function readStamp(row: string[], stampCol: number, timeCol: number, order: Order): string | null {
  const v = (row[stampCol] ?? "").trim();
  if (timeCol >= 0) return parseStamp(v, row[timeCol] ?? "", order);
  if (/^\d{5}\.\d+$/.test(v)) return parseStamp(v, "", order);
  const m = /^(\S+)[\sT]+(.+)$/.exec(v);
  return m ? parseStamp(m[1], m[2], order) : null;
}
