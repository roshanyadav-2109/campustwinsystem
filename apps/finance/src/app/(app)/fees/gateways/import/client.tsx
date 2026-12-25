"use client";
import { useState } from "react";
import { parseDelimited } from "@/lib/bank/csv";
import { readXlsx } from "@/lib/bank/xlsx";
import { parseReport } from "@/lib/gateway-parse";
import { btnPrimary, btnGhost, inputCls, labelCls, linkCls } from "@/components/ui";
import { GatewayPanel, when, type GwPayment } from "@/components/gateway-payment";
import { startImport, fetchStep, stageReport, commitStep, cancelGatewayImport } from "./actions";

export type Gateway = { id: number; provider: string; label: string; api: boolean; note: string; ready: boolean };
const Req = () => <span aria-hidden className="text-cx-bad"> *</span>;
const money = (v: unknown) => Number(v ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const review = (batch: number) => window.location.assign(`/fees/gateways/import/${batch}`);

// fetch page after page until the gateway has no more
async function fetchAll(batch: number, email: string, say: (s: string) => void): Promise<string | null> {
  for (let i = 0; i < 1000; i++) {
    const r = await fetchStep(batch, email);
    if (r.error) return r.error;
    if (r.done) return null;
    say(`Fetching: ${r.count ?? 0} payments so far`);
  }
  return "Too many pages. Choose a shorter date range.";
}

export function ImportStart({ gateways, chosen, today, monthAgo, maxDays }: { gateways: Gateway[]; chosen: number | null; today: string; monthAgo: string; maxDays: number }) {
  const [id, setId] = useState(chosen ?? gateways.find((g) => g.ready && g.api)?.id ?? gateways[0]?.id ?? 0);
  const [from, setFrom] = useState(monthAgo);
  const [to, setTo] = useState(today);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [stopped, setStopped] = useState<number | null>(null);
  const g = gateways.find((x) => x.id === Number(id));

  async function fetchNow(e: React.FormEvent) {
    e.preventDefault();
    if (!g) return;
    setError(""); setStopped(null); setBusy("Fetching");
    try {
      const s = await startImport(g.id, "api", from, to, null);
      if (s.error || !s.batch) { setError(s.error ?? "Could not start."); setBusy(""); return; }
      const err = await fetchAll(s.batch, email, setBusy);
      if (err) { setError(err); setStopped(s.batch); setBusy(""); return; }
      review(s.batch);
    } catch { setError("The connection was lost. Try again."); setBusy(""); }
  }

  async function upload(file: File | undefined) {
    if (!file || !g) return;
    setError(""); setStopped(null); setBusy("Reading the file");
    try {
      const rows = /\.xlsx$/i.test(file.name) ? await readXlsx(await file.arrayBuffer()) : parseDelimited(await file.text());
      const out = parseReport(rows);
      if (out.error) { setError(out.error); setBusy(""); return; }
      if (out.records.length > 20000) { setError("At most 20,000 payments in one file. Download a shorter date range."); setBusy(""); return; }
      const s = await startImport(g.id, "csv", null, null, file.name);
      if (s.error || !s.batch) { setError(s.error ?? "Could not start."); setBusy(""); return; }
      for (let i = 0; i < out.records.length; i += 150) {
        setBusy(`Reading: ${i} of ${out.records.length}`);
        const r = await stageReport(s.batch, out.records.slice(i, i + 150), i + 150 >= out.records.length);
        if (r.error) { setError(r.error); setBusy(""); return; }
      }
      review(s.batch);
    } catch { setError("The file could not be read. Use the CSV or Excel report as the gateway gave it."); setBusy(""); }
  }

  return (
    <div className="max-w-3xl">
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="sm:col-span-3">
          <label className={labelCls} htmlFor="gi-g">Gateway<Req /></label>
          <select id="gi-g" value={id} onChange={(e) => { setId(Number(e.target.value)); setError(""); }} className={inputCls} disabled={!!busy}>
            {gateways.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
          </select>
          {g && <p className="mt-1 text-[12.5px] text-cx-muted">{!g.api ? "Payments of this gateway cannot be fetched yet. Upload the report downloaded from it." : !g.ready ? "Save this gateway's keys first, or upload its report." : g.note}</p>}
        </div>
      </div>

      {g?.api && g.ready && (
        <form onSubmit={fetchNow} className="mt-4 grid items-end gap-3 sm:grid-cols-3">
          <div><label className={labelCls} htmlFor="gi-f">From<Req /></label><input id="gi-f" type="date" required value={from} max={to} onChange={(e) => setFrom(e.target.value)} className={inputCls} /></div>
          <div><label className={labelCls} htmlFor="gi-t">To<Req /></label><input id="gi-t" type="date" required value={to} min={from} max={today} onChange={(e) => setTo(e.target.value)} className={inputCls} /></div>
          {g.provider === "easebuzz" && <div><label className={labelCls} htmlFor="gi-e">Easebuzz account email<Req /></label><input id="gi-e" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} /></div>}
          <div><button type="submit" className={btnPrimary} disabled={!!busy}>Fetch payments</button></div>
          <p className="text-[12.5px] text-cx-muted sm:col-span-3">Up to {maxDays} days at a time. Nothing is recorded until you confirm.</p>
        </form>
      )}

      {g && (
        <div className="mt-8">
          <label className={labelCls} htmlFor="gi-file">{g.api && g.ready ? "Or upload the gateway's report (CSV or Excel)" : <>The gateway&apos;s transactions report (CSV or Excel)<Req /></>}</label>
          <input id="gi-file" type="file" accept=".csv,.txt,.xlsx" disabled={!!busy} onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ""; }} className={inputCls} />
        </div>
      )}

      <p aria-live="polite" className="mt-3 text-[13px] text-cx-muted">{busy}</p>
      {error && <p role="alert" className="mt-1 text-[13px] text-cx-bad">{error}{stopped && <> <a className={linkCls} href={`/fees/gateways/import/${stopped}`}>Open this import to continue</a></>}</p>}
    </div>
  );
}

