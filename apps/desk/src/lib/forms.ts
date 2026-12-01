// Request forms: the fields as the portal and the agent screens render them, and reading answers from a posted form.
export type Field = {
  key: string; label: string; kind: "text" | "longtext" | "select" | "multiselect" | "date" | "number" | "file" | "student_ref";
  required: boolean; options: string[]; show_if: { key: string; eq?: string; in?: string[] } | null; help: string | null;
};
export type TypeSpec = {
  id: number; name: string; kind: string; description: string | null; audience: string; anonymous_allowed: boolean; allow_media: boolean; confidential: boolean; fields: Field[];
};

export function isVisible(f: Field, answers: Record<string, unknown>): boolean {
  const s = f.show_if;
  if (!s || !s.key) return true;
  const v = String(answers[s.key] ?? "");
  if (s.eq !== undefined) return v === s.eq;
  if (s.in) return s.in.includes(v);
  return true;
}

// Inputs are named a_<key>; a multiselect posts several values.
export function readAnswers(f: FormData, fields: Field[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const fld of fields) {
    if (fld.kind === "file") continue;
    if (fld.kind === "multiselect") { const v = f.getAll(`a_${fld.key}`).map(String).filter(Boolean); if (v.length) out[fld.key] = v; continue; }
    const v = String(f.get(`a_${fld.key}`) ?? "").trim();
    if (v) out[fld.key] = v;
  }
  return out;
}
