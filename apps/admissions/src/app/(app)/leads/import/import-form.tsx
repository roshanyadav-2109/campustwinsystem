"use client";
import { useActionState } from "react";
import { importLeads, type ImportResult } from "../actions";
import { btnPrimary, inputCls, labelCls } from "@/components/ui";

// File import with its row-by-row result (rows that could not be added are listed with the reason).
export function ImportForm() {
  const [state, run, pending] = useActionState<ImportResult, FormData>(importLeads, null);
  return (
    <form action={run} className="space-y-3">
      <div><label htmlFor="file" className={labelCls}>CSV file<span className="text-cx-bad" aria-hidden="true"> *</span></label>
        <input id="file" name="file" type="file" required accept=".csv,text/csv" className={inputCls} /></div>
      <label className="flex items-start gap-2 text-[13.5px] text-cx-text">
        <input type="checkbox" name="consent" required className="mt-0.5 h-4 w-4 accent-cx-text" />
        <span>Everyone in this file agreed to be contacted by us about admissions (for example on a fair sign-up sheet).<span className="text-cx-bad" aria-hidden="true"> *</span></span>
      </label>
      <button type="submit" disabled={pending} className={btnPrimary}>{pending ? "Importing" : "Import"}</button>
      {state?.error && <p role="alert" className="text-[13px] text-cx-bad">{state.error}</p>}
      {state?.ok && (
        <div role="status" className="rounded-md border border-cx-line bg-cx-raised px-4 py-3 text-[13.5px] text-cx-text">
          <p className="font-medium">{state.ok}</p>
          {!!state.errors?.length && (
            <ul className="mt-2 max-h-60 space-y-1 overflow-y-auto text-[12.5px] text-cx-text-2">
              {state.errors.map((e) => <li key={e.row}>Row {e.row}: {e.error}</li>)}
            </ul>
          )}
        </div>
      )}
    </form>
  );
}
