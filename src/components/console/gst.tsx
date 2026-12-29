"use client";
import { useState } from "react";
import { inputCls, labelCls } from "@/components/console/ui";

const inr = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

/** Add GST or not, and the rate. Unticked, no GST line is shown to anyone. */
export function GstFields({ id, on, pct, onChange, disabled }: { id: string; on: boolean; pct: string; onChange: (on: boolean, pct: string) => void; disabled?: boolean }) {
  return (
    <div className="space-y-3">
      <div><label className="flex items-center gap-2 text-[13.5px] text-cx-text"><input type="checkbox" name="gst" value="1" checked={on} disabled={disabled} onChange={(e) => onChange(e.target.checked, pct)} />Add GST</label></div>
      {on ? <div><label htmlFor={id} className={labelCls}>GST rate (%)</label><input id={id} name="gst_pct" type="number" min={0.01} max={50} step="0.01" required value={pct} disabled={disabled} onChange={(e) => onChange(on, e.target.value)} className={`${inputCls} max-w-[140px]`} /></div>
        : <input type="hidden" name="gst_pct" value={pct} />}
    </div>
  );
}

/** The setting for every recharge. */
export function GstSetting({ on: on0, pct: pct0, edit }: { on: boolean; pct: number; edit: boolean }) {
  const [on, setOn] = useState(on0), [pct, setPct] = useState(String(pct0));
  const tax = on ? Math.round(1000 * (Number(pct) || 0)) / 100 : 0;
  return (
    <>
      <GstFields id="gst-wallet" on={on} pct={pct} disabled={!edit} onChange={(o, p) => { setOn(o); setPct(p); }} />
      <p className="text-[13px] text-cx-text-2">{tax > 0 ? `A recharge of ₹1,000 costs ${inr(1000 + tax)}` : "A recharge of ₹1,000 costs ₹1,000, with no GST line"}</p>
    </>
  );
}

/** One recharge that was paid: what goes to the wallet, the GST on it and what we should have received. */
export function RechargeFields({ rupees, on: on0, pct: pct0 }: { rupees: number | null; on: boolean; pct: number }) {
  const [v, setV] = useState(rupees ? String(rupees) : ""), [on, setOn] = useState(on0), [pct, setPct] = useState(String(pct0));
  const add = Number(v) || 0, tax = on ? Math.round(add * (Number(pct) || 0)) / 100 : 0;
  return (
    <>
      <div><label htmlFor="ai-rupees" className={labelCls}>Goes to the wallet (₹)</label><input id="ai-rupees" name="rupees" type="number" min={1} max={1000000} step="0.01" required value={v} onChange={(e) => setV(e.target.value)} className={inputCls} /></div>
      <GstFields id="ai-gst" on={on} pct={pct} onChange={(o, p) => { setOn(o); setPct(p); }} />
      {add > 0 && (
        <dl className="space-y-1.5 rounded-md bg-cx-raised px-3 py-2.5 text-[13.5px] tabular-nums">
          {tax > 0 && <div className="flex justify-between gap-3"><dt>GST {pct}%</dt><dd>{inr(tax)}</dd></div>}
          <div className="flex justify-between gap-3 font-semibold"><dt>They pay</dt><dd>{inr(add + tax)}</dd></div>
        </dl>
      )}
    </>
  );
}