export function ContinueFetch({ batch, easebuzz }: { batch: number; easebuzz: boolean }) {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  async function go(e: React.FormEvent) {
    e.preventDefault(); setError(""); setBusy("Fetching");
    try {
      const err = await fetchAll(batch, email, setBusy);
      if (err) { setError(err); setBusy(""); return; }
      review(batch);
    } catch { setError("The connection was lost. Try again."); setBusy(""); }
  }
  return (
    <form onSubmit={go} className="max-w-md space-y-3">
      <p className="text-[13.5px] text-cx-text-2">The fetch stopped before the end. Nothing has been recorded.</p>
      {easebuzz && <div><label className={labelCls} htmlFor="c-e">Easebuzz account email<Req /></label><input id="c-e" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} /></div>}
      <button type="submit" className={btnPrimary} disabled={!!busy}>Continue fetching</button>
      <p aria-live="polite" className="text-[13px] text-cx-muted">{busy}</p>
      {error && <p role="alert" className="text-[13px] text-cx-bad">{error}</p>}
    </form>
  );
}

export function ConfirmImport({ batch, books, accounts, defaultAccount, fresh, unmatched, errors, started }: {
  batch: number; books: boolean; accounts: { id: number; code: string; name: string }[]; defaultAccount: number | null; fresh: number; unmatched: number; errors: number; started: boolean;
}) {
  const [also, setAlso] = useState(false);
  const [account, setAccount] = useState(defaultAccount ? String(defaultAccount) : "");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const n = fresh + (also ? unmatched : 0) + errors;

  async function go(e: React.FormEvent) {
    e.preventDefault(); setError(""); setBusy("Importing");
    let done = 0;
    try {
      for (let i = 0; i < 1500; i++) {
        const r = await commitStep(batch, also, account ? Number(account) : null, i === 0);
        if (r.error) { setError(r.error); setBusy(""); return; }
        done += r.imported ?? 0;
        if (!r.left) break;
        setBusy(`Importing: ${done} done, ${r.left} to go`);
      }
      review(batch);
    } catch { setError("The connection was lost. What was imported is kept; press the button again for the rest."); setBusy(""); }
  }
  async function cancel() {
    const r = await cancelGatewayImport(batch);
    if (r.error) setError(r.error); else window.location.assign("/fees/gateways/import");
  }
  return (
    <form onSubmit={go} className="mb-4 flex flex-wrap items-end gap-3">
      {books && (
        <div>
          <label className={labelCls} htmlFor="ci-a">Money settles into<Req /></label>
          <select id="ci-a" required value={account} onChange={(e) => setAccount(e.target.value)} className={`${inputCls} min-w-64`}>
            <option value="">Choose the bank account</option>
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}
          </select>
        </div>
      )}
      {unmatched > 0 && (
        <label className="flex h-9 items-center gap-2 text-[13.5px]"><input type="checkbox" checked={also} onChange={(e) => setAlso(e.target.checked)} />
          Also import the {unmatched} unmatched, as &quot;Online fees, unmatched&quot;</label>
      )}
      <button type="submit" className={btnPrimary} disabled={!!busy || n === 0}>Confirm import of {n}</button>
      {!started && <button type="button" className={btnGhost} disabled={!!busy} onClick={cancel}>Cancel import</button>}
      <p aria-live="polite" className="w-full text-[13px] text-cx-muted empty:hidden">{busy}</p>
      {error && <p role="alert" className="w-full text-[13px] text-cx-bad">{error}</p>}
    </form>
  );
}

