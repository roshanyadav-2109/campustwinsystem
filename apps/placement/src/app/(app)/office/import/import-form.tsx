"use client";
import { useActionState, useState } from "react";
import { runImport, type ImportResult } from "./actions";
import { btnGhost, btnPrimary, inputCls, labelCls } from "@/components/ui";

export function ImportForm() {
  const [state, run, pending] = useActionState<ImportResult | null, FormData>(runImport, null);
  const [text, setText] = useState("");
  const [mode, setMode] = useState("preview");
  const c = state?.counts;
  return (
    <form action={run} className="space-y-3">
      <input type="hidden" name="mode" value={mode} />
      <div>
        <label htmlFor="file" className={labelCls}>Choose a CSV file, or paste rows below</label>
        <input id="file" type="file" accept=".csv,.tsv,.txt,text/csv" className="text-[13px]" onChange={async (e) => { const f = e.target.files?.[0]; if (f) setText(await f.text()); }} />
      </div>
      <label className="block text-[12.5px] text-cx-muted">Rows <textarea name="rows" value={text} onChange={(e) => setText(e.target.value)} rows={9} required aria-label="Rows" className={`${inputCls} font-mono text-[12.5px]`}
        placeholder={"Roll number,Name,Email,Programme,Batch,CGPA\n21CS042,Riya Shah,riya.shah@example.edu,B.Tech,2025,8.45"} /></label>
      <div>
        <label htmlFor="product" className={labelCls}>A list from another product? Its short name (leave empty for an ordinary list)</label>
        <input id="product" name="product" maxLength={40} placeholder="campustwin" className={`${inputCls} max-w-xs`} />
        <p className="mt-1 text-[12px] text-cx-faint">Such a list needs a Source ref column. Repeating it changes nothing.</p>
      </div>
      <div className="flex gap-2">
        <button type="submit" onClick={() => setMode("preview")} disabled={pending} className={btnGhost}>{pending && mode === "preview" ? "Checking" : "Preview"}</button>
        <button type="submit" onClick={() => setMode("apply")} disabled={pending} className={btnPrimary}>{pending && mode === "apply" ? "Importing" : "Import"}</button>
      </div>
      {state?.error && <p role="alert" className="text-[13px] text-cx-bad">{state.error}</p>}
      {c && (
        <div role="status" className="rounded-md border border-cx-line bg-cx-card px-4 py-3 text-[13.5px] text-cx-text-2">
          <p className="font-medium text-cx-text">{c.preview ? "Preview, nothing saved yet" : "Done"}: {c.inserted} new, {c.updated} {c.preview ? "matched (would be updated where values differ)" : "updated"}{c.skipped ? `, ${c.skipped} unchanged` : ""}, {c.errors} with problems.</p>
          {!!state?.problems?.length && <ul className="mt-2 list-disc pl-5 text-[12.5px]">{state.problems.map((p) => <li key={p}>{p}</li>)}</ul>}
        </div>
      )}
    </form>
  );
}
