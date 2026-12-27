"use client";
import { useState } from "react";
import { parseCsv, IMPORT_SAMPLE, csvLine } from "@/lib/csv-e";
import { autoMatch, inParts, matchingMap, missingFields, readSheet, splitRows, EXTRA, type Sheet, type Split } from "@/lib/columns";
import { TICKET_FIELDS } from "@/lib/import-fields";
import { readXlsx } from "@/lib/xlsx";
import { ColumnMatch } from "@/components/import/column-match";
import { saveMatching } from "./actions";
import { btnGhost, btnPrimary, inputCls, labelCls } from "@/components/ui";

type Summary = { counts: Record<string, number>; problems: { row_no: number; status: string; error: string | null }[] };
const MAX_ROWS = 200;       // rows per request
const MAX_BYTES = 200_000;   // and bytes per request: the server reads each part within a tiny CPU budget

async function call(body: unknown): Promise<{ ok: boolean; data: Record<string, unknown> }> {
  const r = await fetch("/api/import", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = (await r.json().catch(() => ({}))) as Record<string, unknown>;
  return { ok: r.ok, data };
}

// The check needs a request number on every row: a row without one gets a number made from its own content, so sending the
// same file again brings in nothing twice.
async function ownRef(row: Split, seen: Map<string, number>): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(row.raw)));
  const h = [...new Uint8Array(hash)].slice(0, 12).map((x) => x.toString(16).padStart(2, "0")).join("");
  const n = (seen.get(h) ?? 0) + 1;
  seen.set(h, n);
  return `row-${h}-${n}`;
}

