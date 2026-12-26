import { AREAS_OF_1, MAIN_OF, PHONE_ROWS } from "@/lib/phone-data";

// Phone numbers with their country (owner, 26 Dec 2026): shown with the flag and code, typed with the country chosen, and
// only as many digits as that country allows. An Indian number is kept as its plain 10 digits, as every number was before,
// because Finance, payments and SMS read it that way; any other country's is kept with its code (+971501234567).
export type Country = { iso: string; dial: string; lengths: number[] };
export const HOME = "IN";
export const COUNTRIES: Country[] = PHONE_ROWS.trim().split("\n").map((l) => { const [iso, dial, n] = l.split(" "); return { iso, dial, lengths: n.split("/").map(Number) }; });
const BY_ISO = new Map(COUNTRIES.map((c) => [c.iso, c]));
const DIALS = new Map<string, string>();
for (const c of COUNTRIES) if (!DIALS.has(c.dial)) DIALS.set(c.dial, MAIN_OF[c.dial] ?? c.iso);
export const countryOf = (iso: string) => BY_ISO.get(iso) ?? BY_ISO.get(HOME)!;

let names: Intl.DisplayNames | null = null;
export const countryName = (iso: string) => { names ??= new Intl.DisplayNames(["en"], { type: "region" }); return names.of(iso) ?? iso; };

export type Split = { iso: string; dial: string; national: string };
/** The country and the digits after its code; null when there is nothing that reads as a number. `prefer` settles a code
 *  that several countries share (+44, +7). */
export function splitPhone(raw: string | null | undefined, prefer?: string): Split | null {
  const s = (raw ?? "").trim();
  if (!s || /[a-z,;/]/i.test(s)) return null; // words or two numbers in one box: leave as written
  let d = s.replace(/\D/g, "");
  if (!d) return null;
  if (s.startsWith("+") || s.startsWith("00")) {
    if (!s.startsWith("+")) d = d.slice(2);
    for (let n = 3; n > 0; n--) {
      const dial = d.slice(0, n), iso = DIALS.get(dial);
      if (!iso) continue;
      const national = d.slice(n);
      if (prefer && countryOf(prefer).dial === dial) return { iso: prefer, dial, national };
      if (dial === "1") return { iso: Object.keys(AREAS_OF_1).find((k) => AREAS_OF_1[k].split(" ").includes(national.slice(0, 3))) ?? "US", dial, national };
      return { iso: dial === "7" && /^[67]/.test(national) ? "KZ" : iso, dial, national };
    }
    return null;
  }
  // no code: an Indian number, perhaps with a 0 or 91 in front
  if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  if (d.length === 12 && d.startsWith("91")) d = d.slice(2);
  return { iso: HOME, dial: "91", national: d };
}

const lengthWords = (l: number[]) => (l.length === 1 ? `${l[0]}` : l.length > 2 && l[l.length - 1] - l[0] === l.length - 1 ? `${l[0]} to ${l[l.length - 1]}` : `${l.slice(0, -1).join(", ")} or ${l[l.length - 1]}`);
/** What is wrong with a number, in plain words; null when it is fine or empty. */
export function phoneProblem(raw: string | null | undefined, whose = "The phone number"): string | null {
  if (!(raw ?? "").trim()) return null;
  const p = splitPhone(raw);
  if (!p) return `${whose} does not look right.`;
  const c = countryOf(p.iso);
  return c.lengths.includes(p.national.length) ? null : `${whose} should have ${lengthWords(c.lengths)} digits for ${countryName(p.iso)}.`;
}
/** A number as it is kept; null when empty. A number that cannot be read is kept as written. */
export function savedPhone(raw: string | null | undefined): string | null {
  const s = (raw ?? "").trim();
  if (!s) return null;
  const p = splitPhone(s);
  return !p ? s : p.iso === HOME ? p.national : `+${p.dial}${p.national}`;
}
const group = (iso: string, n: string) => (n.length === 10 && iso === HOME ? `${n.slice(0, 5)} ${n.slice(5)}`
  : n.length === 10 ? `${n.slice(0, 3)} ${n.slice(3, 6)} ${n.slice(6)}` : n.length > 6 ? `${n.slice(0, n.length - 7)} ${n.slice(-7, -4)} ${n.slice(-4)}`.trim() : n);
/** "+91 90000 56937"; anything that cannot be read stays as written. */
export function showPhone(raw: string | null | undefined): string {
  const p = splitPhone(raw);
  return p && countryOf(p.iso).lengths.includes(p.national.length) ? `+${p.dial} ${group(p.iso, p.national)}` : (raw ?? "").trim();
}
export const telHref = (raw: string) => { const p = splitPhone(raw); return `tel:${p ? `+${p.dial}${p.national}` : raw.replace(/[^\d+]/g, "")}`; };
