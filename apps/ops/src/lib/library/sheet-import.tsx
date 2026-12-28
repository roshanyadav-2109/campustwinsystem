"use client";
import { useEffect, useState } from "react";
import { btnGhost, btnPrimary } from "@/components/ui";
import { ColumnMatch } from "@/components/import/column-match";
import { ReceivedButton } from "@/components/import/received-button";
import { autoMatch, inParts, matchingMap, missingFields, readSheet, splitRows, type Sheet } from "@/lib/columns";
import { fieldsOf, sheetRow, type SheetColumn, type SheetRow } from "@/lib/sheet-rows";
import { keepRows, keptFiles, openFile, remembered, saveMatching, type KeptFile, type KeptKind, type KeptRow } from "@/lib/keep-actions";

// File import used by package D (library tags, library books, store items): reads an Excel (.xlsx) or CSV file in the
// browser and matches its headings to the columns below. The matched values go to a server action, which hands them to
// one database function (it checks every row and says which ones failed). Every other column is kept with the record,
// and every row as received (1157).
export type { SheetColumn };
export type SheetResult = { error?: string; ok?: number; failed?: number; extra?: string; errors?: { row: number; text: string }[] };

function parseCsv(text: string): string[][] {
  const out: string[][] = []; let row: string[] = []; let cell = ""; let q = false;
  const clean = text.replace(/^\uFEFF/, "");
  const sep = (clean.split("\n")[0] ?? "").includes("\t") ? "\t" : ",";
  for (let i = 0; i < clean.length; i++) {
    const c = clean[i];
    if (q) {
      if (c === '"') { if (clean[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c;
    } else if (c === '"') q = true;
    else if (c === sep) { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && clean[i + 1] === "\n") i++; row.push(cell); out.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); out.push(row); }
  return out;
}
const csvCell = (s: string) => `"${(/^[=+\-@\t\r]/.test(s) ? "'" + s : s).replace(/"/g, '""')}"`;

export function SheetImport({ columns, send, template, max, disabled, hint, kind, unit }: {
  columns: SheetColumn[]; send: (rows: Record<string, string>[], fileName: string) => Promise<SheetResult>;
  template: string; max: number; disabled?: boolean; hint?: string; kind: KeptKind; unit: number;
}) {
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [targets, setTargets] = useState<string[]>([]);
  const [fileName, setFileName] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<(SheetResult & { file?: number }) | null>(null);
  const [files, setFiles] = useState<KeptFile[]>([]);
  const fields = fieldsOf(columns);
  const missing = missingFields(fields, targets);
  useEffect(() => { keptFiles(unit, kind).then(setFiles).catch(() => {}); }, [unit, kind, result]);

  function downloadTemplate() {
    const text = columns.map((c) => csvCell(c.head)).join(",") + "\n" + columns.map((c) => csvCell(c.sample)).join(",") + "\n";
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
    a.download = template;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  async function onFile(file: File | undefined) {
    setProblem(null); setResult(null); setSheet(null);
    if (!file) return;
    setFileName(file.name);
    try {
      let table: unknown[][];
      if (/\.xlsx$/i.test(file.name)) {
        const { default: readXlsxFile } = await import("read-excel-file");
        table = (await readXlsxFile(file)) as unknown[][];
      } else if (/\.(csv|txt|tsv)$/i.test(file.name)) {
        table = parseCsv(await file.text());
      } else throw new Error("Choose an .xlsx or CSV file. Save an old .xls as .xlsx first.");
      const read = readSheet(table);
      if (!read.data.length) throw new Error("No rows. The first row must be the headings.");
      if (read.data.length > max) throw new Error(`Up to ${max} rows per file. Split the file and load it in parts.`);
      if (read.headings.length > 400) throw new Error("The file has too many columns.");
      setTargets(autoMatch(fields, read.headings, await remembered(kind).catch(() => ({}))));
      setSheet(read);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "The file could not be read.");
    }
  }

  async function go() {
    if (!sheet) return;
    setBusy(true); setProblem(null);
    try {
      const rows: SheetRow[] = splitRows(sheet, targets).map((s) => sheetRow(columns, s));
      const r = await send(rows.map((x) => x.v), fileName);
      if (r.error) { setProblem(r.error); return; }
      // the other columns and the rows as received; sending the same file again is harmless if this part fails
      const why = new Map((r.errors ?? []).map((e) => [e.row - 1, e.text]));
      const kept: KeptRow[] = rows.map((x, i) => ({
        line: x.line, raw: x.raw, saved: !why.has(i), note: why.get(i), extras: x.extras,
        accession: x.v.accession, title: x.v.title, name: x.v.name, tag: x.v.tag, barcode: x.v.barcode, copy_no: x.v.copy_no,
      }));
      const f = await openFile(unit, kind, fileName, sheet.headings, targets);
      let lost = f.error;
      if (f.data) for (const part of inParts(kept, 500)) { lost = (await keepRows(f.data, part)).error; if (lost) break; }
      await saveMatching(unit, kind, matchingMap(sheet.headings, targets));
      setResult({ ...r, file: f.data, errors: (r.errors ?? []).map((e) => ({ row: rows[e.row - 1]?.line ?? e.row, text: e.text })) });
      if (lost) setProblem(`${lost} Load the same file again.`);
      setSheet(null);
    } catch {
      setProblem("File not sent. Try again.");
    } finally { setBusy(false); }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <input type="file" accept=".xlsx,.csv,.txt,.tsv" disabled={disabled || busy} onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ""; }}
          className="max-w-full text-[13px] text-cx-text-2 file:mr-3 file:rounded-md file:border file:border-cx-line-strong file:bg-cx-card file:px-3 file:py-1.5 file:text-[13px] file:text-cx-text" />
        <button type="button" className={btnGhost} onClick={downloadTemplate}>Download the template</button>
      </div>
      {hint && <p className="text-[12.5px] text-cx-muted">{hint}</p>}
      {sheet && (
        <>
          <ColumnMatch fields={fields} sheet={sheet} targets={targets} onChange={setTargets} />
          {missing.length > 0 && <p role="alert" className="text-[13px] text-cx-bad">Choose the column for {missing.map((m) => m.label).join(" and ")}.</p>}
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-[13.5px] text-cx-text-2">{sheet.data.length} row{sheet.data.length === 1 ? "" : "s"} read from {fileName}.</p>
            <button type="button" disabled={busy || missing.length > 0} onClick={go} className={btnPrimary}>{busy ? "Loading" : "Load these rows"}</button>
          </div>
        </>
      )}
      {problem && <p role="alert" className="text-[13px] text-cx-bad">{problem}</p>}
      {result && (
        <div className="space-y-2 rounded-md border border-cx-line bg-cx-raised px-3 py-2 text-[13px] text-cx-text-2" role="status">
          <p>{result.ok ?? 0} row{result.ok === 1 ? "" : "s"} saved{result.extra ? `, ${result.extra}` : ""}. {result.failed ? `${result.failed} not saved:` : "Nothing failed."}</p>
          {!!result.errors?.length && (
            <ul className="max-h-60 list-disc overflow-y-auto pl-5">
              {result.errors.map((e, i) => <li key={i}>Row {e.row}: {e.text}</li>)}
            </ul>
          )}
        </div>
      )}
      {files.map((f) => (
        <div key={f.id} className="flex flex-wrap items-center gap-2 text-[13px]">
          <span className="mr-1 min-w-0 truncate text-cx-text">{f.file_name ?? "File"}</span><ReceivedButton file={f.id} /><ReceivedButton file={f.id} notes />
        </div>
      ))}
    </div>
  );
}
