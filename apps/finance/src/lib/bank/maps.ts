// Bank statement column maps. A statement is rows of cells; the header row is found by column names (bank exports often have
// account details above it), columns are matched by name patterns, and the person can override every column before importing.
// The per-bank notes describe the common export; NONE of this is bank-approved: the preview is shown before anything is saved.
// No imports: loaded in the browser and by the node test.

export type Field = "date" | "value" | "desc" | "ref" | "debit" | "credit" | "amount" | "drcr" | "balance";
export type Mapping = Partial<Record<Field, number>>;
export type OutRow = { d: string; v?: string; t: string; r?: string; dr: number; cr: number; b?: number };

export const FIELD_LABEL: Record<Field, string> = {
  date: "Transaction date", value: "Value date", desc: "Description", ref: "Cheque / reference no.", debit: "Withdrawal (debit)",
  credit: "Deposit (credit)", amount: "Amount (one column)", drcr: "Dr / Cr marker", balance: "Balance",
};

// What each bank's export usually looks like (documentation for the person; detection works from the column names).
export const BANKS: { id: string; label: string; note: string }[] = [
  { id: "generic", label: "Any bank (detect columns)", note: "Finds the header row and columns by name; check the preview." },
  { id: "hdfc", label: "HDFC Bank", note: "Date, Narration, Chq./Ref.No., Value Dt, Withdrawal Amt., Deposit Amt., Closing Balance. Dates dd/mm/yy." },
  { id: "icici", label: "ICICI Bank", note: "S No., Value Date, Transaction Date, Cheque Number, Transaction Remarks, Withdrawal Amount, Deposit Amount, Balance." },
  { id: "sbi", label: "State Bank of India", note: "Account details above the table; Txn Date, Value Date, Description, Ref No./Cheque No., Debit, Credit, Balance." },
  { id: "axis", label: "Axis Bank", note: "SRL NO, Tran Date, CHQNO, PARTICULARS, DR, CR, BAL." },
  { id: "kotak", label: "Kotak Mahindra Bank", note: "Transaction Date, Value Date, Description, Chq/Ref No., Amount with a Dr/Cr column, Balance." },
  { id: "yes", label: "YES Bank", note: "Transaction Date, Value Date, Description, Reference no., Withdrawals, Deposits, Running Balance." },
  { id: "pnb", label: "Punjab National Bank", note: "Txn Date, Cheque No., Description, Dr Amount, Cr Amount, Balance." },
  { id: "bob", label: "Bank of Baroda", note: "Transaction Date, Value Date, Narration, Cheque No., Debit, Credit, Balance." },
  { id: "canara", label: "Canara Bank", note: "Txn Date, Value Date, Cheque No., Description, Debit, Credit, Balance." },
  { id: "idfc", label: "IDFC FIRST Bank", note: "Transaction Date, Value Date, Particulars, Cheque No., Debit, Credit, Balance." },
  { id: "indusind", label: "IndusInd Bank", note: "Date, Particulars, Chq./Ref. No., Withdrawal, Deposit, Balance." },
];

const PATTERNS: Record<Field, RegExp[]> = {
  value: [/value\s*(date|dt)/i],
  date: [/^(txn|tran|trans|transaction|posting|post)\.?\s*(date|dt)\b/i, /^date$/i, /^dt$/i, /^tran\s*date/i],
  desc: [/narration/i, /description/i, /particulars/i, /transaction\s*(details|remarks)/i, /^remarks$/i, /^details$/i],
  ref: [/chq|cheque|instrument/i, /ref(erence)?\.?\s*(no|number)?\b/i, /utr/i],
  debit: [/withdraw/i, /^debit/i, /^dr\.?(\s*amount)?$/i, /debit\s*amount/i, /paid\s*out/i, /^dr\b/i],
  credit: [/deposit/i, /^credit/i, /^cr\.?(\s*amount)?$/i, /credit\s*amount/i, /paid\s*in/i, /^cr\b/i],
  drcr: [/^dr\s*\/\s*cr$/i, /^cr\s*\/\s*dr$/i, /^(debit|credit)\s*\/\s*(debit|credit)$/i, /^dr\s*cr$/i, /^type$/i],
  amount: [/^amount/i, /^txn\s*amount/i, /^transaction\s*amount/i],
  balance: [/balance/i, /^bal\.?$/i],
};

const norm = (s: string) => s.replace(/\s+/g, " ").trim();

// Which column (by index) matches which field, for one candidate header row.
export function mapHeader(cells: string[]): Mapping {
  const m: Mapping = {};
  const used = new Set<number>();
  const order: Field[] = ["value", "balance", "drcr", "date", "debit", "credit", "ref", "desc", "amount"];
  for (const f of order) {
    for (const re of PATTERNS[f]) {
      const i = cells.findIndex((c, ix) => !used.has(ix) && c !== "" && re.test(norm(c)));
      if (i >= 0) { m[f] = i; used.add(i); break; }
    }
  }
  return m;
}

