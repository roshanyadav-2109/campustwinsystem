// Sheets for shortlists and round results (package C): the office pastes or uploads a CSV; the database previews and applies it.
// Pure, so it can be tested; at most 5000 rows (the database limit).

/** Splits CSV text into rows of cells (quotes, doubled quotes, commas and new lines inside quotes; tab-separated also works). */
export function parseCsv(text: string): string[][] {
  const t = text.replace(/^﻿/, "");
  const sep = !t.includes(",") && t.includes("\t") ? "\t" : ",";
  const rows: string[][] = [];
  let row: string[] = [], cell = "", q = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (q) {
      if (ch === '"' && t[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"' && cell === "") q = true;
    else if (ch === sep) { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && t[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((c) => c.trim() !== "")) rows.push(row);
      row = [];
      if (rows.length > 5001) break;
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== "")) rows.push(row);
  return rows.map((r) => r.map((c) => c.trim()));
}

const KEY_HEADS = ["roll", "roll number", "roll_number", "rollno", "roll no", "email", "key", "student"];

/** Rows for plc.round_results: key (roll or email), result, score, remark. A header row is recognised and skipped. */
export function resultRows(text: string): { key: string; result: string; score?: string; remark?: string }[] {
  const rows = parseCsv(text);
  if (!rows.length) return [];
  const head = rows[0].map((h) => h.toLowerCase());
  const hasHead = head.some((h) => KEY_HEADS.includes(h)) || head.includes("result");
  const col = (names: string[], fallback: number) => (hasHead ? head.findIndex((h) => names.includes(h)) : fallback);
  const k = col(KEY_HEADS, 0), r = col(["result", "status", "outcome"], 1), s = col(["score", "marks"], 2), m = col(["remark", "remarks", "note"], 3);
  return (hasHead ? rows.slice(1) : rows).slice(0, 5000).map((x) => ({
    key: k >= 0 ? x[k] ?? "" : "",
    result: normaliseResult(r >= 0 ? x[r] ?? "" : ""),
    ...(s >= 0 && x[s] ? { score: x[s] } : {}),
    ...(m >= 0 && x[m] ? { remark: x[m].slice(0, 300) } : {}),
  }));
}

/** Rows for plc.shortlist_sheet: the roll/email column (or the first column) of each row. */
export function keyRows(text: string): { key: string }[] {
  const rows = parseCsv(text);
  if (!rows.length) return [];
  const head = rows[0].map((h) => h.toLowerCase());
  const i = head.findIndex((h) => KEY_HEADS.includes(h));
  return (i >= 0 ? rows.slice(1) : rows).slice(0, 5000).map((x) => ({ key: x[Math.max(i, 0)] ?? "" }));
}

export function normaliseResult(v: string): string {
  const s = v.trim().toLowerCase();
  if (["pass", "passed", "cleared", "selected", "yes", "p", "qualified"].includes(s)) return "pass";
  if (["fail", "failed", "not cleared", "rejected", "no", "f"].includes(s)) return "fail";
  if (["absent", "ab", "a", "no show", "no_show"].includes(s)) return "absent";
  if (["hold", "on hold", "waitlist", "waitlisted", "h"].includes(s)) return "hold";
  return s;
}

export type SheetPreview = {
  rows?: number; ok?: number; matched?: number; pass?: number; fail?: number; absent?: number; hold?: number;
  not_applied?: number; unknown?: number; offered?: number; saved?: number; applied?: number; advanced?: number;
  problems?: { row: number; key: string; issue: string }[];
};
