"use client";
import Link from "next/link";
import { useState } from "react";
import { checkImport, importChunk, startImport, type ImportErrors } from "@/app/(app)/people-actions";
import { keepImport, saveMatching, type KeptRow } from "@/app/(app)/import-actions";
import { IMPORT_COLUMNS } from "@/lib/people";
import { autoMatch, inParts, matchingMap, missingFields, readSheet, receivedCsv, splitRows, type Extra, type Field, type Sheet } from "@/lib/columns";
import { downloadCsv } from "@/lib/download";
import { ColumnMatch } from "@/components/import/column-match";
import { btnGhost, btnPrimary, inputCls, Table, td } from "@/components/ui";

type Row = Record<string, string>;
const CHUNK = 100;
const MAX_ROWS = 5000;
const DATE_KEYS = new Set(["date_of_birth", "date_of_joining", "probation_end", "confirmation_date"]);

const FIELDS: Field[] = IMPORT_COLUMNS.map((c) => ({ key: c.key, label: c.head, required: c.key === "code" || c.key === "full_name", aliases: c.alias }));

// The database wants dates as YYYY-MM-DD.
function cellText(s: string, key: string): string {
  if (DATE_KEYS.has(key)) {
    const m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
    if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  }
  return s;
}

// A small CSV reader: quotes, commas and new lines inside quotes.
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  const src = text.replace(/^﻿/, "");
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell); cell = ""; rows.push(row); row = [];
    } else cell += ch;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

