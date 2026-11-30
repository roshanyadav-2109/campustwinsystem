"use client";
import { useState } from "react";
import { parseDelimited } from "@/lib/bank/csv";
import { readXlsx } from "@/lib/bank/xlsx";
import { rowsToObjects, CSV_TEMPLATES, toCsv } from "@/lib/csv";
import { stageCsv } from "./actions";
import { Section, btnGhost, inputCls, labelCls } from "@/components/ui";

// Upload boxes. A Tally file goes to /api/import/tally as it is (the database reads it); a CSV or Excel file is read here
// and sent as rows, so a bad row shows up in the review list instead of failing the whole file.
export function TallyUpload() {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  async function go(file: File | undefined) {
    if (!file) return;
    setBusy(true); setMsg(null);
    try {
      const r = await fetch(`/api/import/tally?name=${encodeURIComponent(file.name)}`, { method: "POST", body: file });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.batch) { setMsg(j.error ?? "The file could not be read."); setBusy(false); return; }
      window.location.assign(`/import/${j.batch}`);
    } catch { setMsg("Upload failed. Check your connection and try again."); setBusy(false); }
  }
  return (
    <Section title="Tally XML" desc="Export from TallyPrime or Tally.ERP 9 (Gateway of Tally, Export, Masters and Vouchers, format XML). Ledgers, opening balances and vouchers are read; nothing is posted until you confirm.">
      <label htmlFor="tally" className={labelCls}>Tally XML file</label>
      <input id="tally" type="file" accept=".xml,text/xml,application/xml" disabled={busy} onChange={(e) => go(e.target.files?.[0])} className={inputCls} />
      {busy && <p className="mt-2 text-[13px] text-cx-muted">Reading the file. Large files take a little while.</p>}
      {msg && <p role="alert" className="mt-2 text-[13px] text-cx-bad">{msg}</p>}
    </Section>
  );
}

export function CsvUpload({ defaultFy }: { defaultFy: string }) {
  const [kind, setKind] = useState<"chart" | "parties" | "opening">("chart");
  const [fy, setFy] = useState(defaultFy);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  async function go(file: File | undefined) {
    if (!file) return;
    setBusy(true); setMsg(null);
    try {
      const rows = /\.xlsx$/i.test(file.name) ? await readXlsx(await file.arrayBuffer()) : parseDelimited((await file.text()).replace(/^﻿/, ""));
      const res = await stageCsv(kind, kind === "opening" ? fy : null, file.name, rowsToObjects(rows));
      if (res?.error) { setMsg(res.error); setBusy(false); return; }
      if (res?.go) window.location.assign(res.go);
    } catch { setMsg("The file could not be read. Use CSV or Excel (.xlsx)."); setBusy(false); }
  }
  function sample() {
    const t = CSV_TEMPLATES[kind];
    const url = URL.createObjectURL(new Blob([toCsv(t.head, t.sample)], { type: "text/csv" }));
    const a = document.createElement("a"); a.href = url; a.download = `${kind}-template.csv`; a.click(); URL.revokeObjectURL(url);
  }
  return (
    <Section title="CSV or Excel" desc="Chart of accounts, customers and vendors, or opening balances. Every row is checked; rows with problems are listed and left out.">
      <div className="grid gap-3 md:grid-cols-3">
        <div><label htmlFor="ckind" className={labelCls}>What is in the file</label>
          <select id="ckind" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)} className={inputCls}>
            <option value="chart">Chart of accounts</option><option value="parties">Customers and vendors</option><option value="opening">Opening balances</option></select></div>
        {kind === "opening" && <div><label htmlFor="cfy" className={labelCls}>Financial year</label><input id="cfy" value={fy} onChange={(e) => setFy(e.target.value)} pattern="\d{4}-\d{2}" className={inputCls} /></div>}
        <div><label htmlFor="cfile" className={labelCls}>File</label><input id="cfile" type="file" accept=".csv,.txt,.xlsx" disabled={busy} onChange={(e) => go(e.target.files?.[0])} className={inputCls} /></div>
      </div>
      <button type="button" onClick={sample} className={`${btnGhost} mt-3`}>Download a template</button>
      {busy && <p className="mt-2 text-[13px] text-cx-muted">Reading the file.</p>}
      {msg && <p role="alert" className="mt-2 text-[13px] text-cx-bad">{msg}</p>}
    </Section>
  );
}
