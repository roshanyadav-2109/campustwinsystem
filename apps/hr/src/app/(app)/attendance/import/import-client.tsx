"use client";
import { useMemo, useState } from "react";
import { startImport, importChunk, finishImportStep } from "../../time-actions";
import { MAX_ROWS, parseCsv, tableToRows, readStamp, type Order } from "@/lib/punch-file";
import { receivedCsv } from "@/lib/columns";
import { downloadCsv } from "@/lib/download";

// Punch file import. The file is read in the browser, never uploaded: the person
// maps the columns, sees a preview, and the rows go to the database in chunks.
// The day statuses are worked out once, when the last chunk is in.

const inputBase = "w-full rounded-md border border-cx-line-strong bg-cx-card px-2.5 py-1.5 text-[13.5px] text-cx-text outline-none focus:border-cx-text focus:ring-1 focus:ring-cx-text";
const label = "mb-1 block text-[12.5px] font-medium text-cx-text-2";
const btn = "inline-flex h-8 shrink-0 items-center justify-center rounded-md bg-cx-text px-3 text-[13px] font-medium text-white hover:bg-black disabled:opacity-50";
const CHUNK = 1000;

export function ImportClient() {
  const [file, setFile] = useState("");
  const [rows, setRows] = useState<string[][]>([]);
  const [header, setHeader] = useState(true);
  const [codeCol, setCodeCol] = useState(0);
  const [stampCol, setStampCol] = useState(1);
  const [timeCol, setTimeCol] = useState(-1);   // -1: date and time are in one column
  const [order, setOrder] = useState<Order>("dmy");
  const [label2, setLabel] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [result, setResult] = useState<{ rows: number; matched: number; added: number; days: number; unknown: string[]; skipped: number } | null>(null);

  const cols = rows[0]?.length ?? 0;
  const names = useMemo(() => Array.from({ length: cols }, (_, i) => (header && rows[0]?.[i]) || `Column ${i + 1}`), [rows, header, cols]);
  const body = header ? rows.slice(1) : rows;

  const parsed = useMemo(() => {
    const out: { code: string; at: string }[] = [];
    let bad = 0;
    for (const r of body) {
      const code = (r[codeCol] ?? "").trim();
      const at = readStamp(r, stampCol, timeCol, order);
      if (code && at) out.push({ code, at }); else bad++;
    }
    return { out, bad };
  }, [body, codeCol, stampCol, timeCol, order]);

  const unused = names.filter((_, i) => i !== codeCol && i !== stampCol && i !== timeCol);
  const leftOut = (unknown: string[]) => {
    const list = body.flatMap((r) => {
      const code = (r[codeCol] ?? "").trim();
      const note = !code ? "No employee code" : !readStamp(r, stampCol, timeCol, order) ? "Date or time cannot be read" : unknown.includes(code) ? "Unknown code" : "";
      return note ? [{ raw: r, note }] : [];
    });
    downloadCsv("punches-left-out.csv", receivedCsv(names, list));
  };

  async function onFile(f: File | undefined) {
    setResult(null); setNote(""); setRows([]);
    if (!f) return;
    if (/\.xls$/i.test(f.name)) { setNote("This is an older Excel file (.xls). In Excel choose Save as and pick Excel Workbook (.xlsx) or CSV, then pick that file here."); return; }
    if (f.size > 40 * 1024 * 1024) { setNote("This file is over 40 MB. Export a shorter period."); return; }
    let r: string[][];
    try {
      if (/\.xlsx$/i.test(f.name)) {
        const { default: readXlsxFile } = await import("read-excel-file");
        r = tableToRows((await readXlsxFile(f)) as unknown[][]);
      } else r = parseCsv(await f.text());
    } catch {
      setNote("This file could not be read. Check that it is an Excel workbook (.xlsx) or a CSV file.");
      return;
    }
    if (r.length < 1) { setNote("The file is empty."); return; }
    setFile(f.name); setRows(r);
    const h = r[0].some((x) => /[a-z]{3,}/i.test(x) && !/\d{1,2}:\d{2}/.test(x));
    setHeader(h);
    const lower = r[0].map((x) => x.toLowerCase());
    const find = (re: RegExp, d: number) => { const i = lower.findIndex((x) => re.test(x)); return i >= 0 ? i : d; };
    setCodeCol(find(/user|emp|code|id|badge|card/, 0));
    const dt = find(/date.?time|time.?stamp|punch|datetime|log/, -1);
    if (dt >= 0) { setStampCol(dt); setTimeCol(-1); }
    else { const d = find(/date|day/, 1); const t = find(/^time|punch.?time|in.?time/, -1); setStampCol(d); setTimeCol(t >= 0 && t !== d ? t : -1); }
  }

  async function run() {
    setBusy(true); setNote(""); setResult(null);
    try {
      const mapping = { code: names[codeCol], at: names[stampCol], time: timeCol >= 0 ? names[timeCol] : "", order, header: String(header) };
      const s = await startImport(file, label2, mapping);
      if (s.error || !s.id) throw new Error(s.error ?? "The import could not start. Please try again.");
      let matched = 0, added = 0, total = 0;
      const unknown = new Set<string>();
      for (let i = 0; i < parsed.out.length; i += CHUNK) {
        setProgress(`Sending rows ${i + 1} to ${Math.min(i + CHUNK, parsed.out.length)} of ${parsed.out.length}`);
        const r = await importChunk(s.id, parsed.out.slice(i, i + CHUNK));
        if (r.error) throw new Error(r.error);
        matched += r.matched ?? 0; added += r.added ?? 0; total += r.rows ?? 0;
        (r.unknown ?? []).forEach((u) => unknown.size < 50 && unknown.add(u));
      }
      // The days are worked out a few at a time, so a month for a large staff never hits the database time limit.
      let days = 0, guard = 0;
      for (;;) {
        const f = await finishImportStep(s.id);
        if (f.error) throw new Error(f.error);
        days += f.rows ?? 0;
        setProgress(`Working out each day: ${f.daysDone ?? 0} of ${f.daysTotal ?? 0} days`);
        if (f.done) break;
        if (++guard > 400) throw new Error("This file is taking too long. Import a shorter period.");
      }
      setResult({ rows: total, matched, added, days, unknown: [...unknown], skipped: parsed.bad });
      setProgress("");
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Something went wrong.");
      setProgress("");
    } finally { setBusy(false); }
  }

  const sel = (value: number, set: (n: number) => void, id: string, allowNone?: string) => (
    <select id={id} value={value} onChange={(e) => set(Number(e.target.value))} className={inputBase}>
      {allowNone && <option value={-1}>{allowNone}</option>}
      {names.map((n, i) => <option key={i} value={i}>{n}</option>)}
    </select>
  );

  return (
    <div className="space-y-4">
      <div>
        <label htmlFor="pf" className={label}>Punch file from the machine software (Excel, CSV or text)</label>
        <input id="pf" type="file" accept=".xlsx,.csv,.txt,.dat,.xls" onChange={(e) => onFile(e.target.files?.[0])} className="block text-[13.5px] text-cx-text-2" />
        <p className="mt-1 text-[12.5px] text-cx-muted">The file stays on this computer. Only the employee code and punch time are sent. Excel workbooks (.xlsx) are read from their first sheet.</p>
      </div>
      {note && <p role="alert" className="text-[13.5px] text-cx-bad">{note}</p>}

      {rows.length > 0 && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div><label htmlFor="c-code" className={label}>Employee code</label>{sel(codeCol, setCodeCol, "c-code")}</div>
            <div><label htmlFor="c-at" className={label}>{timeCol >= 0 ? "Date" : "Date and time"}</label>{sel(stampCol, setStampCol, "c-at")}</div>
            <div><label htmlFor="c-time" className={label}>Time (if separate)</label>{sel(timeCol, setTimeCol, "c-time", "In the same column")}</div>
            <div>
              <label htmlFor="c-order" className={label}>Dates are written as</label>
              <select id="c-order" value={order} onChange={(e) => setOrder(e.target.value as Order)} className={inputBase}>
                <option value="dmy">Day / Month / Year</option><option value="mdy">Month / Day / Year</option><option value="ymd">Year-Month-Day</option>
              </select>
            </div>
          </div>
          <label className="flex items-center gap-2 text-[13.5px] text-cx-text-2"><input type="checkbox" checked={header} onChange={(e) => setHeader(e.target.checked)} className="h-4 w-4 accent-cx-text" /> The first row is a heading</label>

          <div className="overflow-x-auto rounded-md border border-cx-line">
            <table className="w-full text-[13px]">
              <thead><tr className="border-b border-cx-line text-left text-cx-muted"><th className="px-3 py-2 font-medium">Code</th><th className="px-3 py-2 font-medium">Read as (India time)</th><th className="px-3 py-2 font-medium">In the file</th></tr></thead>
              <tbody className="divide-y divide-cx-line">
                {body.slice(0, 8).map((r, i) => {
                  const ok = readStamp(r, stampCol, timeCol, order);
                  return (
                    <tr key={i}>
                      <td className="px-3 py-1.5 text-cx-text">{r[codeCol]}</td>
                      <td className="px-3 py-1.5 tabular-nums">{ok ? ok.replace("T", " ").slice(0, 16) : <span className="text-cx-bad">Cannot read this</span>}</td>
                      <td className="px-3 py-1.5 text-cx-muted">{r.join(", ").slice(0, 80)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="text-[13.5px] text-cx-text-2">
            <b className="font-semibold text-cx-text">{parsed.out.length.toLocaleString("en-IN")}</b> punches can be imported{parsed.bad ? `; ${parsed.bad.toLocaleString("en-IN")} rows cannot be read and will be skipped` : ""}.
            {parsed.out.length > MAX_ROWS - 1 && " Only the first 200,000 rows are read; import a shorter period."}
          </p>
          <div className="grid items-end gap-3 sm:grid-cols-[minmax(0,320px)_auto]">
            <div><label htmlFor="c-label" className={label}>Name for this import (optional)</label><input id="c-label" value={label2} onChange={(e) => setLabel(e.target.value)} maxLength={80} placeholder="Main gate machine, November" className={inputBase} /></div>
            <button type="button" data-twin="punch-run" onClick={run} disabled={busy || !parsed.out.length} className={btn}>{busy ? "Importing" : "Import punches"}</button>
          </div>
          {unused.length > 0 && <p className="text-[13.5px] text-cx-text-2">Not used: {unused.join(", ")}. Keep your file if you need these.</p>}
          {parsed.bad > 0 && <button type="button" onClick={() => leftOut([])} className="text-[13px] font-medium text-cx-link hover:underline">Download the rows that cannot be read</button>}
          {progress && <p role="status" className="text-[13.5px] text-cx-text-2">{progress}</p>}
        </>
      )}

      {result && (
        <div role="status" className="rounded-md border border-cx-line bg-cx-card p-4 text-[13.5px] text-cx-text-2">
          <p><b className="font-semibold text-cx-text">Done.</b> {result.added.toLocaleString("en-IN")} new punches added ({(result.matched - result.added).toLocaleString("en-IN")} were already there), {result.rows - result.matched} rows had a code we do not know, and {result.days} days of attendance were worked out.</p>
          {result.unknown.length > 0 && (
            <p className="mt-2">Unknown codes: <span className="text-cx-text">{result.unknown.join(", ")}</span>. Add these codes to the right people in the Shifts tab, then import the file again.</p>
          )}
          {(result.skipped > 0 || result.unknown.length > 0) && <button type="button" onClick={() => leftOut(result.unknown)} className="mt-2 text-[13px] font-medium text-cx-link hover:underline">What was left out</button>}
        </div>
      )}
    </div>
  );
}
