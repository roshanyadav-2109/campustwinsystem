"use client";
import { useState } from "react";
import { ActionForm, Submit } from "@/components/action-form";
import { btnGhost, btnPrimary, btnQuiet, inputCls, labelCls } from "@/components/ui";
import { setOwnDates } from "./actions";

const paise = (v: string) => Math.round(Number(v.replace(/,/g, "") || 0) * 100);
const rupees = (p: number) => (p / 100).toLocaleString("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2 });

export function PartsForm({ source, refId, owed, today }: { source: string; refId: number; owed: number; today: string }) {
  const [parts, setParts] = useState([{ key: 1, amount: "" }, { key: 2, amount: "" }]);
  const left = Math.round(owed * 100) - parts.reduce((n, p) => n + paise(p.amount), 0);
  return (
    <ActionForm action={setOwnDates} className="space-y-4">
      <input type="hidden" name="source" value={source} />
      <input type="hidden" name="ref" value={refId} />
      <div className="space-y-2">
        {parts.map((p, i) => (
          <div key={p.key} className="flex flex-wrap items-end gap-2">
            <div><label htmlFor={`d${p.key}`} className={labelCls}>Part {i + 1} date *</label><input id={`d${p.key}`} name="date" type="date" required min={today} className={inputCls} /></div>
            <div><label htmlFor={`p${p.key}`} className={labelCls}>Amount *</label><input id={`p${p.key}`} name="part" required inputMode="decimal" value={p.amount} className={inputCls}
              onChange={(e) => setParts((x) => x.map((y) => (y.key === p.key ? { ...y, amount: e.target.value } : y)))} /></div>
            {parts.length > 1 && <button type="button" className={`${btnQuiet} h-9`} onClick={() => setParts((x) => x.filter((y) => y.key !== p.key))}>Remove</button>}
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3 text-[13.5px]">
        {parts.length < 24 && <button type="button" className={btnGhost} onClick={() => setParts((x) => [...x, { key: x[x.length - 1].key + 1, amount: "" }])}>Add part</button>}
        <span className={left === 0 ? "text-cx-ok" : "text-cx-bad"}>{left === 0 ? "Adds up" : left > 0 ? `${rupees(left)} still to place` : `${rupees(-left)} too much`}</span>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label htmlFor="od-reason" className={labelCls}>Reason *</label><input id="od-reason" name="reason" required maxLength={300} className={inputCls} /></div>
        <div><label htmlFor="od-by" className={labelCls}>Approved by *</label><input id="od-by" name="approved_by" required maxLength={120} className={inputCls} /></div>
      </div>
      <Submit className={btnPrimary} pending="Saving">Save dates</Submit>
    </ActionForm>
  );
}
