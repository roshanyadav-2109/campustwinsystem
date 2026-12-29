"use client";
import { sectionLabel } from "@/lib/tds-label";
import { useMemo, useState } from "react";
import { ActionForm, type ActionResult } from "@/components/action-form";
import { lineWrap, lineHead, lineRow, lineCell, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet } from "@/components/ui";

type Opt = { id: number; name: string };
type Party = Opt & { state_code: string | null; gstin: string | null; pan: string | null };
type Account = Opt & { code: string };
type Item = { id: number; name: string; hsn_sac: string; uqc: string; category: string; default_rate: number; account_id: number | null };
type Rate = { rate: number; valid_from: string; valid_to: string | null };
type Section = { section_code: string; name: string; old_section: string | null; rate: number; rate_no_pan: number; threshold_single: number | null; threshold_year: number | null; verified: boolean };
type Line = { description: string; account: string; hsn: string; category: string; qty: string; rate: string; tax: string; rcm: string };
export type TaxDocInitial = {
  id?: number; date: string; due_date?: string | null; party_id?: number | null; reference?: string | null; narration?: string | null;
  place_of_supply?: string | null; reverse_charge?: boolean; itc?: string | null; invoice_type?: string; tds_apply?: boolean; tds_section?: string | null; lines?: Line[];
};

const r2 = (n: number) => Math.round(n * 100) / 100;
const fmt = (n: number) => n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const num = (s: string) => { const n = Number((s || "").replace(/,/g, "")); return Number.isFinite(n) ? n : 0; };
const blank = (): Line => ({ description: "", account: "", hsn: "", category: "taxable", qty: "1", rate: "", tax: "0", rcm: "0" });

