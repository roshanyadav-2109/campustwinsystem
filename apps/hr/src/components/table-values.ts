// Reading what a table cell says, so a column can be sorted and filtered (table-tools.tsx). No page needed: see scripts/test-table-values.mjs.
export type Kind = "number" | "date" | "text";
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const EMPTY = /^(|-|–|—|n\/a|nil|none)$/i;
export const isBlank = (v: string) => EMPTY.test(v.trim());

/** "₹1,20,500", "45%", "164/180", "(500)", "12 days" as a number; null when the words are not a figure */
export function toNumber(v: string): number | null {
  const s = v.trim();
  const m = /^(\(?)([-−+]?)\s*(?:₹|rs\.?|inr|\$|€|£)?\s*([-−]?)((?:\d[\d,]*)(?:\.\d+)?|\.\d+)\s*(%|\/\s*\d[\d,.]*|days?|hours?|hrs?|h|min|mins|years?|yrs?|months?|credits?|marks?|kg|km|l|cr|lakh)?\s*(\)?)$/i.exec(s);
  if (!m || (m[1] === "(") !== (m[6] === ")")) return null;
  const n = Number(m[4].replace(/,/g, "")) * (/^cr$/i.test(m[5] ?? "") ? 1e7 : /^(l|lakh)$/i.test(m[5] ?? "") ? 1e5 : 1);
  if (!Number.isFinite(n)) return null;
  return m[1] || m[2] === "-" || m[2] === "−" || m[3] ? -n : n;
}

const day = (y: number, m: number, d: number) => {
  const t = Date.UTC(y, m, d), x = new Date(t);
  return x.getUTCMonth() === m && x.getUTCDate() === d ? t : null;
};
/** "5 Dec 2026", "Mon, 5 Dec", "05/12/2026", "2026-12-05", with or without a time; days without a year count as this year */
export function toDate(v: string, year = new Date().getFullYear()): number | null {
  const s = v.trim().toLowerCase().replace(/^(mon|tue|wed|thu|fri|sat|sun)[a-z]*,?\s+/, "");
  const time = (rest: string) => {
    if (!rest.trim()) return 0;
    const t = /^[\s,]*(?:at\s+)?(\d{1,2}):(\d{2})(?::\d{2})?\s*(am|pm)?$/.exec(rest.trim());
    if (!t) return null;
    const h = t[3] ? (Number(t[1]) % 12) + (t[3] === "pm" ? 12 : 0) : Number(t[1]);
    return (h * 60 + Number(t[2])) * 60000;
  };
  const make = (y: number, m: number, d: number, rest: string) => { const a = day(y, m, d), b = time(rest); return a === null || b === null ? null : a + b; };
  let m = /^(\d{4})-(\d{2})-(\d{2})(?:t|\b)(.*)$/.exec(s);
  if (m) return make(+m[1], +m[2] - 1, +m[3], m[4]);
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(.*)$/.exec(s);
  if (m) return make(+m[3], +m[2] - 1, +m[1], m[4]);
  m = /^(\d{1,2})(?:st|nd|rd|th)?[\s-]+([a-z]{3,9})\.?(?:[\s,-]+(\d{4})(?!:))?(.*)$/.exec(s);
  if (m) { const k = MONTHS.indexOf(m[2].slice(0, 3)); return k < 0 ? null : make(m[3] ? +m[3] : year, k, +m[1], m[4]); }
  return null;
}

/** what a column holds: nearly every filled cell must agree, or it is treated as words */
export function kindOf(values: string[]): Kind {
  const filled = values.filter((v) => !isBlank(v));
  if (!filled.length) return "text";
  if (filled.every((v) => toNumber(v) !== null)) return "number";
  if (filled.every((v) => toDate(v) !== null)) return "date";
  return "text";
}

/** order of two cells; empty ones always go last, whichever way the column is sorted */
export function compare(a: string, b: string, kind: Kind, dir: 1 | -1): number {
  const x = isBlank(a), y = isBlank(b);
  if (x || y) return x === y ? 0 : x ? 1 : -1;
  if (kind === "text") return a.localeCompare(b, "en", { numeric: true, sensitivity: "base" }) * dir;
  const f = kind === "number" ? toNumber : (v: string) => toDate(v);
  return (f(a)! - f(b)!) * dir;
}

export type Rule = { values?: string[]; from?: string; to?: string };
export const hasRule = (r?: Rule) => !!r && (!!r.values?.length || !!r.from || !!r.to);
/** does this cell pass the column's filter */
export function passes(v: string, rule: Rule | undefined, kind: Kind): boolean {
  if (!hasRule(rule)) return true;
  if (rule!.values?.length && !rule!.values.includes(v)) return false;
  if (rule!.from || rule!.to) {
    if (kind === "text" || isBlank(v)) return false;
    const n = kind === "number" ? toNumber(v)! : toDate(v)!;
    const edge = (s: string) => kind === "number" ? Number(s) : Date.parse(`${s}T00:00:00Z`);
    if (rule!.from && n < edge(rule!.from)) return false;
    // the last day counts in full
    if (rule!.to && n > edge(rule!.to) + (kind === "date" ? 86399999 : 0)) return false;
  }
  return true;
}