// Pick a file, match its columns, check it (nothing is created yet), then import. Big files go in small parts.
export function ImportForm({ remembered }: { remembered: Record<string, string> }) {
  const [source, setSource] = useState("import");
  const [file, setFile] = useState<{ name: string; sheet: Sheet; answers: unknown[] } | null>(null);
  const [targets, setTargets] = useState<string[]>([]);
  const [batch, setBatch] = useState<number | null>(null);
  const [sum, setSum] = useState<Summary | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  const missing = missingFields(TICKET_FIELDS, targets);

  async function pick(f: File | null) {
    setBatch(null); setSum(null); setMsg(null); setFile(null);
    if (!f) return;
    if (f.size > 8 * 1024 * 1024) return setMsg({ tone: "bad", text: "The file is larger than 8 MB. Split it and import the parts one after the other." });
    let table: unknown[][] = [];
    let answers: unknown[] = [];
    if (/\.json$/i.test(f.name)) {
      try {
        const j = JSON.parse(await f.text());
        const list = Array.isArray(j) ? j : Array.isArray(j?.tickets) ? j.tickets : null;
        if (!list) throw new Error();
        const objects = list.filter((x: unknown) => x && typeof x === "object") as Record<string, unknown>[];
        const keys = [...new Set(objects.flatMap((o) => Object.keys(o)))].filter((k) => k !== "answers");
        answers = objects.map((o) => o.answers);
        table = [keys, ...objects.map((o) => keys.map((k) => (o[k] && typeof o[k] === "object" ? JSON.stringify(o[k]) : o[k])))];
      } catch { return setMsg({ tone: "bad", text: "That file is not a list of requests in JSON." }); }
    } else {
      try { table = /\.xlsx$/i.test(f.name) ? await readXlsx(await f.arrayBuffer()) : parseCsv((await f.text()).replace(/^\uFEFF/, "")); }
      catch { return setMsg({ tone: "bad", text: "The file could not be read. Use CSV, Excel (.xlsx) or JSON." }); }
    }
    const sheet = readSheet(table);
    if (sheet.data.length === 0) return setMsg({ tone: "bad", text: "The file needs a header row and at least one request." });
    if (sheet.data.length > 5000) return setMsg({ tone: "bad", text: "At most 5,000 requests in one import. Split the file." });
    if (sheet.headings.length > 400) return setMsg({ tone: "bad", text: "The file has too many columns." });
    setTargets(autoMatch(TICKET_FIELDS, sheet.headings, remembered));
    setFile({ name: f.name, sheet, answers });
  }

  async function check() {
    if (!file) return;
    setBusy("Checking"); setMsg(null); setSum(null);
    const { sheet } = file;
    const split = splitRows(sheet, targets);
    const seen = new Map<string, number>();
    const items = [] as { send: Record<string, unknown>; keep: Record<string, unknown> }[];
    for (let i = 0; i < split.length; i++) {
      // the matched values as written (line breaks in a description stay)
      const send: Record<string, unknown> = {};
      targets.forEach((t, c) => { const v = (sheet.data[i].cells[c] ?? "").trim(); if (t !== EXTRA && v && split[i].v[t] !== undefined) send[t] = v; });
      if (!send.source_ref) send.source_ref = await ownRef(split[i], seen);
      if (file.answers[i] !== undefined) send.answers = file.answers[i];
      items.push({ send, keep: { line: split[i].line, row_no: i + 1, raw: split[i].raw, extras: split[i].extras } });
    }
    let b: number | null = null;
    for (const part of inParts(items, MAX_ROWS, MAX_BYTES)) {
      const r = await call({ action: "stage", source, file_name: file.name, batch: b, rows: part.map((x) => x.send) });
      if (!r.ok) { setBusy(null); return setMsg({ tone: "bad", text: String(r.data.error ?? "Could not check the file.") }); }
      b = Number(r.data.batch);
      const k = await call({ action: "keep", batch: b, file_name: file.name, headers: sheet.headings, matching: targets, rows: part.map((x) => x.keep) });
      if (!k.ok) { setBusy(null); return setMsg({ tone: "bad", text: String(k.data.error ?? "Could not keep the file.") }); }
    }
    await saveMatching("tickets", matchingMap(sheet.headings, targets));
    const s = await call({ action: "summary", batch: b });
    setBusy(null);
    if (!s.ok) return setMsg({ tone: "bad", text: String(s.data.error ?? "Could not read the summary.") });
    setBatch(b); setSum(s.data as unknown as Summary);
  }

  async function run() {
    if (!batch) return;
    setBusy("Importing"); setMsg(null);
    let done = 0;
    for (let i = 0; i < 400; i++) {
      const r = await call({ action: "commit", batch });
      if (!r.ok) { setBusy(null); return setMsg({ tone: "bad", text: `${String(r.data.error ?? "Stopped.")} ${done} imported so far; you can run it again to continue.` }); }
      done += Number(r.data.done ?? 0);
      setBusy(`Importing, ${done} done`);
      if (Number(r.data.remaining ?? 0) === 0) break;
    }
    const kept = await call({ action: "attach", batch });
    if (!kept.ok) { setBusy(null); return setMsg({ tone: "bad", text: `${done} imported, but the other columns are not on the requests yet. Import the same file again to add them.` }); }
    const details = Number(kept.data.details ?? 0);
    const s = await call({ action: "summary", batch });
    setBusy(null);
    if (s.ok) setSum(s.data as unknown as Summary);
    setMsg({ tone: "ok", text: `Imported ${done} request${done === 1 ? "" : "s"}.${details ? ` ${details} detail${details === 1 ? "" : "s"} kept from other columns.` : ""}` });
  }

  async function cancel() {
    if (batch) await call({ action: "cancel", batch });
    setBatch(null); setSum(null); setFile(null); setMsg({ tone: "ok", text: "Cancelled. Nothing was created." });
  }

  const ready = sum?.counts?.ready ?? 0;
  // requests already here can still take columns they do not have yet
  const addOnly = ready === 0 && (sum?.counts?.duplicate ?? 0) > 0 && targets.includes(EXTRA);
  const sample = csvLine(IMPORT_SAMPLE.head) + "\r\n" + csvLine(IMPORT_SAMPLE.row) + "\r\n";
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="imp-src" className={labelCls}>Where they come from</label>
          <input id="imp-src" value={source} onChange={(e) => setSource(e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 30))} className={inputCls} placeholder="old-helpdesk" />
          <p className="mt-1 text-[12px] text-cx-muted">A short name (small letters, numbers, dashes). With each request&apos;s own number it stops the same one being imported twice.</p>
        </div>
        <div>
          <label htmlFor="imp-file" className={labelCls}>File (.csv, .xlsx or .json)</label>
          <input id="imp-file" type="file" accept=".csv,.xlsx,.json,text/csv,application/json" onChange={(e) => void pick(e.target.files?.[0] ?? null)} className="block w-full text-[13px] text-cx-text-2" />
          <p className="mt-1 text-[12px] text-cx-muted"><a className="font-medium text-cx-link hover:underline" href={`data:text/csv;charset=utf-8,${encodeURIComponent(sample)}`} download="eternity-desk-import-sample.csv">Download a sample file</a></p>
        </div>
      </div>

      {file && (
        <div className="space-y-3 rounded-md border border-cx-line bg-cx-raised p-3 text-[13px] text-cx-text-2">
          <p><span className="font-medium text-cx-text">{file.name}</span>: {file.sheet.data.length} request{file.sheet.data.length === 1 ? "" : "s"} found.</p>
          <ColumnMatch fields={TICKET_FIELDS} sheet={file.sheet} targets={targets} onChange={(t) => { setTargets(t); setBatch(null); setSum(null); }} />
          {missing.length > 0 && <p role="alert" className="text-cx-bad">Choose the column for {missing.map((m) => m.label).join(" and ")}.</p>}
          {!batch && <div><button type="button" onClick={() => void check()} disabled={!!busy || !source || missing.length > 0} className={btnGhost}>{busy ?? "Check the file"}</button></div>}
        </div>
      )}

      {sum && (
        <div className="rounded-md border border-cx-line p-3 text-[13px] text-cx-text-2">
          <p className="font-medium text-cx-text">Result of the check</p>
          <ul className="mt-1 space-y-0.5">
            <li>{ready} ready to import</li>
            {(sum.counts.duplicate ?? 0) > 0 && <li>{sum.counts.duplicate} already imported before (skipped)</li>}
            {(sum.counts.invalid ?? 0) > 0 && <li>{sum.counts.invalid} with a problem (skipped)</li>}
            {(sum.counts.done ?? 0) > 0 && <li>{sum.counts.done} imported</li>}
            {(sum.counts.failed ?? 0) > 0 && <li>{sum.counts.failed} failed while importing</li>}
          </ul>
          {sum.problems.length > 0 && (
            <ul className="mt-2 max-h-48 overflow-y-auto border-t border-cx-line pt-2 text-[12.5px]">
              {sum.problems.map((p) => <li key={p.row_no}>Row {p.row_no}: {p.error ?? p.status}</li>)}
            </ul>
          )}
          <div className="mt-3 flex gap-2">
            {(ready > 0 || addOnly) && <button type="button" onClick={() => void run()} disabled={!!busy} className={btnPrimary}>{busy ?? (addOnly ? "Add the other columns" : `Import ${ready} request${ready === 1 ? "" : "s"}`)}</button>}
            <button type="button" onClick={() => void cancel()} disabled={!!busy} className={btnGhost}>{ready > 0 ? "Cancel" : "Close"}</button>
          </div>
          <p className="mt-2 text-[12px] text-cx-muted">No emails are sent. Old dates and status are kept, so open ones may show as overdue at once. An import cannot be undone.</p>
        </div>
      )}
      {msg && <p role="status" className={`text-[13px] ${msg.tone === "bad" ? "text-cx-bad" : "text-cx-text-2"}`}>{msg.text}</p>}
    </div>
  );
}
