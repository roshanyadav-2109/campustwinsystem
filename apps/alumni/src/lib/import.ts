// The fields an alumni list can fill, and what one row of a file becomes for alum.import_keep (1155). Only types are
// imported, so scripts/test-product-import-columns.mjs can load it.
import type { Field, Split } from "./columns";

const FIELDS: (Field & { max?: number })[] = [
  { key: "full_name", label: "Name", required: true, aliases: ["full name", "alumni name", "student name"], max: 150 },
  { key: "email", label: "Email", aliases: ["e-mail", "email id", "email address"] },
  { key: "batch_year", label: "Batch", aliases: ["year", "batch year", "passing year", "year of passing"] },
  { key: "programme", label: "Course", aliases: ["programme", "program"], max: 120 },
  { key: "roll_number", label: "Roll number", aliases: ["roll", "roll no"], max: 40 },
  { key: "company", label: "Company", aliases: ["employer"], max: 120 },
  { key: "job_title", label: "Job title", aliases: ["designation"], max: 120 },
  { key: "city", label: "City", max: 80 },
  { key: "country", label: "Country", max: 60 },
  { key: "phone", label: "Phone", aliases: ["mobile", "mobile number", "phone number"], max: 20 },
  { key: "campus", label: "Campus", max: 80 },
];
const SOURCE: Field = { key: "source_ref", label: "Source ref", required: true, aliases: ["ref", "id"] };
/** A list from another product also needs that product's id of each person, so repeating it changes nothing. */
export const fieldsFor = (fromProduct: boolean): Field[] => (fromProduct ? [...FIELDS, SOURCE] : FIELDS);

export type ImportRow = { line: number; raw: string[]; v: Record<string, string>; extras: { heading: string; value: string }[] };
/** A value the field cannot hold (not a year, not an email, too long) is also kept under its own heading. */
export function rowFor(s: Split): ImportRow {
  const v = { ...s.v };
  const extras = [...s.extras];
  const keep = (key: string) => extras.push({ heading: s.from[key], value: s.v[key] });
  const year = Number(v.batch_year);
  if (v.batch_year && !(/^\d{4}$/.test(v.batch_year) && year >= 1900 && year <= 2100)) { keep("batch_year"); delete v.batch_year; }
  if (v.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v.email)) { keep("email"); delete v.email; }
  for (const f of FIELDS) if (f.max && v[f.key] && v[f.key].length > f.max) keep(f.key);
  return { line: s.line, raw: s.raw, v, extras };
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

export const TEMPLATE = "Name,Email,Batch,Course,Roll number,Company,Job title,City,Country,Phone,Campus\nRiya Shah,riya@example.com,2018,B.Com,B18-042,Deloitte,Analyst,Pune,India,,Main campus\n";
