"use client";
import { useState } from "react";
import { readStatementFile, sniffKind } from "@/lib/bank/statement";
import { pdfRows, linesToRows, type Line } from "@/lib/bank/pdftable";
import { BANKS, FIELD_LABEL, buildRows, detectHeader, type Field, type Mapping } from "@/lib/bank/maps";
import { importChunk, importDone } from "../actions";
import { Section, btnPrimary, btnGhost, inputBase, labelCls } from "@/components/ui";

const CHUNK = 500;
const FIELDS: Field[] = ["date", "value", "desc", "ref", "debit", "credit", "amount", "drcr", "balance"];

// The file is read and mapped here, in the browser (the Worker only passes chunks to the database). The person sees the columns
// found and a preview before anything is saved; every column can be changed.
export function ImportClient({ bankId, defaultFormat }: { bankId: number; defaultFormat: string }) {
  const [fmt, setFmt] = useState(defaultFormat);
  const [name, setName] = useState("");
  const [grid, setGrid] = useState<string[][] | null>(null);
  const [head, setHead] = useState(0);
  const [map, setMap] = useState<Mapping>({});
  const [msg, setMsg] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [auto, setAuto] = useState(true);
  const [pdfLines, setPdfLines] = useState<Line[] | null>(null);
  const [edges, setEdges] = useState("");

  function remap(rows: string[][], bank: string) {
    const h = detectHeader(rows, bank);
    setGrid(rows);
    if (h) { setHead(h.row); setMap(h.mapping); }
    else { setHead(0); setMap({}); setMsg({ tone: "bad", text: "The columns were not recognised. Choose them below." }); }
  }

  function applyEdges(text: string) {
    setEdges(text);
    if (!pdfLines) return;
    const e = text.split(/[ ,]+/).map(Number).filter((n) => Number.isFinite(n) && n > 0);
    if (e.length) remap(linesToRows(pdfLines, e), fmt);
  }

  async function pick(file: File | undefined) {
    setMsg(null); setGrid(null); setPdfLines(null);
    if (!file) return;
    setName(file.name);
    try {
      if (file.size > 15_000_000) throw new Error("The file is too large (15 MB at most).");
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (sniffKind(bytes) === "pdf") {
        const { readPdfPieces } = await import("@/lib/bank/pdf");
        const r = pdfRows(await readPdfPieces(bytes));
        setPdfLines(r.lines); setEdges(r.edges.join(", "));
        remap(r.rows, fmt);
        setMsg({ tone: "ok", text: "PDF read. The table is rebuilt from the page text, so check the preview and the column edges below before importing." });
        return;
      }
      remap((await readStatementFile(bytes)).rows, fmt);
    } catch (e) {
      setMsg({ tone: "bad", text: e instanceof Error ? e.message : "This file could not be read." });
    }
  }

  const built = grid ? buildRows(grid, head, map) : null;
  const cols = grid ? Math.max(...grid.slice(Math.max(0, head), head + 1).map((r) => r.length), 0) : 0;
  const headerCells = grid?.[head] ?? [];
  const canGo = !!built && built.rows.length > 0 && !busy;

  async function run() {
    if (!built) return;
    setBusy(true); setMsg(null);
    let importId: number | null = null, added = 0, dup = 0, inv = 0;
    for (let i = 0; i < built.rows.length; i += CHUNK) {
      const r = await importChunk(bankId, importId, name, built.rows.slice(i, i + CHUNK));
      if (r.error) { setBusy(false); setMsg({ tone: "bad", text: `Stopped after ${added} new lines: ${r.error}. Press Import again to continue; lines already saved are not added twice.` }); return; }
      importId = r.import_id ?? importId; added += r.added ?? 0; dup += r.duplicates ?? 0; inv += r.invalid ?? 0;
      setMsg({ tone: "ok", text: `Saved ${Math.min(i + CHUNK, built.rows.length)} of ${built.rows.length} lines...` });
    }
    const d = await importDone(bankId, auto);
    setBusy(false);
    setMsg({ tone: "ok", text: `${added} new lines, ${dup} already there${inv ? `, ${inv} not readable` : ""}. ${d?.ok ?? ""}` });
    setGrid(null);
  }

  const note = BANKS.find((b) => b.id === fmt)?.note;
  return (
    <Section>
      <div className="grid gap-3 md:grid-cols-[220px_minmax(0,1fr)]">
        <div>
          <label className={labelCls} htmlFor="fmt">Bank</label>
          <select id="fmt" value={fmt} onChange={(e) => setFmt(e.target.value)} className={`${inputBase} w-full`}>{BANKS.map((b) => <option key={b.id} value={b.id}>{b.label}{b.verified ? "" : " (layout unverified)"}</option>)}</select>
        </div>
        <div>
          <label className={labelCls} htmlFor="file">Statement file (.csv, .txt, .xls, .xlsx, text PDF)</label>
          <input id="file" type="file" accept=".csv,.txt,.xls,.xlsx,.pdf,.htm,.html" onChange={(e) => pick(e.target.files?.[0])} disabled={busy} className="block w-full text-[13.5px]" />
        </div>
      </div>
      {note && <p className="mt-2 text-[12.5px] text-cx-muted">{note} {BANKS.find((b) => b.id === fmt)?.verified ? "" : "This layout is not verified against a real export. "}These layouts are not bank-approved: check the preview before importing. Scanned PDFs (pictures of paper) cannot be read.</p>}
      {msg && <p role={msg.tone === "bad" ? "alert" : "status"} className={`mt-3 text-[13.5px] ${msg.tone === "bad" ? "text-cx-bad" : "text-cx-text-2"}`}>{msg.text}</p>}
      {grid && (
        <div className="mt-4">
          <div className="mb-2 flex flex-wrap items-center gap-2 text-[13px]">
            <label htmlFor="hr" className="text-cx-muted">Header row</label>
            <input id="hr" type="number" min={1} max={Math.min(grid.length, 200)} value={head + 1} onChange={(e) => setHead(Math.max(0, Number(e.target.value) - 1))} className={`${inputBase} w-20`} />
          </div>
          {pdfLines && (
            <div className="mb-3 flex flex-wrap items-center gap-2 text-[13px]">
              <label htmlFor="edges" className="text-cx-muted">Column edges in the PDF (left to right, page units)</label>
              <input id="edges" value={edges} onChange={(e) => applyEdges(e.target.value)} className={`${inputBase} w-full max-w-md`} />
            </div>
          )}
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {FIELDS.map((f) => (
              <div key={f}>
                <label className={labelCls} htmlFor={`m-${f}`}>{FIELD_LABEL[f]}</label>
                <select id={`m-${f}`} value={map[f] ?? ""} onChange={(e) => setMap((m) => { const n = { ...m }; if (e.target.value === "") delete n[f]; else n[f] = Number(e.target.value); return n; })} className={`${inputBase} w-full`}>
                  <option value="">Not in this file</option>
                  {Array.from({ length: cols }, (_, i) => <option key={i} value={i}>{headerCells[i] ? headerCells[i] : `Column ${i + 1}`}</option>)}
                </select>
              </div>
            ))}
          </div>
          {built && (
            <div className="mt-4 overflow-x-auto rounded-md border border-cx-line">
              <table className="w-full text-[13px]">
                <thead><tr className="border-b border-cx-line text-left text-cx-muted"><th className="px-3 py-2">Date</th><th className="px-3 py-2">Description</th><th className="px-3 py-2">Reference</th><th className="px-3 py-2 text-right">Out</th><th className="px-3 py-2 text-right">In</th><th className="px-3 py-2 text-right">Balance</th></tr></thead>
                <tbody className="divide-y divide-cx-line">
                  {built.rows.slice(0, 8).map((r, i) => (
                    <tr key={i}><td className="px-3 py-1.5">{r.d}</td><td className="px-3 py-1.5">{r.t}</td><td className="px-3 py-1.5">{r.r}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums">{r.dr || ""}</td><td className="px-3 py-1.5 text-right tabular-nums">{r.cr || ""}</td><td className="px-3 py-1.5 text-right tabular-nums">{r.b ?? ""}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {built && <p className="mt-2 text-[13px] text-cx-muted">{built.rows.length} lines found{built.skipped ? `, ${built.skipped} other rows skipped (totals, blanks or no amount)` : ""}{built.reversed ? ". The file lists newest first; it is turned around" : ""}. {built.problems.join(" ")}</p>}
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} /> Match to the books afterwards</label>
            <button type="button" data-twin="bank-import-run" className={btnPrimary} disabled={!canGo} onClick={run}>{busy ? "Importing" : `Import ${built?.rows.length ?? 0} lines`}</button>
            <button type="button" className={btnGhost} disabled={busy} onClick={() => setGrid(null)}>Cancel</button>
          </div>
        </div>
      )}
    </Section>
  );
}
