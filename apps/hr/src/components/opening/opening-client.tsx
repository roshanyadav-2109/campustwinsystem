"use client";
import Link from "next/link";
import { useState } from "react";
import { checkOpening, openingChunk, startOpening, type OpeningErrors } from "@/app/(app)/opening/actions";
import { keepImport, saveMatching, type KeptRow } from "@/app/(app)/import-actions";
import { autoMatch, inParts, matchingMap, missingFields, readSheet, receivedCsv, splitRows, type Extra, type Field, type Sheet } from "@/lib/columns";
import { downloadCsv } from "@/lib/download";
import { ColumnMatch } from "@/components/import/column-match";
import { btnGhost, btnPrimary, inputBase, inputCls, labelCls, Table, td } from "@/components/ui";

type Row = { _row: string; code?: string; leave?: Record<string, string> } & Record<string, unknown>;
type LeaveType = { code: string; name: string };
const CHUNK = 100;
const MAX_ROWS = 5000;
const BOM = String.fromCharCode(0xfeff);

// Column headings (and a few other names people use) for the fixed columns.
const FIXED: [string, string[]][] = [
  ["code", ["Employee number", "Employee code", "Emp code", "code"]],
  ["ytd_gross", ["Salary so far this year", "Year to date salary", "YTD gross", "YTD salary", "YTD taxable salary", "ytd_gross"]],
  ["ytd_pf", ["PF so far this year", "Year to date PF", "YTD PF", "ytd_pf"]],
  ["ytd_esi", ["ESI so far this year", "Year to date ESI", "YTD ESI", "ytd_esi"]],
  ["ytd_pt", ["Professional Tax so far this year", "Year to date PT", "YTD PT", "ytd_pt"]],
  ["ytd_tds", ["Tax deducted so far this year", "Year to date TDS", "YTD TDS", "ytd_tds"]],
  ["prev_employer_income", ["Income from previous employer", "Previous employer income", "prev_employer_income"]],
  ["prev_employer_tds", ["Tax deducted by previous employer", "Previous employer TDS", "prev_employer_tds"]],
  ["esi_apr_sep", ["ESI wage Apr-Sep", "ESI wage April to September", "esi_apr_sep"]],
  ["esi_oct_mar", ["ESI wage Oct-Mar", "ESI wage October to March", "esi_oct_mar"]],
  ["gross_oct_mar", ["Gross Oct-Mar", "Salary Oct-Mar", "Gross October to March", "gross_oct_mar"]],
];

