"use client";
import { useState } from "react";
import { tallyMasters, tallyOpenings, tallyVouchers } from "./actions";
import { Section, btnPrimary, inputCls, labelCls } from "@/components/ui";

// The three commit steps of a Tally import, run one after the other from the browser. Each step is safe to repeat.
export function TallySteps({ batch, defaultFy, masters, hasVouchers }: { batch: number; defaultFy: string; masters: boolean; hasVouchers: boolean }) {
  const [fy, setFy] = useState(defaultFy);
  const [log, setLog] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const add = (s: string) => setLog((l) => [...l, s]);

  async function run(step: "masters" | "openings" | "vouchers") {
    setBusy(true);
    try {
      if (step === "masters") {
        const r = await tallyMasters(batch);
        add(r.error ? `Ledgers: ${r.error}` : `Ledgers done: ${r.data?.accounts} accounts, ${r.data?.parties} customers and vendors, ${r.data?.errors} could not be placed (see the list below).`);
      } else if (step === "openings") {
        const r = await tallyOpenings(batch, fy);
        add(r.error ? `Opening balances: ${r.error}` : r.data?.startsWith("pending:") ? "Opening balances wait for approval. Ask the approver, then press this again." : `Opening balances posted as ${r.data}.`);
      } else {
        let posted = 0, errors = 0, waiting = 0;
        for (let i = 0; i < 2000; i++) {
          const r = await tallyVouchers(batch);
          if (r.error || !r.data) { add(`Vouchers: ${r.error}`); break; }
          posted += r.data.posted; errors += r.data.errors; waiting += r.data.waiting;
          if (r.data.left === 0 || r.data.posted + r.data.errors + r.data.waiting === 0) { add(`Vouchers done: ${posted} posted, ${errors} with problems, ${waiting} waiting for approval.`); break; }
          setLog((l) => [...l.filter((x) => !x.startsWith("Posting")), `Posting vouchers: ${posted} so far, ${r.data!.left} to go`]);
        }
      }
    } finally { setBusy(false); }
  }
  const done = () => window.location.assign(`/import/${batch}`);
  return (
    <Section title="Import into your books" desc="Do the steps in order. Ledgers become accounts (customers and vendors become parties), opening balances are posted for the financial year, and each voucher is posted as a journal that repeats Tally's entries.">
      <ol className="space-y-4 text-[13.5px]">
        <li><button className={btnPrimary} disabled={busy} onClick={() => run("masters")}>1. Import ledgers</button></li>
        <li className="flex flex-wrap items-end gap-3">
          <div><label htmlFor="fy" className={labelCls}>Financial year of the opening balances</label><input id="fy" value={fy} onChange={(e) => setFy(e.target.value)} pattern="\d{4}-\d{2}" className={inputCls} /></div>
          <button className={btnPrimary} disabled={busy || !masters} onClick={() => run("openings")}>2. Post opening balances</button>
        </li>
        <li><button className={btnPrimary} disabled={busy || !masters || !hasVouchers} onClick={() => run("vouchers")}>3. Post vouchers</button></li>
      </ol>
      {log.length > 0 && <ul className="mt-4 space-y-1 text-[13px] text-cx-text-2" aria-live="polite">{log.map((l, i) => <li key={i}>{l}</li>)}</ul>}
      {log.length > 0 && !busy && <button onClick={done} className="mt-3 text-[13px] underline">Refresh the check below</button>}
    </Section>
  );
}
