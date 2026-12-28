"use client";
import { useState } from "react";
import { parseDelimited } from "@/lib/bank/csv";
import { readXlsx } from "@/lib/bank/xlsx";
import { CSV_TEMPLATES, aliasesFor, toCsv } from "@/lib/csv";
import { autoMatch, inParts, matchingMap, missingFields, readSheet, splitRows, type Field, type Sheet } from "@/lib/columns";
import { keptOpen, keptRows, saveMatching } from "./keep-actions";
import { ColumnMatch } from "@/components/import/column-match";
import { stageCsv } from "./actions";
import { Section, btnGhost, btnPrimary, inputCls, labelCls } from "@/components/ui";

type Kind = "chart" | "parties" | "opening";
const NEEDED: Record<Kind, string[]> = { chart: ["code", "name", "type"], parties: ["name"], opening: ["account"] };
const LABEL: Record<string, string> = { code: "Code", name: "Name", type: "Type", parent: "Parent code", account_type: "Account type", group: "Is a group", tally_group: "Tally group",
  kind: "Customer or vendor", gstin: "GSTIN", state: "State", email: "Email", phone: "Phone", address: "Address", account: "Account code", party: "Customer or vendor name",
  debit: "Debit", credit: "Credit", memo: "Note" };
const fieldsOf = (kind: Kind): Field[] => [...CSV_TEMPLATES[kind].head, ...(kind === "chart" ? ["tally_group"] : [])]
  .map((k) => ({ key: k, label: LABEL[k] ?? k, required: NEEDED[kind].includes(k), aliases: [k, ...aliasesFor(k)] }));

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

export function CsvUpload({ defaultFy, remembered }: { defaultFy: string; remembered: Record<Kind, Record<string, string>> }) {
  const [kind, setKind] = useState<Kind>("chart");
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [targets, setTargets] = useState<string[]>([]);
  const [fileName, setFileName] = useState("");
  const [fy, setFy] = useState(defaultFy);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  async function go(file: File | undefined) {
    if (!file) return;
    setBusy(true); setMsg(null); setSheet(null);
    try {
      const read = readSheet(/\.xlsx$/i.test(file.name) ? await readXlsx(await file.arrayBuffer()) : parseDelimited(await file.text()));
      if (!read.data.length) setMsg("The file has no rows.");
      else if (read.headings.length > 400) setMsg("The file has too many columns.");
      else { setSheet(read); setFileName(file.name); setTargets(autoMatch(fieldsOf(kind), read.headings, remembered[kind])); }
    } catch { setMsg("The file could not be read. Use CSV or Excel (.xlsx)."); }
    setBusy(false);
  }
  async function stage() {
    if (!sheet) return;
    setBusy(true); setMsg(null);
    try {
      const rows = splitRows(sheet, targets);
      const res = await stageCsv(kind, kind === "opening" ? fy : null, fileName, rows.map((r) => r.v));
      if (res?.error || !res?.go) { setMsg(res?.error ?? "The file could not be read."); setBusy(false); return; }
      // the file as received, every column of it
      const f = await keptOpen(kind, fileName, sheet.headings, targets, Number(res.go.split("/").pop()));
      let bad = f.error;
      for (const part of f.data ? inParts(rows.map((r) => ({ line: r.line, raw: r.raw })), 1000) : []) bad = bad ?? (await keptRows(f.data!, part)).error;
      if (bad) { setMsg(`The file was not kept: ${bad} Cancel that import and choose the file again.`); setBusy(false); return; }
      await saveMatching(kind, matchingMap(sheet.headings, targets));
      window.location.assign(res.go);
    } catch { setMsg("The connection was lost. Try again."); setBusy(false); }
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
          <select id="ckind" value={kind} onChange={(e) => { setKind(e.target.value as Kind); setSheet(null); }} className={inputCls}>
            <option value="chart">Chart of accounts</option><option value="parties">Customers and vendors</option><option value="opening">Opening balances</option></select></div>
        {kind === "opening" && <div><label htmlFor="cfy" className={labelCls}>Financial year</label><input id="cfy" value={fy} onChange={(e) => setFy(e.target.value)} pattern="\d{4}-\d{2}" className={inputCls} /></div>}
        <div><label htmlFor="cfile" className={labelCls}>File</label><input id="cfile" type="file" accept=".csv,.txt,.xlsx" disabled={busy} onChange={(e) => go(e.target.files?.[0])} className={inputCls} /></div>
      </div>
      <button type="button" onClick={sample} className={`${btnGhost} mt-3`}>Download a template</button>
      {sheet && (
        <div className="mt-4 space-y-3">
          <ColumnMatch fields={fieldsOf(kind)} sheet={sheet} targets={targets} onChange={setTargets} />
          {missingFields(fieldsOf(kind), targets).length > 0 && <p role="alert" className="text-[13px] text-cx-bad">Choose the column for {missingFields(fieldsOf(kind), targets).map((m) => m.label).join(", ")}.</p>}
          <button type="button" disabled={busy || missingFields(fieldsOf(kind), targets).length > 0} onClick={stage} className={btnPrimary}>Check {sheet.data.length} rows</button>
        </div>
      )}
      {busy && <p className="mt-2 text-[13px] text-cx-muted">Reading the file.</p>}
      {msg && <p role="alert" className="mt-2 text-[13px] text-cx-bad">{msg}</p>}
    </Section>
  );
}
