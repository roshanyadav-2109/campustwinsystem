"use client";
import { useState } from "react";
import { btnGhost, btnPrimary } from "@/components/ui";

// File import used by package D (library tags, library books, store items): reads an Excel (.xlsx) or CSV file in the
// browser, matches the headings to the columns below, and sends the rows to a server action, which hands them to one
// database function (it checks every row and says which ones failed).
export type SheetColumn = { key: string; head: string; aliases?: string[]; required?: boolean; sample: string };
export type SheetResult = { error?: string; ok?: number; failed?: number; extra?: string; errors?: { row: number; text: string }[] };

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

function parseCsv(text: string): string[][] {
  const out: string[][] = []; let row: string[] = []; let cell = ""; let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cell); out.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); out.push(row); }
  return out;
}
const cellText = (v: unknown) => (v === null || v === undefined ? "" : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).trim());
const csvCell = (s: string) => `"${(/^[=+\-@\t\r]/.test(s) ? "'" + s : s).replace(/"/g, '""')}"`;

export function SheetImport({ columns, send, template, max, disabled, hint }: {
  columns: SheetColumn[]; send: (rows: Record<string, string>[], fileName: string) => Promise<SheetResult>;
  template: string; max: number; disabled?: boolean; hint?: string;
}) {
  const [rows, setRows] = useState<Record<string, string>[]>([]);
  const [fileName, setFileName] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<SheetResult | null>(null);

  function downloadTemplate() {
    const text = columns.map((c) => csvCell(c.head)).join(",") + "\n" + columns.map((c) => csvCell(c.sample)).join(",") + "\n";
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
    a.download = template;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  async function onFile(file: File | undefined) {
    setProblem(null); setResult(null); setRows([]);
    if (!file) return;
    setFileName(file.name);
    try {
      let table: unknown[][];
      if (/\.xlsx$/i.test(file.name)) {
        const { default: readXlsxFile } = await import("read-excel-file");
        table = (await readXlsxFile(file)) as unknown[][];
      } else if (/\.(csv|txt)$/i.test(file.name)) {
        table = parseCsv(await file.text());
      } else throw new Error("Choose an Excel file (.xlsx) or a CSV file. Save an older .xls file as .xlsx first.");
      if (table.length < 2) throw new Error("The file has no rows. The first row must be the headings.");
      const keys = (table[0] ?? []).map((h) => {
        const n = norm(cellText(h));
        return columns.find((c) => norm(c.head) === n || (c.aliases ?? []).some((a) => norm(a) === n))?.key ?? null;
      });
      const missing = columns.filter((c) => c.required && !keys.includes(c.key));
      if (missing.length) throw new Error(`The headings must include ${missing.map((c) => c.head).join(", ")}. Download the template to see them.`);
      const parsed: Record<string, string>[] = [];
      for (let i = 1; i < table.length; i++) {
        const o: Record<string, string> = {};
        let any = false;
        keys.forEach((k, c) => { if (!k) return; const t = cellText((table[i] ?? [])[c]); if (t) { o[k] = t; any = true; } });
        if (any) parsed.push(o);
      }
      if (!parsed.length) throw new Error("The file has no rows under the headings.");
      if (parsed.length > max) throw new Error(`Up to ${max} rows per file. Split the file and load it in parts.`);
      setRows(parsed);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "The file could not be read.");
    }
  }

  async function go() {
    setBusy(true); setProblem(null);
    try {
      const r = await send(rows, fileName);
      if (r.error) setProblem(r.error); else { setResult(r); setRows([]); }
    } catch {
      setProblem("The file could not be sent. Please try again.");
    } finally { setBusy(false); }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <input type="file" accept=".xlsx,.csv,.txt" disabled={disabled || busy} onChange={(e) => onFile(e.target.files?.[0])}
          className="max-w-full text-[13px] text-cx-text-2 file:mr-3 file:rounded-md file:border file:border-cx-line-strong file:bg-cx-card file:px-3 file:py-1.5 file:text-[13px] file:text-cx-text" />
        <button type="button" className={btnGhost} onClick={downloadTemplate}>Download the template</button>
      </div>
      {hint && <p className="text-[12.5px] text-cx-muted">{hint}</p>}
      {rows.length > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-[13.5px] text-cx-text-2">{rows.length} row{rows.length === 1 ? "" : "s"} read from {fileName}.</p>
          <button type="button" disabled={busy} onClick={go} className={btnPrimary}>{busy ? "Loading…" : "Load these rows"}</button>
        </div>
      )}
      {problem && <p role="alert" className="text-[13px] text-cx-bad">{problem}</p>}
      {result && (
        <div className="rounded-md border border-cx-line bg-cx-raised px-3 py-2 text-[13px] text-cx-text-2" role="status">
          <p>{result.ok ?? 0} row{result.ok === 1 ? "" : "s"} saved{result.extra ? `, ${result.extra}` : ""}. {result.failed ? `${result.failed} not saved:` : "Nothing failed."}</p>
          {!!result.errors?.length && (
            <ul className="mt-1 max-h-60 list-disc overflow-y-auto pl-5">
              {result.errors.map((e, i) => <li key={i}>Row {e.row + 1}: {e.text}</li>)}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
