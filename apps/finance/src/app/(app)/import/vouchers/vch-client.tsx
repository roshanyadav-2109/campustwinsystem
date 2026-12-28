"use client";
import { useState } from "react";
import { parseDelimited } from "@/lib/bank/csv";
import { readXlsx } from "@/lib/bank/xlsx";
import { toCsv } from "@/lib/csv";
import { FIELDS, FORMAT_HELP, FORMAT_LABEL, LAYOUT_OF, DOC_TYPES, TEMPLATES, autoMap, applyMap, applyRemembered, vchTargets, type Format, type Layout } from "@/lib/vch-import";
import { inParts, matchingMap, readSheet, safeValue } from "@/lib/columns";
import { keptOpen, keptRows, saveMatching } from "../keep-actions";
import { stageVouchers } from "./actions";
import { Section, btnGhost, btnPrimary, inputCls, labelCls } from "@/components/ui";

type Acc = { id: number; code: string; name: string; root_type: string };

// Step 1: choose the tool and the file. Step 2: check the column map (pre-filled from the header names). Step 3: stage; the review page opens.
export function VoucherUpload({ accounts, remembered }: { accounts: Acc[]; remembered: Record<string, Record<string, string>> }) {
  const [out, setOut] = useState<number[]>([]);
  const [format, setFormat] = useState<Format>("busy");
  const [layout, setLayout] = useState<Layout>("lines");
  const [rows, setRows] = useState<string[][] | null>(null);
  const [fileName, setFileName] = useState("");
  const [map, setMap] = useState<Record<string, number>>({});
  const [fixedType, setFixedType] = useState("");
  const [sales, setSales] = useState("");
  const [purchase, setPurchase] = useState("");
  const [create, setCreate] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  function guess(headers: string[], f: Format) {
    const r = applyRemembered(headers, autoMap(headers, f), remembered[f] ?? {});
    setMap(r.map); setOut(r.out);
  }
  function pick(f: Format) { setFormat(f); setLayout(LAYOUT_OF[f]); if (rows) guess(rows[0], f); }
  async function read(file: File | undefined) {
    if (!file) return;
    setMsg(null); setBusy(true);
    try {
      const sheet = readSheet(/\.xlsx$/i.test(file.name) ? await readXlsx(await file.arrayBuffer()) : parseDelimited(await file.text()));
      if (!sheet.data.length) { setMsg("The file has no rows below the header."); setBusy(false); return; }
      if (sheet.headings.length > 400) { setMsg("The file has too many columns."); setBusy(false); return; }
      const r = [sheet.headings, ...sheet.data.map((d) => d.cells)];
      setRows(r); setFileName(file.name); guess(sheet.headings, format);
    } catch { setMsg("The file could not be read. Use CSV or Excel (.xlsx)."); }
    setBusy(false);
  }
  function template() {
    const t = TEMPLATES[layout];
    const url = URL.createObjectURL(new Blob([toCsv(t.head, t.sample)], { type: "text/csv" }));
    const a = document.createElement("a"); a.href = url; a.download = `vouchers-${layout}-template.csv`; a.click(); URL.revokeObjectURL(url);
  }
  async function stage() {
    if (!rows) return;
    setMsg(null);
    const need = FIELDS.filter((f) => f.need?.includes(layout) && !(map[f.key] >= 0));
    if (need.length) { setMsg(`Choose a column for: ${need.map((f) => f.label).join(", ")}.`); return; }
    if (layout === "lines" && !(map.debit >= 0) && !(map.credit >= 0) && !(map.amount >= 0)) { setMsg("Choose the Debit and Credit columns (or one Amount column with a Dr / Cr marker)."); return; }
    if (layout === "docs" && !(map.type >= 0) && !fixedType) { setMsg("The file has no type column. Say what the rows are."); return; }
    setBusy(true);
    const res = await stageVouchers(format, layout, fileName, applyMap(rows, map, fixedType), { sales_account: sales ? Number(sales) : null, purchase_account: purchase ? Number(purchase) : null, create_parties: create });
    if (res?.error || !res?.go) { setMsg(res?.error ?? "The file could not be read."); setBusy(false); return; }
    // the file as received, every column of it
    const headings = rows[0], targets = vchTargets(headings, map, out);
    const f = await keptOpen("vouchers", fileName, headings, targets, Number(res.go.split("/").pop()));
    let bad = f.error;
    const all = rows.slice(1).map((r, i) => ({ line: i + 2, raw: headings.map((h, n) => safeValue(h, r[n] ?? "").slice(0, 4000)) }));
    for (const part of f.data ? inParts(all, 1000) : []) bad = bad ?? (await keptRows(f.data!, part)).error;
    if (bad) { setMsg(`The file was not kept: ${bad} Cancel that import and choose the file again.`); setBusy(false); return; }
    await saveMatching(`vouchers:${format}`, matchingMap(headings, targets));
    window.location.assign(res.go);
  }
  const headers = rows?.[0] ?? [];
  const income = accounts.filter((a) => a.root_type === "income"), expense = accounts.filter((a) => a.root_type === "expense");
  return (
    <Section title="Choose the file" desc="Excel or CSV. Up to 5,000 rows at a time. Every row is checked and problems are listed; good rows are imported, the rest are left out.">
      <div className="grid gap-3 md:grid-cols-3">
        <div><label htmlFor="vfmt" className={labelCls}>Exported from</label>
          <select id="vfmt" value={format} onChange={(e) => pick(e.target.value as Format)} className={inputCls}>{(Object.keys(FORMAT_LABEL) as Format[]).map((f) => <option key={f} value={f}>{FORMAT_LABEL[f]}</option>)}</select></div>
        <div><label htmlFor="vlay" className={labelCls}>Each row is</label>
          <select id="vlay" value={layout} onChange={(e) => setLayout(e.target.value as Layout)} className={inputCls}>
            <option value="lines">One ledger line of a voucher (day book)</option><option value="docs">One invoice or bill line (register)</option></select></div>
        <div><label htmlFor="vfile" className={labelCls}>File</label><input id="vfile" type="file" accept=".csv,.txt,.xlsx" disabled={busy} onChange={(e) => read(e.target.files?.[0])} className={inputCls} /></div>
      </div>
      <p className="mt-2 text-[13px] text-cx-muted">{FORMAT_HELP[format]}</p>
      <button type="button" onClick={template} className={`${btnGhost} mt-2`}>Download a template</button>

      {rows && (
        <div className="mt-5 space-y-4">
          <div>
            <p className="text-[13.5px] font-medium text-cx-text">Match the columns</p>
            <p className="text-[12.5px] text-cx-muted">Filled in from the header names in {fileName}. Change any that look wrong; leave a field on &ldquo;not in the file&rdquo; when there is no such column. Fields marked * are needed.</p>
            <div className="mt-3 grid gap-3 md:grid-cols-3">
              {FIELDS.map((f) => (
                <div key={f.key}><label htmlFor={`m-${f.key}`} className={labelCls}>{f.label}</label>
                  <select id={`m-${f.key}`} required={!!f.need?.includes(layout)} value={(map[f.key] ?? -1) < 0 && f.need?.includes(layout) ? "" : (map[f.key] ?? -1)} onChange={(e) => setMap({ ...map, [f.key]: e.target.value === "" ? -1 : Number(e.target.value) })} className={inputCls}>
                    <option value={f.need?.includes(layout) ? "" : -1}>not in the file</option>{headers.map((h, i) => <option key={i} value={i}>{h || `Column ${i + 1}`}</option>)}</select></div>
              ))}
            </div>
          </div>
          {headers.some((_, i) => !Object.values(map).includes(i)) && (
            <div>
              <p className="text-[13.5px] font-medium text-cx-text">Other columns</p>
              <div className="mt-2 grid gap-3 md:grid-cols-3">
                {headers.map((h, i) => Object.values(map).includes(i) ? null : (
                  <div key={i}><label htmlFor={`o-${i}`} className={labelCls}>{h}</label>
                    <select id={`o-${i}`} value={out.includes(i) ? "out" : "extra"} onChange={(e) => setOut(e.target.value === "out" ? [...out, i] : out.filter((n) => n !== i))} className={inputCls}>
                      <option value="extra">Keep with the import</option><option value="out">Leave out</option></select></div>
                ))}
              </div>
            </div>
          )}
          {layout === "docs" && (
            <div className="grid gap-3 md:grid-cols-3">
              {!(map.type >= 0) && <div><label htmlFor="vfix" className={labelCls}>These rows are</label>
                <select id="vfix" value={fixedType} onChange={(e) => setFixedType(e.target.value)} className={inputCls}><option value="">Choose</option>{DOC_TYPES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></div>}
              <div><label htmlFor="vsa" className={labelCls}>Sales account when a row has none</label>
                <select id="vsa" value={sales} onChange={(e) => setSales(e.target.value)} className={inputCls}><option value="">Choose</option>{income.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}</select></div>
              <div><label htmlFor="vpa" className={labelCls}>Purchase account when a row has none</label>
                <select id="vpa" value={purchase} onChange={(e) => setPurchase(e.target.value)} className={inputCls}><option value="">Choose</option>{expense.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}</select></div>
              <label className="flex items-center gap-2 text-[13.5px] md:col-span-3"><input type="checkbox" checked={create} onChange={(e) => setCreate(e.target.checked)} />Add customers and vendors that are not in the books yet</label>
            </div>
          )}
          <div className="flex items-center gap-3">
            <button type="button" onClick={stage} disabled={busy} className={btnPrimary}>{busy ? "Checking" : `Check ${rows.length - 1} rows`}</button>
            <span className="text-[12.5px] text-cx-muted">Nothing is posted yet. The next page shows what will happen.</span>
          </div>
        </div>
      )}
      {busy && !rows && <p className="mt-2 text-[13px] text-cx-muted">Reading the file.</p>}
      {msg && <p role="alert" className="mt-3 text-[13px] text-cx-bad">{msg}</p>}
    </Section>
  );
}
