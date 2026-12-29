"use client";
import { useMemo, useState } from "react";
import { ActionForm, Submit, type ActionResult } from "@/components/action-form";
import { lineWrap, lineHead, lineRow, lineCell, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet } from "@/components/ui";

type Opt = { id: number; name: string };
type Acc = Opt & { code: string };
type Action = (prev: ActionResult, f: FormData) => Promise<ActionResult>;
const r2 = (n: number) => Math.round(n * 100) / 100;
const num = (s: string) => { const n = Number((s || "").replace(/,/g, "")); return Number.isFinite(n) ? n : 0; };
const fmt = (n: number) => n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const RATES = ["0", "5", "12", "18", "28"];

// Contra: money moved between two bank or cash accounts (cash deposited, cash withdrawn, bank to bank).
export function ContraForm({ action, cashAccounts, costCentres, funds, initial }: {
  action: Action; cashAccounts: Opt[]; costCentres: Opt[]; funds: Opt[];
  initial: { id?: number; date: string; amount?: number | null; from?: number | null; to?: number | null; reference?: string | null; narration?: string | null; fund_id?: number | null; cost_centre_id?: number | null };
}) {
  return (
    <ActionForm action={action} className="space-y-5">
      {initial.id && <input type="hidden" name="id" value={initial.id} />}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div><label htmlFor="date" className={labelCls}>Date</label><input id="date" name="date" type="date" required defaultValue={initial.date} className={inputCls} /></div>
        <div>
          <label htmlFor="cash_account_id" className={labelCls}>Money leaves</label>
          <select id="cash_account_id" name="cash_account_id" required defaultValue={initial.from ?? ""} className={inputCls}><option value="" disabled>Choose</option>{cashAccounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
        </div>
        <div>
          <label htmlFor="to_account_id" className={labelCls}>Money goes into</label>
          <select id="to_account_id" name="to_account_id" required defaultValue={initial.to ?? ""} className={inputCls}><option value="" disabled>Choose</option>{cashAccounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
        </div>
        <div><label htmlFor="amount" className={labelCls}>Amount (₹)</label><input id="amount" name="amount" inputMode="decimal" required defaultValue={initial.amount ?? ""} className={`${inputCls} text-right tabular-nums`} /></div>
        <div className="lg:col-span-2"><label htmlFor="reference" className={labelCls}>Reference (cheque, slip or transfer number)</label><input id="reference" name="reference" maxLength={80} defaultValue={initial.reference ?? ""} className={inputCls} /></div>
        {funds.length > 0 && (
          <div><label htmlFor="fund_id" className={labelCls}>Fund (optional)</label>
            <select id="fund_id" name="fund_id" defaultValue={initial.fund_id ?? ""} className={inputCls}><option value="">None</option>{funds.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></div>
        )}
        {costCentres.length > 0 && (
          <div><label htmlFor="cost_centre_id" className={labelCls}>Department (optional)</label>
            <select id="cost_centre_id" name="cost_centre_id" defaultValue={initial.cost_centre_id ?? ""} className={inputCls}><option value="">None</option>{costCentres.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
        )}
      </div>
      <div><label htmlFor="narration" className={labelCls}>Note (optional)</label><textarea id="narration" name="narration" rows={2} maxLength={500} defaultValue={initial.narration ?? ""} className={inputCls} /></div>
      <div className="flex flex-wrap gap-2">
        <button type="submit" name="then" value="post" className={btnPrimary}>Save and post</button>
        <Submit className={btnGhost} pending="Saving">Save as draft</Submit>
      </div>
    </ActionForm>
  );
}

type Item = { description: string; account: string; qty: string; rate: string; tax: string; cc: string };
export type NoteInitial = { id?: number; date: string; party_id?: number | null; original_id?: number | null; reference?: string | null; narration?: string | null; fund_id?: number | null; items?: Item[] };

// Credit note (to a customer) or debit note (to a vendor): corrects an invoice or bill; reduces what is due on it.
export function NoteForm({ kind, action, initial, parties, accounts, originals, costCentres, funds }: {
  kind: "credit_note" | "debit_note"; action: Action; initial: NoteInitial;
  parties: Opt[]; accounts: Acc[]; originals: { id: number; number: string; party_id: number; total: number }[];
  costCentres: Opt[]; funds: Opt[];
}) {
  const credit = kind === "credit_note";
  const [party, setParty] = useState(initial.party_id ? String(initial.party_id) : "");
  const [items, setItems] = useState<Item[]>(initial.items?.length ? initial.items : [{ description: "", account: "", qty: "1", rate: "", tax: "0", cc: "" }]);
  const set = (i: number, k: keyof Item, v: string) => setItems((xs) => xs.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  const total = useMemo(() => r2(items.reduce((s, it) => { const a = r2(num(it.qty) * num(it.rate)); return s + a + r2(a * num(it.tax) / 100); }, 0)), [items]);
  const docs = originals.filter((o) => String(o.party_id) === party);
  return (
    <ActionForm action={action} className="space-y-5">
      <input type="hidden" name="kind" value={kind} />
      {initial.id && <input type="hidden" name="id" value={initial.id} />}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="lg:col-span-2">
          <label htmlFor="party_id" className={labelCls}>{credit ? "Customer" : "Supplier"}</label>
          <select id="party_id" name="party_id" value={party} onChange={(e) => setParty(e.target.value)} required className={inputCls}><option value="" disabled>Choose</option>{parties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
        </div>
        <div><label htmlFor="date" className={labelCls}>Date</label><input id="date" name="date" type="date" required defaultValue={initial.date} className={inputCls} /></div>
        <div>
          <label htmlFor="original_id" className={labelCls}>Corrects {credit ? "invoice" : "bill"}</label>
          <select id="original_id" name="original_id" defaultValue={initial.original_id ?? ""} key={party} className={inputCls}>
            <option value="">Not linked</option>
            {docs.map((d) => <option key={d.id} value={d.id}>{d.number} (₹{fmt(d.total)})</option>)}
          </select>
        </div>
        <div className="lg:col-span-2"><label htmlFor="reference" className={labelCls}>Reference</label><input id="reference" name="reference" maxLength={80} defaultValue={initial.reference ?? ""} className={inputCls} /></div>
        {funds.length > 0 && (
          <div><label htmlFor="fund_id" className={labelCls}>Fund (optional)</label>
            <select id="fund_id" name="fund_id" defaultValue={initial.fund_id ?? ""} className={inputCls}><option value="">None</option>{funds.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></div>
        )}
      </div>
      <div>
        <p className="mb-2 text-[13px] font-medium text-cx-text-2">{credit ? "What you are giving back or reducing" : "What you are returning or reducing"}</p>
        <div className={lineWrap}>
          <table className="w-full text-[13.5px] sm:min-w-[760px]">
            <thead className={lineHead}>
              <tr className="border-b border-cx-line bg-cx-raised text-left text-[12.5px] text-cx-muted">
                <th className="px-2 py-2 font-medium">Description</th><th className="px-2 py-2 font-medium">Account</th>
                <th className="w-20 px-2 py-2 text-right font-medium">How many</th><th className="w-32 px-2 py-2 text-right font-medium">Rate (₹)</th>
                <th className="w-24 px-2 py-2 font-medium">GST</th>{costCentres.length > 0 && <th className="w-36 px-2 py-2 font-medium">Department</th>}<th className="w-10" />
              </tr>
            </thead>
            <tbody className="divide-y divide-cx-line">
              {items.map((it, i) => (
                <tr key={i} className={lineRow}>
                  <td data-label="Description" className={`${lineCell} max-sm:col-span-2`}><input aria-label={`Line ${i + 1} description`} name="item_description" value={it.description} onChange={(e) => set(i, "description", e.target.value)} maxLength={300} className={inputCls} /></td>
                  <td data-label="Account" className={`${lineCell} max-sm:col-span-2`}><select aria-label={`Line ${i + 1} account`} name="item_account" value={it.account} onChange={(e) => set(i, "account", e.target.value)} className={inputCls}><option value="">Choose</option>{accounts.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}</select></td>
                  <td data-label="How many" className={`${lineCell}`}><input aria-label={`Line ${i + 1} quantity`} name="item_qty" inputMode="decimal" value={it.qty} onChange={(e) => set(i, "qty", e.target.value)} className={`${inputCls} text-right tabular-nums`} /></td>
                  <td data-label="Rate (₹)" className={`${lineCell}`}><input aria-label={`Line ${i + 1} rate`} name="item_rate" inputMode="decimal" value={it.rate} onChange={(e) => set(i, "rate", e.target.value)} className={`${inputCls} text-right tabular-nums`} /></td>
                  <td data-label="GST" className={`${lineCell}`}><select required aria-label={`Line ${i + 1} GST`} name="item_tax" value={it.tax} onChange={(e) => set(i, "tax", e.target.value)} className={inputCls}>{RATES.map((r) => <option key={r} value={r}>{r}%</option>)}</select></td>
                  {costCentres.length > 0
                    ? <td data-label="Department" className={`${lineCell}`}><select aria-label={`Line ${i + 1} cost centre`} name="item_cc" value={it.cc} onChange={(e) => set(i, "cc", e.target.value)} className={inputCls}><option value="">None</option>{costCentres.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></td>
                    : <td className="hidden"><input type="hidden" name="item_cc" value="" /></td>}
                  <td data-label="" className={`${lineCell} text-center max-sm:col-span-2 max-sm:text-right max-sm:before:hidden`}>{items.length > 1 && <button type="button" aria-label={`Remove line ${i + 1}`} onClick={() => setItems((xs) => xs.filter((_, j) => j !== i))} className={btnQuiet}>Remove</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
          <button type="button" onClick={() => setItems((xs) => [...xs, { description: "", account: "", qty: "1", rate: "", tax: xs[xs.length - 1]?.tax ?? "0", cc: "" }])} className={btnGhost}>Add line</button>
          <p className="text-[14px] font-semibold tabular-nums text-cx-text">Total with tax ₹{fmt(total)}</p>
        </div>
      </div>
      <div><label htmlFor="narration" className={labelCls}>Reason (optional)</label><textarea id="narration" name="narration" rows={2} maxLength={500} defaultValue={initial.narration ?? ""} className={inputCls} /></div>
      <div className="flex flex-wrap gap-2">
        <button type="submit" name="then" value="post" className={btnPrimary}>Save and post</button>
        <Submit className={btnGhost} pending="Saving">Save as draft</Submit>
      </div>
    </ActionForm>
  );
}