const csvCell = (s: string) => {
  const t = /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
  return /[",\n\r']/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
};
function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob(["﻿" + text], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url; a.download = name; a.click();
  URL.revokeObjectURL(url);
}

// Managers first, so a person's manager is saved before them.
function managersFirst(rows: Row[]): Row[] {
  const byCode = new Map(rows.map((r) => [r.code, r]));
  const depth = (r: Row): number => {
    let d = 0;
    const seen = new Set<string>();
    let cur: Row | undefined = r;
    while (cur?.manager_code && byCode.has(cur.manager_code) && !seen.has(cur.manager_code) && d < 50) {
      seen.add(cur.manager_code);
      cur = byCode.get(cur.manager_code);
      d++;
    }
    return d;
  };
  return rows.map((r, i) => ({ r, i, d: depth(r) })).sort((a, b) => a.d - b.d || a.i - b.i).map((x) => x.r);
}

type Phase = "idle" | "reading" | "matching" | "checked" | "importing" | "done";
type Held = { line: number; raw: string[]; extras: Extra[] };

export function ImportClient({ remembered }: { remembered: Record<string, string> }) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [fileName, setFileName] = useState("");
  const [rows, setRows] = useState<Row[]>([]);
  const [errors, setErrors] = useState<ImportErrors>([]);
  const [okCount, setOkCount] = useState(0);
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState<{ imported: number; failed: number; errors: ImportErrors } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [sheet, setSheet] = useState<Sheet>({ headings: [], data: [] });
  const [targets, setTargets] = useState<string[]>([]);
  const [held, setHeld] = useState<Held[]>([]);
  const [kept, setKept] = useState<KeptRow[]>([]);
  const missing = missingFields(FIELDS, targets);

  function template() {
    const head = IMPORT_COLUMNS.map((c) => csvCell(c.head)).join(",");
    const sample = IMPORT_COLUMNS.map((c) => csvCell(c.sample)).join(",");
    download("employee-import-template.csv", head + "\n" + sample + "\n");
  }

  async function onFile(file: File | undefined) {
    if (!file) return;
    setProblem(null); setResult(null); setErrors([]); setRows([]);
    setFileName(file.name);
    setPhase("reading");
    try {
      let table: unknown[][];
      if (/\.xlsx$/i.test(file.name)) {
        const { default: readXlsxFile } = await import("read-excel-file");
        table = (await readXlsxFile(file)) as unknown[][];
      } else if (/\.(csv|txt)$/i.test(file.name)) {
        table = parseCsv(await file.text());
      } else {
        throw new Error("Upload an Excel file (.xlsx) or a CSV file. For an older .xls file, save it as .xlsx first.");
      }
      const read = readSheet(table);
      if (!read.data.length) throw new Error("The file has no employee rows. The first row must be the headings.");
      if (read.data.length > MAX_ROWS) throw new Error(`A file can have up to ${MAX_ROWS} employees. Split it and import in parts.`);
      if (read.headings.length > 400) throw new Error("The file has too many columns.");
      setSheet(read);
      setTargets(autoMatch(FIELDS, read.headings, remembered));
      setPhase("matching");
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "The file could not be read.");
      setPhase("idle");
    }
  }

  async function check() {
    setProblem(null); setPhase("reading");
    try {
      const split = splitRows(sheet, targets);
      const parsed: Row[] = split.map((r) => {
        const o: Row = { _row: String(r.line) };
        for (const [k, v] of Object.entries(r.v)) o[k] = cellText(v, k);
        return o;
      });
      setHeld(split.map((r) => ({ line: r.line, raw: r.raw, extras: r.extras })));

      // Checks that need the whole file: numbers and emails used twice
      const local = new Map<number, string[]>();
      const add = (row: Row, msg: string) => local.set(Number(row._row), [...(local.get(Number(row._row)) ?? []), msg]);
      for (const [key, what] of [["code", "Employee number"], ["email", "Email"]] as const) {
        const seen = new Map<string, number>();
        for (const r of parsed) {
          const v = r[key]?.toLowerCase();
          if (v) seen.set(v, (seen.get(v) ?? 0) + 1);
        }
        for (const r of parsed) { const v = r[key]?.toLowerCase(); if (v && (seen.get(v) ?? 0) > 1) add(r, `${what} appears more than once in the file`); }
      }

      const codes = parsed.map((r) => r.code).filter(Boolean);
      const found: ImportErrors = [];
      let ok = 0;
      for (let i = 0; i < parsed.length; i += CHUNK) {
        const res = await checkImport(parsed.slice(i, i + CHUNK), codes);
        if (res.error) throw new Error(res.error);
        found.push(...(res.errors ?? []));
      }
      const merged = new Map<number, string[]>();
      for (const e of found) merged.set(e.row, [e.message]);
      for (const [row, msgs] of local) {
        const have = merged.get(row) ?? [];
        merged.set(row, [...have, ...msgs.filter((m) => !have.includes(m))]);
      }
      ok = parsed.length - merged.size;
      setErrors([...merged.entries()].sort((a, b) => a[0] - b[0]).map(([row, m]) => ({ row, message: m.join("; ") })));
      setOkCount(ok);
      setRows(parsed);
      setPhase("checked");
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "The file could not be read.");
      setPhase("matching");
    }
  }

  async function run() {
    setPhase("importing"); setProgress(0); setProblem(null);
    const bad = new Set(errors.map((e) => String(e.row)));
    const ordered = managersFirst(rows.filter((r) => !bad.has(r._row)));
    const started = await startImport(fileName, ordered.length);
    if (started.error || !started.job) { setProblem(started.error ?? "Could not start the import."); setPhase("checked"); return; }
    let imported = 0, failed = 0;
    const all: ImportErrors = [];
    for (let i = 0; i < ordered.length; i += CHUNK) {
      const res = await importChunk(started.job, ordered.slice(i, i + CHUNK));
      if (res.error) {
        // this chunk is not saved (nothing half-done); say so and stop
        failed += ordered.length - i;
        all.push({ row: 0, message: `Stopped at row ${ordered[i]._row}: ${res.error}. Rows from here on were not imported.` });
        break;
      }
      imported += res.imported ?? 0; failed += res.failed ?? 0; all.push(...(res.errors ?? []));
      setProgress(Math.min(100, Math.round(((i + CHUNK) / ordered.length) * 100)));
    }
    // every row as received, with why it was left out, and the details of the columns we have no field for
    const why = new Map<number, string>();
    for (const e of [...errors, ...all]) if (e.row) why.set(e.row, e.message);
    const stopped = all.find((e) => e.row === 0);
    const sent = new Set(ordered.slice(0, imported + failed).map((r) => r._row));
    const byLine = new Map(rows.map((r) => [Number(r._row), r]));
    const keep: KeptRow[] = held.map((h) => {
      const r = byLine.get(h.line);
      const note = why.get(h.line) ?? (stopped && !sent.has(String(h.line)) ? stopped.message : undefined);
      return { line: h.line, raw: h.raw, outcome: note ? "error" : "saved", note, code: r?.code, name: r?.full_name, extras: h.extras };
    });
    setKept(keep);
    for (const part of inParts(keep, 200)) {
      const k = await keepImport(started.job, "employees", sheet.headings, targets, part);
      if (k.error) { setProblem(`The extra columns were not all kept: ${k.error} Import the same file again.`); break; }
    }
    await saveMatching("employees", matchingMap(sheet.headings, targets));
    setResult({ imported, failed: failed + errors.length, errors: [...errors, ...all].sort((a, b) => a.row - b.row) });
    setPhase("done");
  }

  const errorTable = (list: ImportErrors) => (
    <div className="max-h-96 overflow-y-auto rounded-md border border-cx-line">
      <Table head={[{ label: "Row" }, { label: "What to fix" }]}>
        {list.slice(0, 500).map((e, i) => (
          <tr key={i}><td className={`${td} tabular-nums`}>{e.row || ""}</td><td className={td}>{e.message}</td></tr>
        ))}
      </Table>
    </div>
  );
  const errorsCsv = (list: ImportErrors) => download("import-errors.csv", "Row,What to fix\n" + list.map((e) => `${e.row},${csvCell(e.message)}`).join("\n") + "\n");

  return (
    <div className="space-y-5">
      <div className="rounded-lg border border-cx-line bg-cx-card p-5">
        <p className="text-[14px] font-medium text-cx-text">1. Get the template</p>
        <p className="mt-1 text-[13px] text-cx-muted">
          One row per employee, headings in the first row. Only Employee number and Full name are required. Dates as DD/MM/YYYY.
          Put long numbers (account, UAN, phone) in text-formatted cells so zeros are kept. Departments and designations that do not exist yet are created.
          Locations must already be set up. Give only the last 4 digits of Aadhaar. Other columns are kept on the person&apos;s record.
        </p>
        <button type="button" onClick={template} className={`${btnGhost} mt-3`}>Download template (CSV)</button>
      </div>

      <div className="rounded-lg border border-cx-line bg-cx-card p-5">
        <p className="text-[14px] font-medium text-cx-text">2. Choose your file</p>
        <p className="mt-1 text-[13px] text-cx-muted">Excel (.xlsx) or CSV, up to {MAX_ROWS} employees. The file is read in your browser and checked before anything is saved.</p>
        <label htmlFor="import-file" className="sr-only">File</label>
        <input id="import-file" type="file" accept=".xlsx,.csv,.txt" disabled={phase === "reading" || phase === "importing"} className={`${inputCls} mt-3 max-w-md`}
          onChange={(e) => onFile(e.target.files?.[0])} />
        {phase === "reading" && <p className="mt-3 text-[13px] text-cx-muted">Reading and checking {fileName}</p>}
        {problem && <p role="alert" className="mt-3 text-[13px] text-cx-bad">{problem}</p>}
      </div>

      {phase === "matching" && (
        <div className="rounded-lg border border-cx-line bg-cx-card p-5">
          <p className="mb-3 text-[14px] font-medium text-cx-text">Match the columns</p>
          <ColumnMatch fields={FIELDS} sheet={sheet} targets={targets} onChange={setTargets} />
          {missing.length > 0 && <p role="alert" className="mt-3 text-[13px] text-cx-bad">Choose the column for {missing.map((m) => m.label).join(" and ")}.</p>}
          <div className="mt-4 flex gap-2">
            <button type="button" disabled={missing.length > 0} onClick={check} className={btnPrimary}>Check the rows</button>
            <button type="button" onClick={() => { setPhase("idle"); setSheet({ headings: [], data: [] }); }} className={btnGhost}>Start again</button>
          </div>
        </div>
      )}

      {phase === "checked" && (
        <div className="rounded-lg border border-cx-line bg-cx-card p-5">
          <p className="text-[14px] font-medium text-cx-text">3. Check and import</p>
          <p className="mt-1 text-[13.5px] text-cx-text-2">
            {rows.length} rows in {fileName}: <strong>{okCount} ready</strong>{errors.length ? `, ${errors.length} with problems` : ""}.
          </p>
          {errors.length > 0 && (
            <div className="mt-3 space-y-2">
              <p className="text-[13px] text-cx-muted">Rows with problems are left out. Fix them in your file and import them again, or add them by hand.</p>
              {errorTable(errors)}
              <button type="button" onClick={() => errorsCsv(errors)} className={btnGhost}>Download this list</button>
            </div>
          )}
          <div className="mt-4 flex gap-2">
            <button type="button" disabled={!rows.length} onClick={run} className={btnPrimary}>{okCount ? `Import ${okCount} employee${okCount === 1 ? "" : "s"}` : "Keep the other columns"}</button>
            <button type="button" onClick={() => setPhase("matching")} className={btnGhost}>Change matching</button>
            <button type="button" onClick={() => { setPhase("idle"); setRows([]); }} className={btnGhost}>Start again</button>
          </div>
        </div>
      )}

      {phase === "importing" && (
        <div className="rounded-lg border border-cx-line bg-cx-card p-5" role="status">
          <p className="text-[14px] font-medium text-cx-text">Importing</p>
          <div className="mt-3 h-2 overflow-hidden rounded bg-cx-raised"><div className="h-full bg-cx-text transition-all" style={{ width: `${progress}%` }} /></div>
          <p className="mt-2 text-[13px] text-cx-muted">{progress}%. Keep this page open.</p>
        </div>
      )}

      {phase === "done" && result && (
        <div className="rounded-lg border border-cx-line bg-cx-card p-5" role="status">
          <p className="text-[14px] font-medium text-cx-text">Done</p>
          <p className="mt-1 text-[13.5px] text-cx-text-2"><strong>{result.imported}</strong> employee{result.imported === 1 ? "" : "s"} added{result.failed ? `, ${result.failed} not added` : ""}.</p>
          {problem && <p role="alert" className="mt-2 text-[13px] text-cx-bad">{problem}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className={btnGhost} onClick={() => downloadCsv("received.csv", receivedCsv(sheet.headings, kept))}>What we received</button>
            {kept.some((k) => k.note) && <button type="button" className={btnGhost} onClick={() => downloadCsv("left-out.csv", receivedCsv(sheet.headings, kept, true))}>What was left out</button>}
          </div>
          {result.errors.length > 0 && (
            <div className="mt-3 space-y-2">
              {errorTable(result.errors)}
              <button type="button" onClick={() => errorsCsv(result.errors)} className={btnGhost}>Download this list</button>
            </div>
          )}
          <div className="mt-4 flex gap-2">
            <Link href="/employees" className={btnPrimary}>Open the employee list</Link>
            <button type="button" onClick={() => { setPhase("idle"); setRows([]); setResult(null); }} className={btnGhost}>Import another file</button>
          </div>
        </div>
      )}
    </div>
  );
}
