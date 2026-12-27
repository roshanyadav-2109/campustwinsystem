"use client";
import { useState } from "react";
import { autoMatch, inParts, matchingMap, missingFields, readSheet, splitRows, type Field, type Sheet, type Split } from "@/lib/columns";
import { fieldsFor, parseSheet, questionRow, rowFor, QUESTION_FIELDS, type ImportRow } from "@/lib/import";
import { readXlsx } from "@/lib/xlsx";
import { keepQuestions, keepStudents, openFile, previewRows, saveMatching, type Counts, type ImportKind } from "@/app/(app)/office/import/actions";
import { ColumnMatch } from "./column-match";
import { ReceivedButton } from "./received-button";
import { btnGhost, btnPrimary, inputCls, labelCls } from "@/components/ui";

const MAX_ROWS = 5000;

type Props = { remembered: Record<string, string> };
export const StudentImport = ({ remembered }: Props) => <ListImport remembered={remembered} kind="students" one="student" many="students" fieldsOf={fieldsFor} row={rowFor} />;
export const QuestionImport = ({ remembered }: Props) => <ListImport remembered={remembered} kind="questions" one="question" many="questions" fieldsOf={() => QUESTION_FIELDS} row={questionRow} />;

// Any file from another software: each column is matched to a field, kept under its own heading, or left out by choice.
function ListImport({ remembered, kind, one, many, fieldsOf, row }: Props & { kind: ImportKind; one: string; many: string; fieldsOf: (fromProduct: boolean) => Field[]; row: (s: Split) => ImportRow }) {
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [targets, setTargets] = useState<string[]>([]);
  const [fileName, setFileName] = useState("");
  const [paste, setPaste] = useState("");
  const [product, setProduct] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [result, setResult] = useState<(Counts & { file?: number }) | null>(null);
  const fields = fieldsOf(!!product);
  const missing = missingFields(fields, targets);

  function open(table: string[][], name: string) {
    const read = readSheet(table);
    if (!read.data.length) return setError(`The file needs a heading row and at least one ${one}.`);
    if (read.data.length > MAX_ROWS) return setError("At most 5,000 rows at a time. Split the file.");
    if (read.headings.length > 400) return setError("The file has too many columns.");
    setError(""); setSheet(read); setFileName(name); setTargets(autoMatch(fieldsOf(!!product), read.headings, remembered)); setResult(null);
  }
  async function onFile(file: File | undefined) {
    if (!file) return;
    setError("");
    try { open(/\.xlsx$/i.test(file.name) ? await readXlsx(await file.arrayBuffer()) : parseSheet(await file.text()), file.name); }
    catch { setError("The file could not be read. Use CSV or Excel (.xlsx)."); }
  }
  // the other product's id is a field only while its name is filled in
  function source(name: string) {
    setProduct(name); setResult(null);
    if (sheet) setTargets(autoMatch(fieldsOf(!!name), sheet.headings, remembered));
  }

  async function go(apply: boolean) {
    if (!sheet) return;
    setError(""); setResult(null); setBusy(apply ? "Importing" : "Checking");
    const name = product.trim().toLowerCase();
    const total: Counts = { inserted: 0, updated: 0, skipped: 0, errors: 0, problems: [], preview: !apply };
    const add = (c: Counts) => {
      total.inserted += c.inserted; total.updated += c.updated; total.skipped += c.skipped; total.errors += c.errors;
      total.problems = [...total.problems, ...c.problems].slice(0, 25);
    };
    let file: number | undefined;
    try {
      const rows = splitRows(sheet, targets).map(row);
      if (apply) {
        const f = await openFile(kind, fileName, sheet.headings, targets);
        if (f.error || !f.data) { setError(f.error ?? "Could not start."); setBusy(""); return; }
        file = f.data;
      }
      let done = 0;
      for (const part of inParts(rows, 500)) {
        const r = !apply ? await previewRows(part) : kind === "students" ? await keepStudents(file!, part, name) : await keepQuestions(file!, part);
        if (r.error || !r.data) { setError(`Stopped at row ${part[0].line}: ${r.error}${apply ? ". Rows from here on were not imported. You can import the same file again." : ""}`); break; }
        add(r.data);
        done += part.length;
        setBusy(`${apply ? "Importing" : "Checking"}: ${done} of ${rows.length}`);
      }
      if (apply) await saveMatching(kind, matchingMap(sheet.headings, targets));
      setResult({ ...total, file });
    } catch { setError("The connection was lost. You can import the same file again."); }
    setBusy("");
  }

  const ready = !!sheet && !busy && missing.length === 0;
  return (
    <div className="space-y-4">
      {!sheet && (
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <label htmlFor="li-file" className={labelCls}>Excel or CSV file</label>
            <input id="li-file" type="file" accept=".csv,.tsv,.txt,.xlsx" onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ""; }} className={inputCls} />
          </div>
          <div>
            <label htmlFor="li-paste" className={labelCls}>Or paste rows, headings first</label>
            <textarea id="li-paste" rows={4} value={paste} onChange={(e) => setPaste(e.target.value)} className={`${inputCls} font-mono text-[12.5px]`} />
            <button type="button" disabled={!paste.trim()} onClick={() => open(parseSheet(paste), "Pasted rows")} className={`${btnGhost} mt-2`}>Use these rows</button>
          </div>
        </div>
      )}
      {kind === "students" && <div>
        <label htmlFor="li-product" className={labelCls}>A list from another product? Its short name (leave empty for an ordinary list)</label>
        <input id="li-product" value={product} maxLength={40} onChange={(e) => source(e.target.value)} disabled={!!busy} className={`${inputCls} max-w-xs`} />
      </div>}
      {sheet && (
        <>
          <ColumnMatch fields={fields} sheet={sheet} targets={targets} onChange={(t) => { setTargets(t); setResult(null); }} />
          {missing.length > 0 && <p role="alert" className="text-[13px] text-cx-bad">Choose the column for {missing.map((m) => m.label).join(" and ")}.</p>}
          <div className="flex flex-wrap gap-2">
            {kind === "students" && <button type="button" disabled={!ready || !!product} onClick={() => go(false)} className={btnGhost}>Preview</button>}
            <button type="button" disabled={!ready || (!!result && !result.preview)} onClick={() => go(true)} className={btnPrimary}>Import {sheet.data.length} {sheet.data.length === 1 ? one : many}</button>
            <button type="button" disabled={!!busy} onClick={() => { setSheet(null); setPaste(""); setResult(null); setError(""); }} className={btnGhost}>Start again</button>
          </div>
        </>
      )}
      {result && (
        <div role="status" className="space-y-2 text-[13.5px] text-cx-text-2">
          <p className="font-medium text-cx-text">{result.preview ? "Preview, nothing saved yet" : "Done"}: {result.inserted} new, {result.updated} {result.preview ? "matched" : "updated"}{result.skipped ? `, ${result.skipped} unchanged` : ""}, {result.errors} with problems.</p>
          {result.problems.length > 0 && <ul className="list-disc pl-5 text-[12.5px]">{result.problems.map((p) => <li key={p}>{p}</li>)}</ul>}
          {result.file && <div className="flex flex-wrap gap-2"><ReceivedButton file={result.file} /><ReceivedButton file={result.file} notes /></div>}
        </div>
      )}
      <p aria-live="polite" className="text-[13px] text-cx-muted empty:hidden">{busy}</p>
      {error && <p role="alert" className="text-[13px] text-cx-bad">{error}</p>}
    </div>
  );
}
