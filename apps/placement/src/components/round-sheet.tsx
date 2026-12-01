"use client";
import { startTransition, useActionState, useEffect, useRef } from "react";
import { btnGhost, btnPrimary, inputCls, labelCls } from "@/components/ui";
import type { SheetPreview } from "@/lib/rounds";

type State = (SheetPreview & { error?: string; applied_now?: boolean }) | null;

// A sheet (CSV) for a shortlist or a round's results: paste or upload, Preview shows what matches and what does not, Apply saves.
// Matching (roll number or email) and every rule run in the database; nothing changes on Preview.
export function RoundSheet({ action, hidden, statusChoice, help, placeholder }: {
  action: (p: State, f: FormData) => Promise<State>; hidden: Record<string, string | number>;
  statusChoice?: { name: string; options: [string, string][] }; help: string; placeholder: string;
}) {
  const [s, run, busy] = useActionState(action, null);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (s?.applied_now && !s.error) window.dispatchEvent(new CustomEvent("eternity:toast", { detail: `Saved: ${s.saved ?? s.applied ?? 0} rows${s.advanced != null ? `, ${s.advanced} applications moved on` : ""}.` }));
  }, [s]);
  const n = (v: number | undefined) => v ?? 0;
  return (
    <form ref={ref} className="space-y-3" onSubmit={(e) => {
      // submitted by hand (not the form action prop) so the pasted rows and the chosen file stay for Apply after a Preview
      e.preventDefault();
      const fd = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
      startTransition(() => run(fd));
    }}>
      {Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <p className="text-[12.5px] text-cx-muted">{help}</p>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="sm:col-span-2"><label className={labelCls}>Paste rows</label><textarea name="text" rows={5} className={inputCls + " font-mono text-[12.5px]"} placeholder={placeholder} /></div>
        <div className="space-y-3">
          <div><label className={labelCls}>Or upload a CSV file</label><input name="file" type="file" accept=".csv,text/csv,text/plain" className="text-[13px]" /></div>
          {statusChoice && (
            <div><label className={labelCls}>Set to</label>
              <select name={statusChoice.name} className={inputCls}>{statusChoice.options.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
          )}
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <button name="apply" value="0" disabled={busy} className={btnGhost}>{busy ? "Checking" : "Preview"}</button>
        <button name="apply" value="1" disabled={busy || !s || !!s.error || s.applied_now} className={btnPrimary}>Apply</button>
      </div>
      {s?.error && <p role="alert" className="text-[13px] text-cx-bad">{s.error}</p>}
      {s && !s.error && (
        <div className="rounded-md border border-cx-line bg-cx-raised p-3 text-[13px] text-cx-text-2">
          {s.applied_now ? <p className="font-medium text-cx-text">Applied.</p> : <p className="font-medium text-cx-text">Preview (nothing saved yet). Press Apply to save.</p>}
          {s.matched != null && <p>{n(s.matched)} matched · {n(s.not_applied)} have not applied · {n(s.unknown)} not found · {n(s.offered)} already have an offer</p>}
          {s.ok != null && <p>{n(s.ok)} of {n(s.rows)} rows usable: {n(s.pass)} cleared, {n(s.fail)} not cleared, {n(s.absent)} absent, {n(s.hold)} on hold</p>}
          {!!s.problems?.length && (
            <ul className="mt-2 max-h-56 overflow-y-auto">{s.problems.slice(0, 200).map((p) => <li key={p.row}>Row {p.row} ({p.key || "empty"}): {p.issue}</li>)}</ul>
          )}
        </div>
      )}
    </form>
  );
}
