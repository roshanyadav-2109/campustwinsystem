// "Show this question only if ..." (1054). The same rules as the database (adm._cond_ok, adm._form_answers): used by the portal to show and
// hide questions as the applicant types; the database checks again when the form is saved or sent.
export type Cond = { key: string; op: "eq" | "neq" | "in" | "not_in" | "gt" | "lt" | "filled" | "empty"; value?: string };
export const OPS: [Cond["op"], string][] = [
  ["eq", "is"], ["neq", "is not"], ["in", "is one of (commas)"], ["not_in", "is not one of (commas)"], ["gt", "is more than"], ["lt", "is less than"],
  ["filled", "is filled in"], ["empty", "is empty"],
];
export const STANDARD_KEYS: [string, string][] = [
  ["programme", "Programme (code of the first choice)"], ["category", "Category (general, obc, sc, st, ews)"], ["gender", "Gender (female, male, other)"],
  ["pwd", "Disability (yes, no)"], ["domicile_state", "Home state"], ["last_exam_pct", "Marks %"], ["last_exam", "Last exam"], ["entrance_exam", "Entrance exam"],
  ["wants_hostel", "Wants hostel (yes, no)"],
];
const num = (s: string) => /^-?\d+(\.\d+)?$/.test(s);

export function condOk(c: Cond | null | undefined, ctx: Record<string, string>): boolean {
  if (!c || !c.key) return true;
  const x = (ctx[c.key] ?? "").trim().toLowerCase(), y = (c.value ?? "").trim().toLowerCase();
  const list = y.split(",").map((z) => z.trim());
  switch (c.op) {
    case "eq": return x === y;
    case "neq": return x !== y;
    case "in": return list.includes(x);
    case "not_in": return x !== "" && !list.includes(x);
    case "gt": return num(x) && num(y) && Number(x) > Number(y);
    case "lt": return num(x) && num(y) && Number(x) < Number(y);
    case "filled": return x !== "";
    case "empty": return x === "";
    default: return true;
  }
}

type Q = { key: string; type: string; show_if?: Cond | null; required?: boolean; required_if?: Cond | null };
/** Which questions are shown and which are needed now, in form order (a section heading hides everything under it). */
export function visibility(fields: Q[], std: Record<string, string>, answers: Record<string, string>) {
  const ctx: Record<string, string> = { ...std };
  const shown = new Set<string>(), needed = new Set<string>();
  let sec = true;
  for (const q of fields) {
    if (q.type === "section") { sec = condOk(q.show_if, ctx); if (sec) shown.add(q.key); continue; }
    if (!(sec && condOk(q.show_if, ctx))) continue;
    shown.add(q.key);
    const v = (answers[q.key] ?? "").trim();
    if (v) ctx[q.key] = v;
    if (q.required || (q.required_if && condOk(q.required_if, ctx))) needed.add(q.key);
  }
  return { shown, needed, ctx };
}