const hasMoney = (m: Mapping) => (m.debit != null && m.credit != null) || m.amount != null;

// The header row: the first row (within 60) that has a date column and a way to read amounts.
export function detectHeader(rows: string[][]): { row: number; mapping: Mapping } | null {
  for (let i = 0; i < Math.min(rows.length, 60); i++) {
    const m = mapHeader(rows[i]);
    if (m.date != null && hasMoney(m)) return { row: i, mapping: m };
  }
  return null;
}

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const iso = (y: number, m: number, d: number) => {
  if (y < 100) y += 2000;
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 2000 || y > 2100) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) return null;
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
};

// dd/mm/yyyy, dd-mm-yy, dd Mon yyyy, dd-Mon-yy, yyyy-mm-dd, or an Excel serial number. Indian day-first order.
export function parseDate(raw: string): string | null {
  const s = norm(raw ?? "");
  if (!s) return null;
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T].*)?$/.exec(s);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = /^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{2,4})(?:[ T,].*)?$/.exec(s);
  if (m) return iso(+m[3], +m[2], +m[1]);
  m = /^(\d{1,2})[-/. ]([A-Za-z]{3,9})[-/. ,]+(\d{2,4})(?:[ T,].*)?$/.exec(s);
  if (m) { const mo = MONTHS[m[2].slice(0, 3).toLowerCase()]; return mo ? iso(+m[3], mo, +m[1]) : null; }
  if (/^\d{5}(\.\d+)?$/.test(s)) {
    const n = Math.floor(Number(s));
    if (n > 36526 && n < 73050) { const dt = new Date(Date.UTC(1899, 11, 30) + n * 86400000); return iso(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate()); }
  }
  return null;
}

// "1,23,456.78", "Rs 500", "(250.00)", "1,000.00 Dr": the number, and a sign taken from brackets, a leading minus or a Dr / Cr suffix.
export function parseAmount(raw: string): { n: number; side?: "dr" | "cr" } | null {
  let s = norm(raw ?? "").replace(/₹|rs\.?|inr/gi, "").replace(/,/g, "").trim();
  if (!s || s === "-") return null;
  let side: "dr" | "cr" | undefined;
  const suf = /\s*(dr|cr)\.?$/i.exec(s);
  if (suf) { side = suf[1].toLowerCase() as "dr" | "cr"; s = s.slice(0, suf.index).trim(); }
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  if (s.startsWith("-")) { neg = !neg; s = s.slice(1); }
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const n = Math.round(Number(s) * 100) / 100;
  if (!Number.isFinite(n)) return null;
  return { n: neg ? -n : n, side };
}

export type Built = { rows: OutRow[]; skipped: number; reversed: boolean; problems: string[] };

// Mapped rows to the shape the database takes: oldest first (a newest-first file is turned around), one of debit / credit per row.
export function buildRows(all: string[][], headerRow: number, m: Mapping): Built {
  const out: OutRow[] = [];
  let skipped = 0;
  const problems: string[] = [];
  for (let i = headerRow + 1; i < all.length; i++) {
    const c = all[i];
    const d = m.date != null ? parseDate(c[m.date] ?? "") : null;
    if (!d) { skipped++; continue; }                      // blank, total or footer lines
    let dr = 0, cr = 0;
    if (m.debit != null && m.credit != null) {
      dr = Math.abs(parseAmount(c[m.debit] ?? "")?.n ?? 0);
      cr = Math.abs(parseAmount(c[m.credit] ?? "")?.n ?? 0);
    } else if (m.amount != null) {
      const a = parseAmount(c[m.amount] ?? "");
      if (a) {
        const marker = (m.drcr != null ? c[m.drcr] ?? "" : "").toLowerCase();
        const side = a.side ?? (/^(cr|credit|c)\b/.test(marker) ? "cr" : /^(dr|debit|d)\b/.test(marker) ? "dr" : undefined);
        if (side === "cr") cr = Math.abs(a.n); else if (side === "dr") dr = Math.abs(a.n); else if (a.n < 0) dr = -a.n; else cr = a.n;
      }
    }
    if ((dr > 0) === (cr > 0)) { skipped++; if (dr > 0 && cr > 0) problems.push(`Row ${i + 1}: both debit and credit`); continue; }
    const bal = m.balance != null ? parseAmount(c[m.balance] ?? "") : null;
    out.push({
      d, v: (m.value != null ? parseDate(c[m.value] ?? "") : null) ?? undefined, t: norm(c[m.desc ?? -1] ?? "").slice(0, 400),
      r: m.ref != null ? norm(c[m.ref] ?? "").slice(0, 80) || undefined : undefined, dr, cr,
      b: bal ? (bal.side === "dr" ? -bal.n : bal.n) : undefined,
    });
  }
  let reversed = false;
  if (out.length > 1 && out[0].d > out[out.length - 1].d) { out.reverse(); reversed = true; }
  return { rows: out, skipped, reversed, problems: problems.slice(0, 5) };
}
