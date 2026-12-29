"use client";
import { useMemo, useState } from "react";
import { ActionForm, Submit, type ActionResult } from "@/components/action-form";
import { inputCls, btnPrimary, btnGhost, btnQuiet } from "@/components/ui";

type Opt = { id: number; name: string };
type Row = { account: string; party: string; debit: string; credit: string };
const r2 = (n: number) => Math.round(n * 100) / 100;
const num = (s: string) => { const n = Number((s || "").replace(/,/g, "")); return Number.isFinite(n) ? n : 0; };
const fmt = (n: number) => n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Opening balances of one financial year: balance sheet accounts only, debits must equal credits to post.
export function OpeningForm({ fy, accounts, parties, initial, save }: {
  fy: string;
  accounts: (Opt & { code: string })[];
  parties: Opt[];
  initial: Row[];
  save: (prev: ActionResult, f: FormData) => Promise<ActionResult>;
}) {
  const [rows, setRows] = useState<Row[]>(initial.length ? initial : [{ account: "", party: "", debit: "", credit: "" }, { account: "", party: "", debit: "", credit: "" }]);
  const t = useMemo(() => ({ dr: r2(rows.reduce((s, x) => s + num(x.debit), 0)), cr: r2(rows.reduce((s, x) => s + num(x.credit), 0)) }), [rows]);
  const set = (i: number, k: keyof Row, v: string) => setRows((xs) => xs.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  return (
    <ActionForm action={save} className="space-y-4">
      <input type="hidden" name="fy" value={fy} />
      <div className="overflow-x-auto rounded-md border border-cx-line">
        <table className="w-full min-w-[640px] text-[13.5px]">
          <thead>
            <tr className="border-b border-cx-line bg-cx-raised text-left text-[12.5px] text-cx-muted">
              <th className="px-2 py-2 font-medium">Account</th><th className="px-2 py-2 font-medium">Customer or supplier (bill-wise)</th>
              <th className="w-32 px-2 py-2 text-right font-medium">Debit (₹)</th><th className="w-32 px-2 py-2 text-right font-medium">Credit (₹)</th><th className="w-10" />
            </tr>
          </thead>
          <tbody className="divide-y divide-cx-line">
            {rows.map((r, i) => (
              <tr key={i}>
                <td className="px-2 py-1.5"><select aria-label={`Row ${i + 1} account`} name="o_account" value={r.account} onChange={(e) => set(i, "account", e.target.value)} className={inputCls}><option value="">Choose</option>{accounts.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}</select></td>
                <td className="px-2 py-1.5"><select aria-label={`Row ${i + 1} party`} name="o_party" value={r.party} onChange={(e) => set(i, "party", e.target.value)} className={inputCls}><option value="">None</option>{parties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></td>
                <td className="px-2 py-1.5"><input aria-label={`Row ${i + 1} debit`} name="o_debit" inputMode="decimal" value={r.debit} onChange={(e) => set(i, "debit", e.target.value)} className={`${inputCls} text-right tabular-nums`} /></td>
                <td className="px-2 py-1.5"><input aria-label={`Row ${i + 1} credit`} name="o_credit" inputMode="decimal" value={r.credit} onChange={(e) => set(i, "credit", e.target.value)} className={`${inputCls} text-right tabular-nums`} /></td>
                <td className="px-2 py-1.5 text-center">{rows.length > 2 && <button type="button" aria-label={`Remove row ${i + 1}`} onClick={() => setRows((xs) => xs.filter((_, j) => j !== i))} className={btnQuiet}>Remove</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button type="button" onClick={() => setRows((xs) => [...xs, { account: "", party: "", debit: "", credit: "" }])} className={btnGhost}>Add row</button>
        <p className={`text-[13.5px] tabular-nums ${t.dr === t.cr && t.dr > 0 ? "text-cx-text-2" : "text-cx-bad"}`}>
          Debits ₹{fmt(t.dr)}, credits ₹{fmt(t.cr)}{t.dr !== t.cr ? `, difference ₹${fmt(Math.abs(r2(t.dr - t.cr)))}` : ""}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="submit" name="then" value="post" className={btnPrimary}>Save and post</button>
        <Submit className={btnGhost} pending="Saving">Save, don't record yet</Submit>
      </div>
    </ActionForm>
  );
}
