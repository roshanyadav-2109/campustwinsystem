"use client";
import { useState } from "react";
import { autoMatch, matchingMap, missingFields, readSheet, splitRows, EXTRA, OUT, type Sheet } from "@/lib/columns";
import { CERT_FIELDS } from "@/lib/import-fields";
import { parseCsv } from "@/lib/csv-e";
import { readXlsx } from "@/lib/xlsx";
import { ColumnMatch } from "@/components/import/column-match";
import { ReceivedButton } from "@/components/import/received-button";
import { btnGhost, btnPrimary, inputCls, labelCls } from "@/components/ui";
import { saveMatching } from "../import/actions";
import { importCertificates, type RegisterResult } from "./actions";

const PLAIN = ["Admission number", "Kind", "Certificate number", "Date of issue"];

// A file or pasted rows of the old register. Lines without a heading row are read in the order shown.
function tableOf(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, "");
  const table = clean.split("\n")[0].includes("\t") ? clean.split(/\r?\n/).filter((l) => l.trim()).map((l) => l.split("\t")) : parseCsv(clean);
  if (!table.length || autoMatch(CERT_FIELDS, table[0].map((x) => x.trim())).some((t) => t !== EXTRA && t !== OUT)) return table;
  const width = Math.max(...table.map((r) => r.length), PLAIN.length);
  return [Array.from({ length: width }, (_, i) => PLAIN[i] ?? `Column ${i + 1}`), ...table];
}

export function RegisterImport({ campuses, remembered }: { campuses: { id: number; name: string }[]; remembered: Record<string, string> }) {
  const [campus, setCampus] = useState(campuses.length === 1 ? String(campuses[0].id) : "");
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [targets, setTargets] = useState<string[]>([]);
  const [fileName, setFileName] = useState("");
  const [paste, setPaste] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<RegisterResult | null>(null);
  const missing = missingFields(CERT_FIELDS, targets);

  function open(table: string[][], name: string) {
    const read = readSheet(table);
    if (!read.data.length) return setResult({ error: "There are no certificates in that." });
    if (read.data.length > 3000) return setResult({ error: "Add at most 3000 certificates at a time." });
    if (read.headings.length > 400) return setResult({ error: "The file has too many columns." });
    setResult(null); setSheet(read); setFileName(name); setTargets(autoMatch(CERT_FIELDS, read.headings, remembered));
  }
  async function onFile(file: File | undefined) {
    if (!file) return;
    try { open(/\.xlsx$/i.test(file.name) ? await readXlsx(await file.arrayBuffer()) : tableOf(await file.text()), file.name); }
    catch { setResult({ error: "The file could not be read. Use CSV or Excel (.xlsx)." }); }
  }
  async function go() {
    if (!sheet || !campus) return;
    const rows = splitRows(sheet, targets).map(({ line, raw, v, extras }) => ({ line, raw, v, extras }));
    if (JSON.stringify(rows).length > 700_000) return setResult({ error: "The file is too large. Split it and add the parts one after the other." });
    setBusy(true); setResult(null);
    try {
      const r = await importCertificates(Number(campus), fileName, sheet.headings, targets, rows);
      if (!r.error) await saveMatching("certificates", matchingMap(sheet.headings, targets));
      setResult(r);
    } catch { setResult({ error: "The connection was lost. You can add the same file again." }); }
    setBusy(false);
  }

  return (
    <div className="space-y-3">
      {campuses.length > 1 && (
        <div><label htmlFor="im-campus" className={labelCls}>Campus *</label>
          <select id="im-campus" value={campus} onChange={(e) => setCampus(e.target.value)} className={inputCls}><option value="" disabled>Choose</option>{campuses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
      )}
      {!sheet && (
        <>
          <div><label htmlFor="im-file" className={labelCls}>Excel or CSV file</label>
            <input id="im-file" type="file" accept=".csv,.tsv,.txt,.xlsx" onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ""; }} className={inputCls} /></div>
          <div><label htmlFor="im-rows" className={labelCls}>Or paste rows</label>
            <textarea id="im-rows" rows={6} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder="GFP260001, transfer, TC/2024/0012, 31-03-2024" className={`${inputCls} h-auto py-2`} /></div>
          <button type="button" disabled={!paste.trim()} onClick={() => open(tableOf(paste), "Pasted rows")} className={btnGhost}>Use these rows</button>
        </>
      )}
      {sheet && (
        <>
          <ColumnMatch fields={CERT_FIELDS} sheet={sheet} targets={targets} onChange={(t) => { setTargets(t); setResult(null); }} />
          {missing.length > 0 && <p role="alert" className="text-[13px] text-cx-bad">Choose the column for {missing.map((m) => m.label).join(" and ")}.</p>}
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy || !campus || missing.length > 0 || !!result?.ok} onClick={() => void go()} className={btnPrimary}>{busy ? "Adding" : `Add ${sheet.data.length} certificate${sheet.data.length === 1 ? "" : "s"}`}</button>
            <button type="button" disabled={busy} onClick={() => { setSheet(null); setPaste(""); setResult(null); }} className={btnGhost}>Start again</button>
          </div>
        </>
      )}
      {result?.ok && <p role="status" className="text-[13px] text-cx-text-2">{result.ok}</p>}
      {result?.file && <div className="flex flex-wrap gap-2"><ReceivedButton file={result.file} /><ReceivedButton file={result.file} notes /></div>}
      {result?.error && <p role="alert" className="text-[13px] text-cx-bad">{result.error}</p>}
    </div>
  );
}
