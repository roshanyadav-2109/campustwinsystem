"use client";
import { useState } from "react";
import { commitVouchers } from "../actions";
import { Section, btnGhost, btnPrimary } from "@/components/ui";

// Makes the vouchers a chunk at a time (each call fits the database time limit) and repeats until none are left.
export function VoucherSteps({ batch, ready }: { batch: number; ready: number }) {
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState<string[]>([]);
  async function run(post: boolean) {
    setBusy(true); setLog([]);
    let posted = 0, drafts = 0, waiting = 0, errors = 0;
    try {
      for (let i = 0; i < 500; i++) {
        const r = await commitVouchers(batch, post);
        if (r.error || !r.data) { setLog((l) => [...l, r.error ?? "Failed"]); break; }
        posted += r.data.posted; drafts += r.data.drafts; waiting += r.data.waiting; errors += r.data.errors;
        if (r.data.left === 0 || r.data.posted + r.data.drafts + r.data.waiting + r.data.errors === 0) {
          setLog((l) => [...l, post ? `Done: ${posted} posted, ${drafts} kept as drafts, ${waiting} waiting for approval, ${errors} with problems.` : `Done: ${drafts} drafts made, ${errors} with problems. Post them from the journal, invoice and bill lists.`]);
          break;
        }
        setLog([`Working: ${posted + drafts + waiting} done, ${r.data.left} to go`]);
      }
    } finally { setBusy(false); }
  }
  return (
    <Section title={`Import the ${ready} ready vouchers`} desc="Save as drafts to look them over first, or post them straight away. Posting goes through the normal checks: approval rules, locked periods and budgets all apply, and a voucher that cannot be posted stays as a draft.">
      <div className="flex flex-wrap gap-3">
        <button className={btnGhost} disabled={busy || ready === 0} onClick={() => run(false)}>Save as drafts</button>
        <button className={btnPrimary} disabled={busy || ready === 0} onClick={() => run(true)}>Post them</button>
      </div>
      {log.length > 0 && <ul className="mt-4 space-y-1 text-[13px] text-cx-text-2" aria-live="polite">{log.map((l, i) => <li key={i}>{l}</li>)}</ul>}
      {log.length > 0 && !busy && <button onClick={() => window.location.assign(`/import/vouchers/${batch}`)} className="mt-3 text-[13px] underline">Refresh the list below</button>}
    </Section>
  );
}