// A small CSV reader: quotes, commas and new lines inside quotes.
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  const src = text.startsWith(BOM) ? text.slice(1) : text;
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
  const url = URL.createObjectURL(new Blob([BOM + text], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url; a.download = name; a.click();
  URL.revokeObjectURL(url);
}
type Phase = "idle" | "reading" | "matching" | "checked" | "importing" | "done";
type Held = { line: number; raw: string[]; extras: Extra[] };

export function OpeningClient({ leaveTypes, mayPay, mayLeave, remembered }: { leaveTypes: LeaveType[]; mayPay: boolean; mayLeave: boolean; remembered: Record<string, string> }) {
  const today = new Date();
  const [month, setMonth] = useState(`${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}`);
  const [phase, setPhase] = useState<Phase>("idle");
  const [fileName, setFileName] = useState("");
  const [rows, setRows] = useState<Row[]>([]);
  const [errors, setErrors] = useState<OpeningErrors>([]);
  const [okCount, setOkCount] = useState(0);
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState<{ imported: number; failed: number; errors: OpeningErrors } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const asOf = `${month}-01`;

  const [sheet, setSheet] = useState<Sheet>({ headings: [], data: [] });
  const [targets, setTargets] = useState<string[]>([]);
  const [held, setHeld] = useState<Held[]>([]);
  const [kept, setKept] = useState<KeptRow[]>([]);
  // Leave columns: the leave type's code, "Leave <code>" or its name.
  const fields: Field[] = [
    ...FIXED.map(([key, names]) => ({ key, label: names[0], required: key === "code", aliases: names })),
    ...(mayLeave ? leaveTypes : []).map((t) => ({ key: `leave:${t.code}`, label: `Leave ${t.code}`, aliases: [t.code, t.name] })),
  ];
  const missing = missingFields(fields, targets);

  function template() {
    const heads = ["Employee number",
      ...(mayPay ? ["Salary so far this year", "PF so far this year", "ESI so far this year", "Professional Tax so far this year", "Tax deducted so far this year", "Income from previous employer", "Tax deducted by previous employer", "ESI wage Apr-Sep", "ESI wage Oct-Mar", "Gross Oct-Mar"] : []),
      ...(mayLeave ? leaveTypes.map((t) => "Leave " + t.code) : [])];
    const sample = ["E-001", ...(mayPay ? ["480000", "28800", "0", "1750", "12000", "0", "0", "", "", ""] : []), ...(mayLeave ? leaveTypes.map(() => "6") : [])];
    download("opening-balances-template.csv", heads.map(csvCell).join(",") + "\n" + sample.map(csvCell).join(",") + "\n");
  }

  async function onFile(file: File | undefined) {
    if (!file) return;
    setProblem(null); setResult(null); setErrors([]); setRows([]); setFileName(file.name); setPhase("reading");
    try {
      let table: unknown[][];
      if (/\.xlsx$/i.test(file.name)) {
        const { default: readXlsxFile } = await import("read-excel-file");
        table = (await readXlsxFile(file)) as unknown[][];
      } else if (/\.(csv|txt)$/i.test(file.name)) {
        table = parseCsv(await file.text());
      } else throw new Error("Upload an Excel file (.xlsx) or a CSV file. For an older .xls file, save it as .xlsx first.");
      const read = readSheet(table);
      if (!read.data.length) throw new Error("The file has no rows. The first row must be the headings.");
      if (read.data.length > MAX_ROWS) throw new Error(`A file can have up to ${MAX_ROWS} employees. Split it and import in parts.`);
      if (read.headings.length > 400) throw new Error("The file has too many columns.");
      setSheet(read);
      setTargets(autoMatch(fields, read.headings, remembered));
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
        for (const [k, v] of Object.entries(r.v)) {
          if (k.startsWith("leave:")) (o.leave ??= {})[k.slice(6)] = v; else o[k] = v;
        }
        return o;
      });
      setHeld(split.map((r) => ({ line: r.line, raw: r.raw, extras: r.extras })));

      // An employee number used twice in the file is caught by the database inside each chunk; across chunks here.
      const seen = new Map<string, number>();
      for (const r of parsed) { const c = String(r.code ?? "").toLowerCase(); if (c) seen.set(c, (seen.get(c) ?? 0) + 1); }
      const found = new Map<number, string[]>();
      for (let i = 0; i < parsed.length; i += CHUNK) {
        const res = await checkOpening(asOf, parsed.slice(i, i + CHUNK).map((r) => ({ ...r, _row: Number(r._row) })));
        if (res.error) throw new Error(res.error);
        for (const e of res.errors ?? []) found.set(e.row, [e.message]);
      }
      for (const r of parsed) {
        const c = String(r.code ?? "").toLowerCase();
        if (c && (seen.get(c) ?? 0) > 1) {
          const have = found.get(Number(r._row)) ?? [];
          if (!have.some((m) => m.includes("more than once"))) found.set(Number(r._row), [...have, "Employee number appears more than once in the file"]);
        }
      }
      setErrors([...found.entries()].sort((a, b) => a[0] - b[0]).map(([row, m]) => ({ row, message: m.join("; ") })));
      setOkCount(parsed.length - found.size);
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
    const good = rows.filter((r) => !bad.has(r._row));
    const started = await startOpening(fileName, good.length);
    if (started.error || !started.job) { setProblem(started.error ?? "Could not start the import."); setPhase("checked"); return; }
    let imported = 0, failed = 0;
    const all: OpeningErrors = [];
    for (let i = 0; i < good.length; i += CHUNK) {
      const res = await openingChunk(started.job, asOf, good.slice(i, i + CHUNK).map((r) => ({ ...r, _row: Number(r._row) })));
      if (res.error) {
        failed += good.length - i;
        all.push({ row: 0, message: `Stopped at row ${good[i]._row}: ${res.error}. Rows from here on were not imported.` });
        break;
      }
      imported += res.imported ?? 0; failed += res.failed ?? 0; all.push(...(res.errors ?? []));
      setProgress(Math.min(100, Math.round(((i + CHUNK) / good.length) * 100)));
    }
    // every row as received, with why it was left out, and the details of the columns we have no field for
    const why = new Map<number, string>();
    for (const e of [...errors, ...all]) if (e.row) why.set(e.row, e.message);
    const stopped = all.find((e) => e.row === 0);
    const sent = new Set(good.slice(0, imported + failed).map((r) => r._row));
    const codes = new Map(rows.map((r) => [Number(r._row), String(r.code ?? "")]));
    const keep: KeptRow[] = held.map((h) => {
      const note = why.get(h.line) ?? (stopped && !sent.has(String(h.line)) ? stopped.message : undefined);
      return { line: h.line, raw: h.raw, outcome: note ? "error" : "saved", note, code: codes.get(h.line), extras: h.extras };
    });
    setKept(keep);
    for (const part of inParts(keep, 200)) {
      const k = await keepImport(started.job, "opening", sheet.headings, targets, part);
      if (k.error) { setProblem(`The extra columns were not all kept: ${k.error} Import the same file again.`); break; }
    }
    await saveMatching("opening", matchingMap(sheet.headings, targets));
    setResult({ imported, failed: failed + errors.length, errors: [...errors, ...all].sort((a, b) => a.row - b.row) });
    setPhase("done");
  }

  const errorTable = (list: OpeningErrors) => (
    <div className="max-h-96 overflow-y-auto rounded-md border border-cx-line">
      <Table head={[{ label: "Row" }, { label: "What to fix" }]}>
        {list.slice(0, 500).map((e, i) => <tr key={i}><td className={`${td} tabular-nums`}>{e.row || ""}</td><td className={td}>{e.message}</td></tr>)}
      </Table>
    </div>
  );
  const errorsCsv = (list: OpeningErrors) => download("opening-balance-errors.csv", "Row,What to fix\n" + list.map((e) => `${e.row},${csvCell(e.message)}`).join("\n") + "\n");
  const busy = phase === "reading" || phase === "importing";

  return (
    <div className="space-y-5">
      <div className="rounded-lg border border-cx-line bg-cx-card p-5">
        <p className="text-[14px] font-medium text-cx-text">1. Tell us when Eternity starts paying</p>
        <label htmlFor="ob-month" className={`${labelCls} mt-3`}>First month paid in Eternity</label>
        <input id="ob-month" type="month" value={month} disabled={busy} onChange={(e) => setMonth(e.target.value)} className={`${inputBase} w-auto`} />
        <p className="mt-2 text-[13px] text-cx-muted">
          Figures are for the months of this tax year before that month. They are counted once: importing a person again replaces their figures.
          If Eternity has already run payroll for a person before that month, their row is refused.
        </p>
      </div>

      <div className="rounded-lg border border-cx-line bg-cx-card p-5">
        <p className="text-[14px] font-medium text-cx-text">2. Get the template and fill it</p>
        <p className="mt-1 text-[13px] text-cx-muted">
          One row per employee, matched by Employee number.{" "}
          {mayPay && "Salary so far is the taxable salary paid from April up to the month before. Put income and tax from an earlier employer in this tax year in the last two columns. Tax already deducted is taken off what is still to be deducted. PF, ESI and Professional Tax so far are kept for your records. The last three columns are optional: the ESI wage paid in April to September and in October to March (so ESI carries on to the end of the contribution period), and the gross salary of October up to the month before you start (for half-yearly Professional Tax, as in Tamil Nadu). "}
          {mayLeave && leaveTypes.length > 0 && "Leave columns hold the balance on the day you import: the days still available now. For monthly-accrual leave types, the figure replaces what has accrued so far."}
        </p>
        <button type="button" onClick={template} className={`${btnGhost} mt-3`}>Download template (CSV)</button>
      </div>

      <div className="rounded-lg border border-cx-line bg-cx-card p-5">
        <p className="text-[14px] font-medium text-cx-text">3. Choose your file</p>
        <p className="mt-1 text-[13px] text-cx-muted">Excel (.xlsx) or CSV. The file is read in your browser and checked before anything is saved.</p>
        <label htmlFor="ob-file" className="sr-only">File</label>
        <input id="ob-file" type="file" accept=".xlsx,.csv,.txt" disabled={busy} className={`${inputCls} mt-3 max-w-md`} onChange={(e) => onFile(e.target.files?.[0])} />
        {phase === "reading" && <p className="mt-3 text-[13px] text-cx-muted">Reading and checking {fileName}</p>}
        {problem && <p role="alert" className="mt-3 text-[13px] text-cx-bad">{problem}</p>}
      </div>

      {phase === "matching" && (
        <div className="rounded-lg border border-cx-line bg-cx-card p-5">
          <p className="mb-3 text-[14px] font-medium text-cx-text">Match the columns</p>
          <ColumnMatch fields={fields} sheet={sheet} targets={targets} onChange={setTargets} />
          {missing.length > 0 && <p role="alert" className="mt-3 text-[13px] text-cx-bad">Choose the column for {missing.map((m) => m.label).join(" and ")}.</p>}
          <div className="mt-4 flex gap-2">
            <button type="button" disabled={missing.length > 0} onClick={check} className={btnPrimary}>Check the rows</button>
            <button type="button" onClick={() => { setPhase("idle"); setSheet({ headings: [], data: [] }); }} className={btnGhost}>Start again</button>
          </div>
        </div>
      )}

      {phase === "checked" && (
        <div className="rounded-lg border border-cx-line bg-cx-card p-5">
          <p className="text-[14px] font-medium text-cx-text">4. Check and import</p>
          <p className="mt-1 text-[13.5px] text-cx-text-2">{rows.length} rows in {fileName}: <strong>{okCount} ready</strong>{errors.length ? `, ${errors.length} with problems` : ""}.</p>
          {errors.length > 0 && (
            <div className="mt-3 space-y-2">
              <p className="text-[13px] text-cx-muted">Rows with problems are left out. Fix them in your file and import them again.</p>
              {errorTable(errors)}
              <button type="button" onClick={() => errorsCsv(errors)} className={btnGhost}>Download this list</button>
            </div>
          )}
          <div className="mt-4 flex gap-2">
            <button type="button" disabled={!okCount} onClick={run} className={btnPrimary}>Import {okCount} row{okCount === 1 ? "" : "s"}</button>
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
          <p className="mt-1 text-[13.5px] text-cx-text-2"><strong>{result.imported}</strong> row{result.imported === 1 ? "" : "s"} saved{result.failed ? `, ${result.failed} not saved` : ""}.</p>
          {problem && <p role="alert" className="mt-2 text-[13px] text-cx-bad">{problem}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className={btnGhost} onClick={() => downloadCsv("received.csv", receivedCsv(sheet.headings, kept))}>What we received</button>
            {kept.some((k) => k.note) && <button type="button" className={btnGhost} onClick={() => downloadCsv("left-out.csv", receivedCsv(sheet.headings, kept, true))}>What was left out</button>}
          </div>
          {result.errors.length > 0 && (
            <div className="mt-3 space-y-2">{errorTable(result.errors)}<button type="button" onClick={() => errorsCsv(result.errors)} className={btnGhost}>Download this list</button></div>
          )}
          <div className="mt-4 flex gap-2">
            <Link href="/payroll" className={btnPrimary}>Open payroll</Link>
            <button type="button" onClick={() => { setPhase("idle"); setRows([]); setResult(null); }} className={btnGhost}>Import another file</button>
          </div>
        </div>
      )}
    </div>
  );
}
