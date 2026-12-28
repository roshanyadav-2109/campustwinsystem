"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { inputBase, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet } from "@/components/ui";
import { DATASETS, FILTER_OPS, encodeSpec, type Col, type Spec } from "./spec";

// Make your own report: what to count, the columns, filters, dates, and "count by". Showing it puts the report in the address.
export function Builder({ cols, initial }: { cols: Record<string, Record<string, Col>>; initial: Spec | null }) {
  const router = useRouter();
  const [s, setS] = useState<Spec>(initial ?? { dataset: "enquiries", columns: ["lead_no", "name", "programme", "source", "stage"], filters: [] });
  const c = cols[s.dataset] ?? {};
  const keys = Object.keys(c);
  const numeric = keys.filter((k) => c[k].type === "n");
  const set = (p: Partial<Spec>) => setS({ ...s, ...p });
  const toggle = (k: string) => set({ columns: (s.columns ?? []).includes(k) ? (s.columns ?? []).filter((x) => x !== k) : [...(s.columns ?? []), k] });
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-5">
        <label className="col-span-2 md:col-span-1"><span className={labelCls}>What to count</span>
          <select value={s.dataset} onChange={(e) => setS({ dataset: e.target.value, columns: [], filters: [] })} className={inputCls}>{DATASETS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <label><span className={labelCls}>From</span><input type="date" value={s.from ?? ""} onChange={(e) => set({ from: e.target.value || undefined })} className={inputCls} /></label>
        <label><span className={labelCls}>To</span><input type="date" value={s.to ?? ""} onChange={(e) => set({ to: e.target.value || undefined })} className={inputCls} /></label>
        <label><span className={labelCls}>Count by</span>
          <select value={s.group_by ?? ""} onChange={(e) => set({ group_by: e.target.value || undefined })} className={inputCls}><option value="">Just list them</option>{keys.filter((k) => c[k].type !== "n").map((k) => <option key={k} value={k}>{c[k].label}</option>)}</select></label>
        {s.group_by && (
          <label><span className={labelCls}>Show</span>
            <select value={s.measure ?? "count"} onChange={(e) => set({ measure: e.target.value })} className={inputCls}>
              <option value="count">How many</option>
              {numeric.map((k) => <option key={`s${k}`} value={`sum:${k}`}>Total {c[k].label.toLowerCase()}</option>)}
              {numeric.map((k) => <option key={`a${k}`} value={`avg:${k}`}>Average {c[k].label.toLowerCase()}</option>)}
            </select></label>
        )}
      </div>
      {!s.group_by && (
        <fieldset><legend className={labelCls}>Columns</legend>
          <div className="flex flex-wrap gap-2">{keys.map((k) => {
            const on = (s.columns ?? []).includes(k);
            return <label key={k} className={`edge flex h-8 cursor-pointer items-center gap-2 rounded-md px-2.5 text-[13px] ${on ? "bg-[#f1f7ff]" : "bg-white"}`}><input type="checkbox" checked={on} onChange={() => toggle(k)} className="h-3.5 w-3.5 accent-[#1f74dd]" />{c[k].label}</label>;
          })}</div>
        </fieldset>
      )}
      <div className="space-y-2">
        {(s.filters ?? []).map((f, i) => (
          <div key={i} className="flex flex-wrap items-center gap-2">
            <select value={f.col} onChange={(e) => set({ filters: (s.filters ?? []).map((x, j) => (j === i ? { ...x, col: e.target.value } : x)) })} className={inputBase} aria-label="Column">{keys.map((k) => <option key={k} value={k}>{c[k].label}</option>)}</select>
            <select value={f.op} onChange={(e) => set({ filters: (s.filters ?? []).map((x, j) => (j === i ? { ...x, op: e.target.value } : x)) })} className={inputBase} aria-label="How">{FILTER_OPS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            {!["filled", "empty"].includes(f.op) && <input value={f.value ?? ""} type={c[f.col]?.type === "d" ? "date" : "text"} onChange={(e) => set({ filters: (s.filters ?? []).map((x, j) => (j === i ? { ...x, value: e.target.value } : x)) })} className={`${inputBase} w-48`} aria-label="Value" />}
            <button type="button" onClick={() => set({ filters: (s.filters ?? []).filter((_, j) => j !== i) })} className={btnQuiet}>Remove</button>
          </div>
        ))}
        <div className="flex flex-wrap gap-2.5 pt-1">
          <button type="button" onClick={() => router.push(`/reports/custom?s=${encodeSpec(s)}`)} className={btnPrimary}>Show</button>
          <button type="button" onClick={() => set({ filters: [...(s.filters ?? []), { col: keys[0], op: "eq", value: "" }] })} className={btnGhost}>Add a filter</button>
        </div>
      </div>
    </div>
  );
}
