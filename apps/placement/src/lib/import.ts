// The fields a student list and a question list can fill, and what one row of a file becomes for plc.import_keep and
// plc.question_keep (1156). Only types are imported, so scripts/test-product-import-columns.mjs can load it.
import type { Field, Split } from "./columns";

type F = Field & { max?: number };
const STUDENT: F[] = [
  { key: "roll_number", label: "Roll number", required: true, aliases: ["roll", "roll no", "enrolment number", "enrollment number", "registration number", "reg no"] },
  { key: "full_name", label: "Name", required: true, aliases: ["full name", "student name"] },
  { key: "email", label: "Email", aliases: ["e-mail", "email id"] },
  { key: "phone", label: "Phone", aliases: ["mobile", "mobile number", "phone number"], max: 20 },
  { key: "dob", label: "Date of birth", aliases: ["dob"] },
  { key: "gender", label: "Gender" },
  { key: "campus", label: "Campus", max: 80 },
  { key: "department", label: "Department", aliases: ["dept"], max: 120 },
  { key: "programme", label: "Programme", aliases: ["program", "course", "degree"], max: 120 },
  { key: "branch", label: "Branch", aliases: ["specialisation", "specialization", "stream"], max: 120 },
  { key: "batch_year", label: "Batch", aliases: ["batch year", "passing year", "year of passing"] },
  { key: "tenth_pct", label: "10th %", aliases: ["10th", "class 10", "tenth", "ssc %"] },
  { key: "twelfth_pct", label: "12th %", aliases: ["12th", "class 12", "twelfth", "hsc %"] },
  { key: "diploma_pct", label: "Diploma %", aliases: ["diploma"] },
  { key: "ug_pct", label: "Graduation %", aliases: ["ug %"] },
  { key: "cgpa", label: "CGPA" },
  { key: "active_backlogs", label: "Active backlogs", aliases: ["backlogs"] },
  { key: "history_backlogs", label: "Backlog history", aliases: ["history backlogs"] },
  { key: "gap_months", label: "Gap months", aliases: ["gap (months)", "gap"] },
];
const SOURCE: Field = { key: "source_ref", label: "Source ref", required: true };
/** A list from another product also needs that product's id of each student, so repeating it changes nothing. */
export const fieldsFor = (fromProduct: boolean): Field[] => (fromProduct ? [...STUDENT, SOURCE] : STUDENT);

export type ImportRow = { line: number; raw: string[]; v: Record<string, unknown>; extras: { heading: string; value: string }[] };

// Day-first dates (31/07/2004) and Excel's day numbers become 2004-07-31; ISO dates pass through.
function isoDate(v: string): string {
  const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(v);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return /^\d{5}$/.test(v) ? new Date((Number(v) - 25569) * 86_400_000).toISOString().slice(0, 10) : v;
}
const GENDER: Record<string, string> = { f: "female", female: "female", m: "male", male: "male", other: "other", undisclosed: "undisclosed" };

/** Marks that are wrong still leave the row out, with the reason. A contact or personal value the record cannot hold is
 *  kept under its own heading instead. */
export function rowFor(s: Split): ImportRow {
  const v: Record<string, string> = { ...s.v };
  const extras = [...s.extras];
  const keep = (key: string) => extras.push({ heading: s.from[key], value: s.v[key] });
  for (const k of Object.keys(v)) if (k.endsWith("_pct") || k === "cgpa") v[k] = v[k].replace(/%$/, "").trim();
  if (v.dob) v.dob = isoDate(v.dob);
  if (v.gender) { const g = GENDER[v.gender.toLowerCase()]; if (g) v.gender = g; else { keep("gender"); delete v.gender; } }
  if (v.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v.email)) { keep("email"); delete v.email; }
  if (v.phone && v.phone.length > 20) { keep("phone"); delete v.phone; }
  for (const f of STUDENT) if (f.key !== "phone" && f.max && v[f.key] && v[f.key].length > f.max) keep(f.key);
  return { line: s.line, raw: s.raw, v, extras };
}

export const QUESTION_FIELDS: Field[] = [
  { key: "topic", label: "Topic", required: true },
  { key: "body", label: "Question", required: true },
  { key: "kind", label: "Type", aliases: ["kind"] },
  ...[1, 2, 3, 4, 5, 6].map((i) => ({ key: `option${i}`, label: `Option ${i}` })),
  { key: "answer", label: "Answer" },
  { key: "tolerance", label: "Tolerance" },
  { key: "marks", label: "Marks" },
  { key: "difficulty", label: "Difficulty" },
  { key: "explanation", label: "Explanation" },
];
export function questionRow(s: Split): ImportRow {
  const v = s.v;
  const extras = [...s.extras];
  const kind = (v.kind ?? "").toLowerCase() || "single";
  const a = v.answer ?? "";
  const answer = kind === "numeric" ? { value: Number(a), tolerance: Number(v.tolerance) || 0 }
    : kind === "true_false" ? [/^f/i.test(a) ? 1 : 0]
    : a.split(/[;|]/).map((x) => Number(x.trim()) - 1).filter((n) => Number.isInteger(n) && n >= 0);
  if ((v.explanation ?? "").length > 2000) extras.push({ heading: s.from.explanation, value: v.explanation });
  const options = [1, 2, 3, 4, 5, 6].map((i) => v[`option${i}`] ?? "").filter(Boolean);
  return { line: s.line, raw: s.raw, extras, v: { topic: v.topic, kind, body: v.body, options, answer, marks: v.marks, difficulty: (v.difficulty ?? "").toLowerCase(), explanation: (v.explanation ?? "").slice(0, 2000) } };
}

export function parseSheet(text: string): string[][] {
  const clean = text.replace(/^﻿/, "");
  const first = clean.split("\n")[0] ?? "";
  const sep = first.includes("\t") ? "\t" : ",";
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const c = clean[i];
    if (quoted) {
      if (c === '"' && clean[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === sep) { row.push(cell.trim()); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && clean[i + 1] === "\n") i++;
      row.push(cell.trim()); cell = "";
      if (row.some((x) => x)) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell.trim());
  if (row.some((x) => x)) rows.push(row);
  return rows;
}

export const TEMPLATE =
  "Roll number,Name,Email,Phone,Date of birth,Gender,Campus,Department,Programme,Branch,Batch,10th %,12th %,Diploma %,Graduation %,CGPA,Active backlogs,Backlog history,Gap months\n" +
  "21CS042,Riya Shah,riya.shah@example.edu,9876543210,2003-07-31,female,Main campus,Computer Science,B.Tech,Computer Science,2025,91.2,88.4,,,8.45,0,1,0\n";
