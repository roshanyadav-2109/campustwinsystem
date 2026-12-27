// What one row of a file becomes for Operations: the values the existing import takes, and the columns to keep (1157).
// Only types are imported, so scripts/test-product-import-columns.mjs can load it.
import type { Split } from "./columns";

export type SheetColumn = {
  key: string; head: string; aliases?: string[]; required?: boolean; sample: string;
  /** Longest the record holds; a longer value is also kept under its own heading. */
  max?: number;
  /** A value that does not look like this cannot go into the field: it is kept under its own heading instead. */
  ok?: RegExp;
  /** A value that does not look like this is used, and also kept as it was. */
  whole?: RegExp;
  lower?: boolean;
};
export type SheetRow = { line: number; raw: string[]; v: Record<string, string>; extras: { heading: string; value: string }[] };

export const fieldsOf = (columns: SheetColumn[]) => columns.map((c) => ({ key: c.key, label: c.head, required: c.required, aliases: c.aliases }));

export function sheetRow(columns: SheetColumn[], s: Split): SheetRow {
  const v = { ...s.v };
  const extras = [...s.extras];
  for (const c of columns) {
    let x = v[c.key];
    if (!x) continue;
    if (c.lower) x = v[c.key] = x.toLowerCase();
    const bad = c.ok && !c.ok.test(x);
    if (bad || (c.max && x.length > c.max) || (c.whole && !c.whole.test(x))) extras.push({ heading: s.from[c.key], value: s.v[c.key] });
    if (bad) delete v[c.key];
  }
  return { line: s.line, raw: s.raw, v, extras };
}
