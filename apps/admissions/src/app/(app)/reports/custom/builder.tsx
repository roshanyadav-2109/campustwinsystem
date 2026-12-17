"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { inputBase, btnPrimary, btnGhost, btnQuiet } from "@/components/ui";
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
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div><label className="mb-1 block text-[12px] text-cx-muted">What to count</label>
          <select value={s.dataset} onChange={(e) => setS({ dataset: e.target.value, columns: [], filters: [] })} className={inputBase}>{DATASETS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
        <div><label className="mb-1 block text-[12px] text-cx-muted">From</label><input type="date" value={s.from ?? ""} onChange={(e) => set({ from: e.target.value || undefined })} className={inputBase} /></div>
        <div><label className="mb-1 block text-[12px] text-cx-muted">To</label><input type="date" value={s.to ?? ""} onChange={(e) => set({ to: e.target.value || undefined })} className={inputBase} /></div>
        <div><label className="mb-1 block text-[12px] text-cx-muted">Count by (optional)</label>
          <select value={s.group_by ?? ""} onChange={(e) => set({ group_by: e.target.value || undefined })} className={inputBase}><option value="">No: list them</option>{keys.filter((k) => c[k].type !== "n").map((k) => <option key={k} value={k}>{c[k].label}</option>)}</select></div>
        {s.group_by && (
          <div><label className="mb-1 block text-[12px] text-cx-muted">Show</label>
            <select value={s.measure ?? "count"} onChange={(e) => set({ measure: e.target.value })} className={inputBase}>
              <option value="count">How many</option>
              {numeric.map((k) => <option key={`s${k}`} value={`sum:${k}`}>Total {c[k].label.toLowerCase()}</option>)}
              {numeric.map((k) => <option key={`a${k}`} value={`avg:${k}`}>Average {c[k].label.toLowerCase()}</option>)}
            </select></div>
        )}
      </div>
      {!s.group_by && (
        <div><p className="mb-1 text-[12px] text-cx-muted">Columns</p>
          <div className="flex flex-wrap gap-x-4 gap-y-1.5">{keys.map((k) => <label key={k} className="flex items-center gap-1.5 text-[13px] text-cx-text"><input type="checkbox" checked={(s.columns ?? []).includes(k)} onChange={() => toggle(k)} className="h-4 w-4 accent-cx-text" />{c[k].label}</label>)}</div>
        </div>
      )}
      <div>
        <p className="mb-1 text-[12px] text-cx-muted">Only where</p>
        <div className="space-y-2">
          {(s.filters ?? []).map((f, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2">
              <select value={f.col} onChange={(e) => set({ filters: (s.filters ?? []).map((x, j) => (j === i ? { ...x, col: e.target.value } : x)) })} className={inputBase} aria-label="Column">{keys.map((k) => <option key={k} value={k}>{c[k].label}</option>)}</select>
              <select value={f.op} onChange={(e) => set({ filters: (s.filters ?? []).map((x, j) => (j === i ? { ...x, op: e.target.value } : x)) })} className={inputBase} aria-label="How">{FILTER_OPS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
              {!["filled", "empty"].includes(f.op) && <input value={f.value ?? ""} type={c[f.col]?.type === "d" ? "date" : "text"} onChange={(e) => set({ filters: (s.filters ?? []).map((x, j) => (j === i ? { ...x, value: e.target.value } : x)) })} className={`${inputBase} w-48`} aria-label="Value" />}
              <button type="button" onClick={() => set({ filters: (s.filters ?? []).filter((_, j) => j !== i) })} className={btnQuiet}>Remove</button>
            </div>
          ))}
        </div>
        <button type="button" onClick={() => set({ filters: [...(s.filters ?? []), { col: keys[0], op: "eq", value: "" }] })} className={`${btnGhost} mt-2`}>Add a filter</button>
      </div>
      <button type="button" onClick={() => router.push(`/reports/custom?s=${encodeSpec(s)}`)} className={btnPrimary}>Show</button>
    </div>
  );
}
