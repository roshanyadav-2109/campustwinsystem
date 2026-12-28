"use client";
import { useActionState } from "react";
import { importCap, type CapImportResult } from "../actions";
import { btnPrimary, inputCls, labelCls } from "@/components/ui";

const Req = () => <span className="text-cx-bad" aria-hidden="true"> *</span>;

const COLUMNS = ["cap_ref", "full_name", "email", "phone", "dob (YYYY-MM-DD)", "category", "seat_category", "quota", "score"];

// Imports the state's allotment list, then shows how many rows were added and matched, and the rows that could not be added.
export function CapImportForm({ programmes }: { programmes: { id: number; name: string }[] }) {
  const [state, run, pending] = useActionState<CapImportResult, FormData>(importCap, null);
  return (
    <form action={run} className="space-y-3">
      <div className="space-y-3">
        <div><label htmlFor="cap-prog" className={labelCls}>Programme<Req /></label>
          <select id="cap-prog" name="programme_id" required defaultValue="" className={inputCls}><option value="" disabled>Choose</option>{programmes.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
        <div><label htmlFor="cap-round" className={labelCls}>Counselling round<Req /></label>
          <input id="cap-round" name="round_label" required maxLength={40} placeholder="Round 1" className={inputCls} /></div>
      </div>
      <div><label htmlFor="cap-file" className={labelCls}>CSV file<Req /></label>
        <input id="cap-file" name="file" type="file" required accept=".csv,text/csv" className={inputCls} /></div>
      <div>
        <p className="mb-1.5 text-[12.5px] text-cx-muted">Column names in the first row (cap_ref and full_name needed)</p>
        <ul className="flex flex-wrap gap-1.5">{COLUMNS.map((c) => <li key={c} className="rounded-md bg-[#f1f7ff] px-2 py-1 text-[12.5px] text-cx-text">{c}</li>)}</ul>
      </div>
      <button type="submit" disabled={pending} className={btnPrimary}>{pending ? "Importing" : "Import"}</button>
      {state?.error && <p role="alert" className="text-[13px] text-cx-bad">{state.error}</p>}
      {state?.ok && (
        <div role="status" className="rounded-lg bg-[#f6f7fb] px-4 py-3 text-[13.5px] text-cx-text">
          <p className="font-medium">{state.ok}</p>
          {!!state.errors?.length && (
            <ul className="mt-2 max-h-60 space-y-1 overflow-y-auto text-[12.5px] text-cx-text-2">
              {state.errors.map((e, i) => <li key={i}>Row {e.row}: {e.error}</li>)}
            </ul>
          )}
        </div>
      )}
    </form>
  );
}
