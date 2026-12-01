"use client";
import { useState } from "react";
import { parseCsv, headerKey, IMPORT_FIELDS, IMPORT_SAMPLE, csvLine } from "@/lib/csv-e";
import { btnGhost, btnPrimary, inputCls, labelCls } from "@/components/ui";

type Summary = { counts: Record<string, number>; problems: { row_no: number; status: string; error: string | null }[] };
const MAX_ROWS = 200;       // rows per request
const MAX_BYTES = 200_000;   // and bytes per request: the server reads each part within a tiny CPU budget

async function call(body: unknown): Promise<{ ok: boolean; data: Record<string, unknown> }> {
  const r = await fetch("/api/import", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = (await r.json().catch(() => ({}))) as Record<string, unknown>;
  return { ok: r.ok, data };
}

// Pick a CSV or JSON file, check it (nothing is created yet), then import. Big files go in small parts.
export function ImportForm() {
  const [source, setSource] = useState("import");
  const [file, setFile] = useState<{ name: string; rows: Record<string, unknown>[]; ignored: string[] } | null>(null);
  const [batch, setBatch] = useState<number | null>(null);
  const [sum, setSum] = useState<Summary | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);

  async function pick(f: File | null) {
    setBatch(null); setSum(null); setMsg(null); setFile(null);
    if (!f) return;
    if (f.size > 8 * 1024 * 1024) return setMsg({ tone: "bad", text: "The file is larger than 8 MB. Split it and import the parts one after the other." });
    const text = await f.text();
    let rows: Record<string, unknown>[] = [];
    let ignored: string[] = [];
    if (/\.json$/i.test(f.name)) {
      try {
        const j = JSON.parse(text);
        const list = Array.isArray(j) ? j : Array.isArray(j?.tickets) ? j.tickets : null;
        if (!list) throw new Error();
        rows = list.filter((x: unknown) => x && typeof x === "object").map((o: Record<string, unknown>) => {
          const out: Record<string, unknown> = {};
          for (const [k, v] of Object.entries(o)) { const kk = headerKey(k); if ((IMPORT_FIELDS as readonly string[]).includes(kk) || kk === "answers") out[kk] = v; else if (!ignored.includes(k)) ignored.push(k); }
          return out;
        });
      } catch { return setMsg({ tone: "bad", text: "That file is not a list of tickets in JSON." }); }
    } else {
      const grid = parseCsv(text);
      if (grid.length < 2) return setMsg({ tone: "bad", text: "The file needs a header row and at least one ticket." });
      const keys = grid[0].map(headerKey);
      ignored = grid[0].filter((_, i) => !(IMPORT_FIELDS as readonly string[]).includes(keys[i])).filter(Boolean);
      rows = grid.slice(1).map((r) => {
        const o: Record<string, unknown> = {};
        keys.forEach((k, i) => { if ((IMPORT_FIELDS as readonly string[]).includes(k) && o[k] === undefined) o[k] = (r[i] ?? "").trim(); });
        return o;
      });
    }
    if (rows.length === 0) return setMsg({ tone: "bad", text: "No tickets found in the file." });
    if (rows.length > 5000) return setMsg({ tone: "bad", text: "At most 5,000 tickets in one import. Split the file." });
    setFile({ name: f.name, rows, ignored });
  }

  async function check() {
    if (!file) return;
    setBusy("Checking"); setMsg(null); setSum(null);
    let b: number | null = null;
    const parts: Record<string, unknown>[][] = [];
    let cur: Record<string, unknown>[] = [], bytes = 0;
    for (const row of file.rows) {
      const n = JSON.stringify(row).length;
      if (cur.length && (cur.length >= MAX_ROWS || bytes + n > MAX_BYTES)) { parts.push(cur); cur = []; bytes = 0; }
      cur.push(row); bytes += n;
    }
    if (cur.length) parts.push(cur);
    for (const rows of parts) {
      const r = await call({ action: "stage", source, file_name: file.name, batch: b, rows });
      if (!r.ok) { setBusy(null); return setMsg({ tone: "bad", text: String(r.data.error ?? "Could not check the file.") }); }
      b = Number(r.data.batch);
    }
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
    const s = await call({ action: "summary", batch });
    setBusy(null);
    if (s.ok) setSum(s.data as unknown as Summary);
    setMsg({ tone: "ok", text: `Imported ${done} ticket${done === 1 ? "" : "s"}.` });
  }

  async function cancel() {
    if (batch) await call({ action: "cancel", batch });
    setBatch(null); setSum(null); setFile(null); setMsg({ tone: "ok", text: "Cancelled. Nothing was created." });
  }

  const ready = sum?.counts?.ready ?? 0;
  const sample = csvLine(IMPORT_SAMPLE.head) + "\r\n" + csvLine(IMPORT_SAMPLE.row) + "\r\n";
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="imp-src" className={labelCls}>Where the tickets come from</label>
          <input id="imp-src" value={source} onChange={(e) => setSource(e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 30))} className={inputCls} placeholder="old-helpdesk" />
          <p className="mt-1 text-[12px] text-cx-muted">A short name (small letters, numbers, dashes). Together with each ticket&apos;s own reference it stops the same ticket being imported twice.</p>
        </div>
        <div>
          <label htmlFor="imp-file" className={labelCls}>File (.csv or .json)</label>
          <input id="imp-file" type="file" accept=".csv,.json,text/csv,application/json" onChange={(e) => void pick(e.target.files?.[0] ?? null)} className="block w-full text-[13px] text-cx-text-2" />
          <p className="mt-1 text-[12px] text-cx-muted"><a className="font-medium text-cx-link hover:underline" href={`data:text/csv;charset=utf-8,${encodeURIComponent(sample)}`} download="eternity-desk-import-sample.csv">Download a sample file</a></p>
        </div>
      </div>

      {file && (
        <div className="rounded-md border border-cx-line bg-cx-raised p-3 text-[13px] text-cx-text-2">
          <p><span className="font-medium text-cx-text">{file.name}</span>: {file.rows.length} ticket{file.rows.length === 1 ? "" : "s"} found.</p>
          {file.ignored.length > 0 && <p className="mt-1 text-cx-muted">Columns not used: {file.ignored.slice(0, 12).join(", ")}.</p>}
          {!batch && <div className="mt-3"><button type="button" onClick={() => void check()} disabled={!!busy || !source} className={btnGhost}>{busy ?? "Check the file"}</button></div>}
        </div>
      )}

      {sum && (
        <div className="rounded-md border border-cx-line p-3 text-[13px] text-cx-text-2">
          <p className="font-medium text-cx-text">Check result</p>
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
            {ready > 0 && <button type="button" onClick={() => void run()} disabled={!!busy} className={btnPrimary}>{busy ?? `Import ${ready} ticket${ready === 1 ? "" : "s"}`}</button>}
            <button type="button" onClick={() => void cancel()} disabled={!!busy} className={btnGhost}>{ready > 0 ? "Cancel" : "Close"}</button>
          </div>
          <p className="mt-2 text-[12px] text-cx-muted">Imported tickets send no emails or webhooks and keep their original dates and status. Open ones count their response time from the original date, so they may show as overdue at once. An import cannot be undone from here.</p>
        </div>
      )}
      {msg && <p role="status" className={`text-[13px] ${msg.tone === "bad" ? "text-cx-bad" : "text-cx-text-2"}`}>{msg.text}</p>}
    </div>
  );
}
