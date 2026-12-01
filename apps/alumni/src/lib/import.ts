// Reads pasted or uploaded spreadsheet text (commas or tabs) into rows for alum.import_members / alum.import_graduates.
const HEADERS: Record<string, string> = {
  name: "full_name", "full name": "full_name", email: "email", "e-mail": "email", batch: "batch_year", year: "batch_year", "batch year": "batch_year", "passing year": "batch_year",
  programme: "programme", program: "programme", course: "programme", roll: "roll_number", "roll number": "roll_number", "roll no": "roll_number",
  company: "company", employer: "company", "job title": "job_title", designation: "job_title", city: "city", country: "country", phone: "phone", mobile: "phone",
  campus: "campus", "source ref": "source_ref", source_ref: "source_ref", ref: "source_ref", id: "source_ref",
};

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

export type ImportRows = { rows: Record<string, string>[]; error?: string; columns: string[] };
export function toRows(text: string, graduates: boolean): ImportRows {
  const sheet = parseSheet(text);
  if (sheet.length < 2) return { rows: [], columns: [], error: "Paste a header row and at least one person." };
  const cols = sheet[0].map((h) => HEADERS[h.toLowerCase().trim()] ?? "");
  if (!cols.includes("full_name")) return { rows: [], columns: [], error: "The first row must name the columns, including Name." };
  if (graduates && !cols.includes("source_ref")) return { rows: [], columns: [], error: "Graduate lists need a Source ref column (the id in the other product)." };
  if (sheet.length > 5001) return { rows: [], columns: [], error: "Import up to 5,000 rows at a time." };
  const rows = sheet.slice(1).map((r) => { const o: Record<string, string> = {}; cols.forEach((c, i) => { if (c && r[i]) o[c] = r[i]; }); return o; });
  return { rows, columns: [...new Set(cols.filter(Boolean))] };
}

export const TEMPLATE = "Name,Email,Batch,Course,Roll number,Company,Job title,City,Country,Phone,Campus\nRiya Shah,riya@example.com,2018,B.Com,B18-042,Deloitte,Analyst,Pune,India,,Main campus\n";