export type Row = GwPayment & {
  id: number; match: "new" | "existing" | "unmatched" | null; match_note: string | null; outcome: string; error: string | null;
  receipt_id: number | null; voucher_id: number | null; existing_receipt_id: number | null; student: string | null; receipt_no: string | null;
};
const TONE = { new: "bg-[#e7f6ec] text-[#12663a]", existing: "bg-[#eef0f3] text-[#4b5260]", unmatched: "bg-[#fff1dc] text-[#8a5200]", imported: "bg-[#e6efff] text-[#1c4fbf]", error: "bg-[#fdeaea] text-[#a4262c]" };
function Chip({ r }: { r: Row }) {
  const k = r.outcome === "imported" ? "imported" : r.outcome === "error" ? "error" : r.match ?? "unmatched";
  const text = { new: "New", existing: "Already in Finance", unmatched: "Unmatched", imported: "Imported", error: "Not imported" }[k];
  return <span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-[12px] font-medium ${TONE[k]}`}>{text}</span>;
}

export function PaymentRows({ rows }: { rows: Row[] }) {
  const [open, setOpen] = useState<Row | null>(null);
  return (
    <>
      <div className="overflow-x-auto">
        <table className="w-full text-[13.5px]">
          <thead>
            <tr className="border-b border-cx-line text-left">
              {["Date", "Amount", "Payer", "Method", "Gateway id", "Match", "Status"].map((h) => (
                <th key={h} scope="col" className={`whitespace-nowrap px-3 py-2.5 text-[12.5px] font-medium text-cx-muted ${h === "Amount" ? "text-right" : ""}`}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-cx-line">
            {rows.map((r) => {
              const refunded = Number((r.detail?.refunds?.summary as Record<string, unknown> | undefined)?.["Amount refunded"] ?? 0) || Object.keys(r.detail?.refunds ?? {}).length;
              const receipt = r.receipt_id ?? r.existing_receipt_id;
              return (
                <tr key={r.id} onClick={() => setOpen(r)} className="cursor-pointer align-top hover:bg-cx-raised">
                  <td className="whitespace-nowrap px-3 py-2.5 text-cx-text-2">{when(r.paid_at)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{money(r.amount)}{refunded ? <span className="block text-[12px] text-cx-bad">Has a refund</span> : null}</td>
                  <td className="px-3 py-2.5">{r.payer_name ?? r.payer_phone ?? r.payer_email ?? "Not given"}<span className="block text-[12px] text-cx-muted">{r.payer_name ? r.payer_phone ?? r.payer_email : null}</span></td>
                  <td className="px-3 py-2.5 text-cx-text-2">{r.method}</td>
                  <td className="px-3 py-2.5"><button type="button" onClick={(e) => { e.stopPropagation(); setOpen(r); }} aria-haspopup="dialog" className="break-all text-left font-medium text-cx-link hover:underline">{r.payment_id}</button></td>
                  <td className="px-3 py-2.5 text-cx-text-2">{r.student}<span className="block text-[12px] text-cx-muted">{r.match_note}</span></td>
                  <td className="px-3 py-2.5"><Chip r={r} />
                    {receipt ? <a href={`/print/receipt/${receipt}`} onClick={(e) => e.stopPropagation()} className={`mt-1 block text-[12.5px] ${linkCls}`}>{r.receipt_no ?? "Receipt"}</a>
                      : r.voucher_id ? <span className="mt-1 block text-[12.5px] text-cx-muted">Receipt voucher made</span> : null}
                    {r.error && <span className="mt-1 block max-w-64 text-[12px] text-cx-bad">{r.error}</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {open && <GatewayPanel p={open} onClose={() => setOpen(null)} />}
    </>
  );
}
