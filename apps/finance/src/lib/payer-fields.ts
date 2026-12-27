// The student import of Finance: the fields, the headings that fill them, and one row ready for the database.
// Only erasable TypeScript here, so scripts/test-product-import-columns.mjs can run it.
import type { Field, Split } from "./columns";

export const PAYER_FIELDS: Field[] = [
  { key: "admission_no", label: "Admission number", required: true, aliases: ["admission number", "admission", "adm no", "roll no"] },
  { key: "name", label: "Name", required: true, aliases: ["student name", "payer name"] },
  { key: "class_key", label: "Class or course", aliases: ["class", "course", "programme", "program"] },
  { key: "section", label: "Section" },
  { key: "category", label: "Category" },
  { key: "guardian_name", label: "Guardian", aliases: ["guardian name", "parent"] },
  { key: "phone", label: "Phone", aliases: ["mobile"] },
  { key: "email", label: "Email" },
];

/** A phone or email that cannot be saved as one is kept as a detail, so it is not lost and does not stop the student. */
export function payerRow(r: Split) {
  const v = { ...r.v }, extras = [...r.extras];
  const bad = (key: string, is: boolean) => { if (v[key] && is) { extras.push({ heading: r.from[key], value: v[key] }); delete v[key]; } };
  bad("phone", (v.phone ?? "").length > 20);
  bad("email", !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v.email ?? ""));
  return {
    line: r.line, raw: r.raw, extras,
    admission_no: v.admission_no ?? "", name: v.name ?? "", class_key: v.class_key ?? "", section: v.section ?? "",
    category: v.category ?? "", guardian_name: v.guardian_name ?? "", phone: v.phone ?? "", email: v.email ?? "",
  };
}
