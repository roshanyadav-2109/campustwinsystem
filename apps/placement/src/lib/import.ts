// Reads pasted or uploaded spreadsheet text (commas or tabs) into rows for plc.import_students_sheet / plc.import_students.
const HEADERS: Record<string, string> = {
  roll: "roll_number", "roll number": "roll_number", "roll no": "roll_number", "roll no.": "roll_number", "enrolment number": "roll_number",
  "enrollment number": "roll_number", "registration number": "roll_number", "reg no": "roll_number",
  name: "full_name", "full name": "full_name", "student name": "full_name",
  email: "email", "e-mail": "email", "email id": "email", phone: "phone", mobile: "phone", "mobile number": "phone",
  dob: "dob", "date of birth": "dob", gender: "gender",
  campus: "campus", department: "department", dept: "department", programme: "programme", program: "programme", course: "programme", degree: "programme",
  branch: "branch", specialisation: "branch", specialization: "branch", stream: "branch",
  batch: "batch_year", "batch year": "batch_year", "passing year": "batch_year", "year of passing": "batch_year",
  "10th": "tenth_pct", "10th %": "tenth_pct", "class 10": "tenth_pct", tenth: "tenth_pct", "ssc %": "tenth_pct",
  "12th": "twelfth_pct", "12th %": "twelfth_pct", "class 12": "twelfth_pct", twelfth: "twelfth_pct", "hsc %": "twelfth_pct",
  diploma: "diploma_pct", "diploma %": "diploma_pct", "graduation %": "ug_pct", "ug %": "ug_pct",
  cgpa: "cgpa", "active backlogs": "active_backlogs", backlogs: "active_backlogs", "backlog history": "history_backlogs",
  "history backlogs": "history_backlogs", "gap months": "gap_months", "gap (months)": "gap_months", gap: "gap_months",
  "source ref": "source_ref", source_ref: "source_ref",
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

// Day-first dates (31/07/2004, 31-07-2004) become 2004-07-31; ISO dates pass through.
function isoDate(v: string): string {
  const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(v);
  return m ? `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}` : v;
}

export type ImportRows = { rows: Record<string, string>[]; error?: string; columns: string[] };
export function toRows(text: string, needSourceRef: boolean): ImportRows {
  const sheet = parseSheet(text);
  if (sheet.length < 2) return { rows: [], columns: [], error: "Paste a header row and at least one student." };
  const cols = sheet[0].map((h) => HEADERS[h.toLowerCase().trim()] ?? "");
  if (!cols.includes("full_name") || !cols.includes("roll_number")) return { rows: [], columns: [], error: "The first row must name the columns, including Name and Roll number." };
  if (needSourceRef && !cols.includes("source_ref")) return { rows: [], columns: [], error: "A list from another product needs a Source ref column." };
  if (sheet.length > 5001) return { rows: [], columns: [], error: "Import up to 5,000 rows at a time." };
  const rows = sheet.slice(1).map((r) => {
    const o: Record<string, string> = {};
    cols.forEach((c, i) => { if (c && r[i]) o[c] = c === "dob" ? isoDate(r[i]) : c.endsWith("_pct") || c === "cgpa" ? r[i].replace(/%$/, "").trim() : r[i]; });
    return o;
  });
  return { rows, columns: [...new Set(cols.filter(Boolean))] };
}

export const TEMPLATE =
  "Roll number,Name,Email,Phone,Date of birth,Gender,Campus,Department,Programme,Branch,Batch,10th %,12th %,Diploma %,Graduation %,CGPA,Active backlogs,Backlog history,Gap months\n" +
  "21CS042,Riya Shah,riya.shah@example.edu,9876543210,2003-07-31,female,Main campus,Computer Science,B.Tech,Computer Science,2025,91.2,88.4,,,8.45,0,1,0\n";
