// Reference numbers: PREFIX-YY-NNNNNNC, the last digit a Luhn check over the sequence digits. Same rules as desk.ref_normalize.
function luhn(p: string): number {
  let s = 0, dbl = true;
  for (let i = p.length - 1; i >= 0; i--) {
    let d = Number(p[i]);
    if (dbl) { d *= 2; if (d > 9) d -= 9; }
    s += d; dbl = !dbl;
  }
  return (10 - (s % 10)) % 10;
}
/** Canonical reference for what a person typed (any case, with or without dashes or spaces), or null when it cannot be one of ours. */
export function normalizeRef(input: string | null | undefined): string | null {
  const s = (input ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const m = /^([A-Z]{2,6})([0-9]{2})([0-9]{6,12})([0-9])$/.exec(s);
  if (!m || luhn(m[3]) !== Number(m[4])) return null;
  return `${m[1]}-${m[2]}-${m[3]}${m[4]}`;
}