// Invoice or bill with the tax particulars: HSN/SAC, supply category, place of supply, reverse charge, input credit and TDS.
export function TaxDocForm({ kind, action, preview, initial, parties, accounts, items, rates, sections, orgState, states, categories, invoiceTypes }: {
  kind: "sales_invoice" | "purchase_bill";
  action: (prev: ActionResult, f: FormData) => Promise<ActionResult>;
  preview: (prev: ActionResult, f: FormData) => Promise<ActionResult>;
  initial: TaxDocInitial;
  parties: Party[]; accounts: Account[]; items: Item[]; rates: Rate[]; sections: Section[];
  orgState: string | null; states: [string, string][];
  categories: readonly (readonly [string, string])[]; invoiceTypes: readonly (readonly [string, string])[];
}) {
  const sales = kind === "sales_invoice";
  const [party, setParty] = useState(initial.party_id ? String(initial.party_id) : "");
  const [date, setDate] = useState(initial.date);
  const [pos, setPos] = useState(initial.place_of_supply ?? "");
  const [rc, setRc] = useState(!!initial.reverse_charge);
  const [tds, setTds] = useState(!!initial.tds_apply);
  const [section, setSection] = useState(initial.tds_section ?? "");
  const [lines, setLines] = useState<Line[]>(initial.lines?.length ? initial.lines : [blank()]);
  const p = parties.find((x) => String(x.id) === party);
  const validRates = useMemo(() => rates.filter((r) => r.valid_from <= date && (!r.valid_to || date <= r.valid_to)).map((r) => r.rate).sort((a, b) => a - b), [rates, date]);
  // same rule as the database: sales go inter-state when our state differs from the place of supply; bills when the vendor's state differs
  const inter = sales
    ? !!orgState && !!(pos || p?.state_code || orgState) && orgState !== (pos || p?.state_code || orgState)
    : !!(p?.state_code) && !!(pos || orgState) && p.state_code !== (pos || orgState);
  const t = useMemo(() => {
    let sub = 0, tax = 0, rcmTax = 0;
    for (const l of lines) { const a = r2(num(l.qty) * num(l.rate)); sub += a; tax += r2(a * num(l.tax) / 100); rcmTax += r2(a * num(l.rcm) / 100); }
    return { sub: r2(sub), tax: r2(tax), rcm: r2(rcmTax), total: r2(sub + tax) };
  }, [lines]);
  const set = (i: number, k: keyof Line, v: string) => setLines((xs) => xs.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  const pick = (i: number, id: string) => {
    const it = items.find((x) => String(x.id) === id); if (!it) return;
    setLines((xs) => xs.map((x, j) => (j === i ? { ...x, description: x.description || it.name, hsn: it.hsn_sac, category: it.category, tax: it.category === "taxable" ? String(it.default_rate) : "0", account: it.account_id ? String(it.account_id) : x.account } : x)));
  };
  const sec = sections.find((s) => s.section_code === section);
  const noPan = !!p && !p.pan;

  return (
    <ActionForm action={action} className="space-y-5">
      <input type="hidden" name="kind" value={kind} />
      {initial.id && <input type="hidden" name="id" value={initial.id} />}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="lg:col-span-2">
          <label htmlFor="party_id" className={labelCls}>{sales ? "Customer" : "Supplier"}</label>
          <select id="party_id" name="party_id" value={party} onChange={(e) => setParty(e.target.value)} required className={inputCls}>
            <option value="" disabled>Choose</option>
            {parties.map((x) => <option key={x.id} value={x.id}>{x.name}{x.gstin ? ` (${x.gstin})` : ""}</option>)}
          </select>
        </div>
        <div><label htmlFor="date" className={labelCls}>Date</label><input id="date" name="date" type="date" required value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} /></div>
        <div><label htmlFor="due_date" className={labelCls}>Due by</label><input id="due_date" name="due_date" type="date" defaultValue={initial.due_date ?? ""} className={inputCls} /></div>
        <div>
          <label htmlFor="place_of_supply" className={labelCls}>Place of supply</label>
          <select id="place_of_supply" name="place_of_supply" value={pos} onChange={(e) => setPos(e.target.value)} className={inputCls}>
            <option value="">{sales ? "Customer's state" : "Our state"}</option>
            {states.map(([c, n]) => <option key={c} value={c}>{n}</option>)}
            {sales && <option value="96">Outside India (export)</option>}
          </select>
        </div>
        {sales ? (
          <div>
            <label htmlFor="invoice_type" className={labelCls}>Kind of supply</label>
            <select required id="invoice_type" name="invoice_type" defaultValue={initial.invoice_type ?? "regular"} className={inputCls}>{invoiceTypes.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          </div>
        ) : (
          <div>
            <label htmlFor="itc" className={labelCls}>Input tax credit</label>
            <select id="itc" name="itc" defaultValue={initial.itc ?? ""} className={inputCls}>
              <option value="">As set in tax settings</option><option value="eligible">Claim it</option><option value="ineligible">Do not claim it (cost)</option>
            </select>
          </div>
        )}
        <div className="lg:col-span-2">
          <label htmlFor="reference" className={labelCls}>{sales ? "Reference" : "Vendor's bill number"}</label>
          <input id="reference" name="reference" maxLength={80} defaultValue={initial.reference ?? ""} className={inputCls} />
        </div>
      </div>
      {!sales && (
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-[13.5px] text-cx-text-2">
          <label className="inline-flex items-center gap-2"><input type="checkbox" name="reverse_charge" checked={rc} onChange={(e) => setRc(e.target.checked)} /> Reverse charge: we pay the GST on this bill</label>
        </div>
      )}

      <div>
        <p className="mb-2 text-[13px] font-medium text-cx-text-2">Lines</p>
        <div className={lineWrap}>
          <table className="w-full text-[13.5px] sm:min-w-[980px]">
            <thead className={lineHead}>
              <tr className="border-b border-cx-line bg-cx-raised text-left text-[12.5px] text-cx-muted">
                <th className="px-2 py-2 font-medium">Item and description</th><th className="px-2 py-2 font-medium">Account</th><th className="w-24 px-2 py-2 font-medium">HSN or SAC</th>
                <th className="w-40 px-2 py-2 font-medium">Supply is</th><th className="w-16 px-2 py-2 text-right font-medium">How many</th><th className="w-28 px-2 py-2 text-right font-medium">Rate (₹)</th>
                <th className="w-20 px-2 py-2 font-medium">GST</th>{rc && <th className="w-20 px-2 py-2 font-medium">RCM GST</th>}<th className="w-28 px-2 py-2 text-right font-medium">Amount</th><th className="w-10" />
              </tr>
            </thead>
            <tbody className="divide-y divide-cx-line">
              {lines.map((l, i) => (
                <tr key={i} className={lineRow}>
                  <td data-label="Item and description" className={`${lineCell} max-sm:col-span-2`}>
                    {items.length > 0 && <select aria-label={`Line ${i + 1} item`} defaultValue="" onChange={(e) => pick(i, e.target.value)} className={`${inputCls} mb-1`}><option value="">Pick from item list</option>{items.map((x) => <option key={x.id} value={x.id}>{x.name} ({x.hsn_sac})</option>)}</select>}
                    <input aria-label={`Line ${i + 1} description`} name="item_description" value={l.description} onChange={(e) => set(i, "description", e.target.value)} maxLength={300} className={inputCls} />
                  </td>
                  <td data-label="Account" className={`${lineCell} max-sm:col-span-2`}><select aria-label={`Line ${i + 1} account`} name="item_account" value={l.account} onChange={(e) => set(i, "account", e.target.value)} className={inputCls}><option value="">Choose</option>{accounts.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}</select></td>
                  <td data-label="HSN or SAC" className={`${lineCell}`}><input aria-label={`Line ${i + 1} HSN or SAC`} name="item_hsn" value={l.hsn} onChange={(e) => set(i, "hsn", e.target.value.replace(/\D/g, "").slice(0, 8))} inputMode="numeric" className={inputCls} /></td>
                  <td data-label="Supply is" className={`${lineCell}`}><select required aria-label={`Line ${i + 1} category`} name="item_category" value={l.category} onChange={(e) => setLines((xs) => xs.map((x, j) => (j === i ? { ...x, category: e.target.value, tax: e.target.value === "taxable" ? x.tax : "0" } : x)))} className={inputCls}>{categories.map(([v, n]) => <option key={v} value={v}>{n.split(" (")[0]}</option>)}</select></td>
                  <td data-label="How many" className={`${lineCell}`}><input aria-label={`Line ${i + 1} quantity`} name="item_qty" inputMode="decimal" value={l.qty} onChange={(e) => set(i, "qty", e.target.value)} className={`${inputCls} text-right tabular-nums`} /></td>
                  <td data-label="Rate (₹)" className={`${lineCell}`}><input aria-label={`Line ${i + 1} rate`} name="item_rate" inputMode="decimal" value={l.rate} onChange={(e) => set(i, "rate", e.target.value)} className={`${inputCls} text-right tabular-nums`} /></td>
                  <td data-label="GST" className={`${lineCell}`}>
                    <select aria-label={`Line ${i + 1} GST`} name="item_tax" value={l.tax} disabled={l.category !== "taxable" || (rc && num(l.rcm) > 0)} onChange={(e) => set(i, "tax", e.target.value)} className={inputCls}>
                      <option value="0">0%</option>{validRates.filter((r) => r > 0).map((r) => <option key={r} value={r}>{r}%</option>)}
                    </select>
                    {(l.category !== "taxable" || (rc && num(l.rcm) > 0)) && <input type="hidden" name="item_tax" value="0" />}
                  </td>
                  {rc ? <td data-label="RCM GST" className={`${lineCell}`}><select required aria-label={`Line ${i + 1} reverse-charge GST`} name="item_rcm" value={l.rcm} onChange={(e) => setLines((xs) => xs.map((x, j) => (j === i ? { ...x, rcm: e.target.value, tax: "0" } : x)))} className={inputCls}><option value="0">None</option>{validRates.filter((r) => r > 0).map((r) => <option key={r} value={r}>{r}%</option>)}</select></td>
                    : <td className="hidden"><input type="hidden" name="item_rcm" value="0" /></td>}
                  <td data-label="Amount" className={`${lineCell} text-right tabular-nums text-cx-text`}>{fmt(r2(num(l.qty) * num(l.rate)))}</td>
                  <td data-label="" className={`${lineCell} text-center max-sm:col-span-2 max-sm:text-right max-sm:before:hidden`}>{lines.length > 1 && <button type="button" aria-label={`Remove line ${i + 1}`} onClick={() => setLines((xs) => xs.filter((_, j) => j !== i))} className={btnQuiet}>Remove</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-2 flex flex-wrap items-start justify-between gap-4">
          <button type="button" onClick={() => setLines((xs) => [...xs, { ...blank(), account: xs[xs.length - 1]?.account ?? "" }])} className={btnGhost}>Add line</button>
          <dl className="grid min-w-[280px] grid-cols-[1fr_auto] gap-x-6 gap-y-1 text-[13.5px]">
            <dt className="text-cx-muted">Before tax</dt><dd className="text-right tabular-nums">{fmt(t.sub)}</dd>
            {inter ? <><dt className="text-cx-muted">IGST</dt><dd className="text-right tabular-nums">{fmt(t.tax)}</dd></>
              : <><dt className="text-cx-muted">CGST</dt><dd className="text-right tabular-nums">{fmt(r2(t.tax / 2))}</dd><dt className="text-cx-muted">SGST</dt><dd className="text-right tabular-nums">{fmt(r2(t.tax - r2(t.tax / 2)))}</dd></>}
            {rc && t.rcm > 0 && <><dt className="text-cx-muted">GST we pay on reverse charge</dt><dd className="text-right tabular-nums">{fmt(t.rcm)}</dd></>}
            <dt className="border-t border-cx-line pt-1 font-semibold text-cx-text">Total</dt><dd className="border-t border-cx-line pt-1 text-right font-semibold tabular-nums text-cx-text">₹{fmt(t.total)}</dd>
          </dl>
        </div>
        {party && <p className="mt-1 text-[12.5px] text-cx-muted">{inter ? "Different state: IGST applies." : "Same state: CGST and SGST apply."}{!sales && " Exempt, nil-rated and non-GST lines carry no tax."}</p>}
      </div>

      {!sales && (
        <div className="rounded-md border border-cx-line p-4">
          <label className="inline-flex items-center gap-2 text-[13.5px] font-medium text-cx-text"><input type="checkbox" name="tds_apply" checked={tds} onChange={(e) => setTds(e.target.checked)} /> Deduct tax at source (TDS) from this bill</label>
          {tds && (
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="tds_section" className={labelCls}>Nature of payment</label>
                <select id="tds_section" name="tds_section" value={section} onChange={(e) => setSection(e.target.value)} required className={inputCls}>
                  <option value="" disabled>Choose</option>
                  {sections.map((s) => <option key={s.section_code} value={s.section_code}>{sectionLabel(s)}</option>)}
                </select>
              </div>
              <div className="text-[13px] text-cx-text-2">
                {sec && <p>Rate {sec.rate}%{sec.rate_no_pan ? `, ${sec.rate_no_pan}% without PAN` : ""}. {sec.threshold_single ? `No tax up to ₹${fmt(sec.threshold_single)} a payment unless the year's payments pass ₹${fmt(sec.threshold_year ?? 0)}. ` : sec.threshold_year ? `No tax until the year's payments pass ₹${fmt(sec.threshold_year)}. ` : ""}{!sec.verified && <span className="text-cx-muted">Rates are as of the Finance Act 2025 and not yet confirmed by a CA.</span>}</p>}
                {noPan && <p className="mt-1 text-cx-bad">This supplier has no PAN on file: the higher rate applies. Add it under Tax details of the supplier.</p>}
                <TdsCheck preview={preview} party={party} section={section} date={date} base={t.sub} />
              </div>
            </div>
          )}
        </div>
      )}

      <div>
        <label htmlFor="narration" className={labelCls}>Note</label>
        <textarea id="narration" name="narration" rows={2} maxLength={500} defaultValue={initial.narration ?? ""} className={inputCls} />
      </div>
      <div className="flex flex-wrap gap-2">
        <button name="intent" value="draft" className={btnGhost} formNoValidate>Save as draft</button>
        <button name="intent" value="post" className={btnPrimary}>Post</button>
      </div>
    </ActionForm>
  );
}

// "Check tax" button: asks the database what it would deduct and says why.
function TdsCheck({ preview, party, section, date, base }: { preview: (prev: ActionResult, f: FormData) => Promise<ActionResult>; party: string; section: string; date: string; base: number }) {
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <div className="mt-2">
      <button type="button" className={btnGhost} disabled={!party || !section || base <= 0} onClick={async () => {
        const f = new FormData(); f.set("party_id", party); f.set("section", section); f.set("date", date); f.set("base", String(base));
        const r = await preview(null, f); setMsg(r?.error ?? r?.ok ?? "");
      }}>Check the tax</button>
      {msg && <p className="mt-1 text-cx-text">{msg}</p>}
    </div>
  );
}
