"use client";
import { useState } from "react";
import { parseDelimited } from "@/lib/bank/csv";
import { readXlsx } from "@/lib/bank/xlsx";
import { autoMatch, inParts, matchingMap, missingFields, readSheet, receivedCsv, splitRows, type Sheet } from "@/lib/columns";
import { PAYER_FIELDS, payerRow } from "@/lib/payer-fields";
import { downloadCsv } from "@/lib/download";
import { importPayerRows, keptOpen, saveMatching, type PayerResult, type PayerRow } from "@/app/(app)/import/keep-actions";
import { ColumnMatch } from "./column-match";
import { btnGhost, btnPrimary, inputCls, labelCls } from "@/components/ui";

const MAX_ROWS = 5000;

export function PayerImport({ remembered }: { remembered: Record<string, string> }) {
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [targets, setTargets] = useState<string[]>([]);
  const [fileName, setFileName] = useState("");
  const [paste, setPaste] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [result, setResult] = useState<(PayerResult & { rows: { raw: string[]; note?: string }[] }) | null>(null);
  const missing = missingFields(PAYER_FIELDS, targets);

  function open(table: string[][], name: string) {
    const read = readSheet(table);
    if (!read.data.length) return setError("The file needs a heading row and at least one student.");
    if (read.data.length > MAX_ROWS) return setError("At most 5,000 students at a time. Split the file.");
    if (read.headings.length > 400) return setError("The file has too many columns.");
    setSheet(read); setFileName(name); setTargets(autoMatch(PAYER_FIELDS, read.headings, remembered)); setResult(null);
  }
  async function onFile(file: File | undefined) {
    if (!file) return;
    setError("");
    try { open(/\.xlsx$/i.test(file.name) ? await readXlsx(await file.arrayBuffer()) : parseDelimited(await file.text()), file.name); }
    catch { setError("The file could not be read. Use CSV or Excel (.xlsx)."); }
  }

  async function run() {
    if (!sheet) return;
    setError(""); setBusy("Importing");
    try {
      const rows: PayerRow[] = splitRows(sheet, targets).map(payerRow);
      const f = await keptOpen("payers", fileName, sheet.headings, targets, null);
      if (f.error || !f.data) { setError(f.error ?? "Could not start."); setBusy(""); return; }
      const total: PayerResult = { added: 0, there: 0, failed: 0, errors: [] };
      let done = 0;
      for (const part of inParts(rows, 500)) {
        const r = await importPayerRows(f.data, part);
        if (r.error || !r.data) { setError(`Stopped at row ${part[0].line}: ${r.error}. Rows from here on were not imported. You can import the same file again.`); break; }
        total.added += r.data.added; total.there += r.data.there; total.failed += r.data.failed; total.errors.push(...r.data.errors);
        done += part.length;
        setBusy(`Importing: ${done} of ${rows.length}`);
      }
      await saveMatching("payers", matchingMap(sheet.headings, targets));
      const why = new Map(total.errors.map((e) => [e.row, e.message]));
      setResult({ ...total, rows: rows.map((r, i) => ({ raw: r.raw, note: why.get(r.line) ?? (i >= done ? "Not imported" : undefined) })) });
    } catch { setError("The connection was lost. You can import the same file again."); }
    setBusy("");
  }

  return (
    <div className="space-y-4">
      {!sheet && (
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <label htmlFor="pi-file" className={labelCls}>Excel or CSV file</label>
            <input id="pi-file" type="file" accept=".csv,.txt,.xlsx" onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ""; }} className={inputCls} />
          </div>
          <div>
            <label htmlFor="pi-paste" className={labelCls}>Or paste rows, headings first</label>
            <textarea id="pi-paste" rows={4} value={paste} onChange={(e) => setPaste(e.target.value)} className={`${inputCls} font-mono text-[12.5px]`} placeholder={"admission_no,name,class,phone\nA101,Asha Rao,5,9876543210"} />
            <button type="button" disabled={!paste.trim()} onClick={() => { setError(""); open(parseDelimited(paste), "Pasted rows"); }} className={`${btnGhost} mt-2`}>Use these rows</button>
          </div>
        </div>
      )}
      {sheet && !result && (
        <>
          <ColumnMatch fields={PAYER_FIELDS} sheet={sheet} targets={targets} onChange={setTargets} />
          {missing.length > 0 && <p role="alert" className="text-[13px] text-cx-bad">Choose the column for {missing.map((m) => m.label).join(" and ")}.</p>}
          <div className="flex gap-2">
            <button type="button" disabled={!!busy || missing.length > 0} onClick={run} className={btnPrimary}>Import {sheet.data.length} student{sheet.data.length === 1 ? "" : "s"}</button>
            <button type="button" disabled={!!busy} onClick={() => setSheet(null)} className={btnGhost}>Start again</button>
          </div>
        </>
      )}
      {sheet && result && (
        <div role="status" className="space-y-2">
          <p className="text-[13.5px] text-cx-text-2"><b className="font-semibold text-cx-text">{result.added}</b> added, {result.there} already there, {result.failed} left out.</p>
          {result.errors.slice(0, 20).map((e) => <p key={e.row} className="text-[13px] text-cx-bad">Row {e.row}: {e.message}</p>)}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={btnGhost} onClick={() => downloadCsv("received.csv", receivedCsv(sheet.headings, result.rows))}>What we received</button>
            {result.rows.some((r) => r.note) && <button type="button" className={btnGhost} onClick={() => downloadCsv("left-out.csv", receivedCsv(sheet.headings, result.rows, true))}>What was left out</button>}
            <button type="button" className={btnGhost} onClick={() => { setSheet(null); setPaste(""); setResult(null); }}>Import another file</button>
          </div>
        </div>
      )}
      <p aria-live="polite" className="text-[13px] text-cx-muted empty:hidden">{busy}</p>
      {error && <p role="alert" className="text-[13px] text-cx-bad">{error}</p>}
    </div>
  );
}
