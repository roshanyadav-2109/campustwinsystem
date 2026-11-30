"use client";
import { useRef, useState } from "react";
import { prepareReceipt, saveClaim } from "./actions";
import { DOC_MAX_BYTES, DOC_TYPES } from "@/lib/people";
import type { ClaimType } from "@/lib/flow";
import { btnGhost, btnPrimary, btnQuiet, inputCls, labelCls } from "@/components/ui";

type Row = { type_id: string; spent_on: string; description: string; amount: string; receipt_key: string | null; receipt_type: string | null; receipt_name: string | null };
const blank = (today: string): Row => ({ type_id: "", spent_on: today, description: "", amount: "", receipt_key: null, receipt_type: null, receipt_name: null });

// A claim with its expenses. Each receipt is sent straight to private storage; the claim keeps only its key.
export function ClaimForm({ types, today, claimId, purpose: p0, lines: l0 }: {
  types: ClaimType[]; today: string; claimId: number | null; purpose?: string;
  lines?: { type_id: number; spent_on: string; description: string; amount: number; receipt_key: string | null; receipt_type: string | null }[];
}) {
  const [purpose, setPurpose] = useState(p0 ?? "");
  const [rows, setRows] = useState<Row[]>(
    l0?.length ? l0.map((l) => ({ ...l, type_id: String(l.type_id), amount: String(l.amount), receipt_name: l.receipt_key ? "Receipt attached" : null })) : [blank(today)],
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const files = useRef<Record<number, HTMLInputElement | null>>({});
  const set = (i: number, patch: Partial<Row>) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const total = rows.reduce((n, r) => n + (Number(r.amount) || 0), 0);

  async function attach(i: number) {
    const f = files.current[i]?.files?.[0];
    if (!f) return;
    setError(null);
    if (!DOC_TYPES.includes(f.type)) return setError("Upload a PDF, Word file or image (JPEG, PNG, WebP).");
    if (f.size > DOC_MAX_BYTES) return setError("A file can be up to 10 MB.");
    setBusy(true);
    try {
      const p = await prepareReceipt(f.type, f.size);
      if ("error" in p) return setError(p.error);
      const put = await fetch(p.url, { method: "PUT", body: f, headers: { "Content-Type": f.type } });
      if (!put.ok) return setError("The file could not be sent. Please try again.");
      set(i, { receipt_key: p.key, receipt_type: f.type, receipt_name: f.name });
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function send(submit: boolean) {
    setError(null);
    setBusy(true);
    try {
      const res = await saveClaim({
        claimId, purpose, submit,
        lines: rows.map((r) => ({ type_id: Number(r.type_id), spent_on: r.spent_on, description: r.description, amount: Number(r.amount), receipt_key: r.receipt_key, receipt_type: r.receipt_type })),
      });
      if (res?.error) setError(res.error);
      if (res?.ok) window.dispatchEvent(new CustomEvent("eternity:toast", { detail: res.ok }));
      if (res?.go) window.location.assign(res.go);
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  const kind = (id: string) => types.find((t) => String(t.id) === id);
  return (
    <div className="space-y-4">
      <div>
        <label htmlFor="cl-purpose" className={labelCls}>What is this claim for?</label>
        <input id="cl-purpose" value={purpose} onChange={(e) => setPurpose(e.target.value)} maxLength={200} placeholder="For example, Client visit to Pune" className={inputCls} />
      </div>
      {rows.map((r, i) => {
        const t = kind(r.type_id);
        return (
          <div key={i} className="grid gap-3 rounded-md border border-cx-line p-3 sm:grid-cols-6">
            <div className="sm:col-span-2">
              <label className={labelCls}>Kind</label>
              <select value={r.type_id} onChange={(e) => set(i, { type_id: e.target.value })} className={inputCls}>
                <option value="">Choose</option>
                {types.filter((x) => x.active).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
              </select>
            </div>
            <div><label className={labelCls}>Date</label><input type="date" max={today} value={r.spent_on} onChange={(e) => set(i, { spent_on: e.target.value })} className={inputCls} /></div>
            <div><label className={labelCls}>Amount (Rs)</label><input inputMode="decimal" value={r.amount} onChange={(e) => set(i, { amount: e.target.value })} className={inputCls} /></div>
            <div className="sm:col-span-2"><label className={labelCls}>Description</label><input value={r.description} maxLength={200} onChange={(e) => set(i, { description: e.target.value })} className={inputCls} /></div>
            <div className="sm:col-span-4">
              <label className={labelCls}>Receipt {t?.needs_receipt ? (Number(t.receipt_above) > 0 ? `(needed above Rs ${t.receipt_above})` : "(needed)") : "(optional)"}</label>
              <input ref={(el) => { files.current[i] = el; }} type="file" accept={DOC_TYPES.join(",")} onChange={() => attach(i)} className={inputCls} />
              {r.receipt_name && <p className="mt-1 text-[12.5px] text-cx-muted">{r.receipt_name}</p>}
            </div>
            <div className="flex items-end justify-end sm:col-span-2">
              {rows.length > 1 && <button type="button" className={btnQuiet} onClick={() => setRows((x) => x.filter((_, j) => j !== i))}>Remove this expense</button>}
            </div>
          </div>
        );
      })}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={btnGhost} onClick={() => setRows((r) => [...r, blank(today)])} disabled={busy || rows.length >= 50}>Add another expense</button>
        <span className="ml-auto text-[14px] font-medium tabular-nums text-cx-text">Total Rs {total.toLocaleString("en-IN")}</span>
        <button type="button" className={btnGhost} onClick={() => send(false)} disabled={busy}>Save as draft</button>
        <button type="button" className={btnPrimary} onClick={() => send(true)} disabled={busy}>{busy ? "Working" : "Submit for approval"}</button>
      </div>
      {error && <p role="alert" className="text-[13px] text-cx-bad">{error}</p>}
    </div>
  );
}
