"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { btnPrimary } from "@/components/ui";
import { calculateRunRange, runRanges } from "@/app/(app)/payroll/actions";

// Calculates a big run in ranges of about 250 people, one short call each, and shows how far it has got.
export function CalculateChunked({ run, label }: { run: number; label: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function go() {
    setBusy(true); setError(null); setProgress(null);
    try {
      const ranges = await runRanges(run);
      if (!ranges.length) { setError("There is nobody to calculate."); return; }
      let people = 0;
      for (let i = 0; i < ranges.length; i++) {
        setProgress({ done: i, total: ranges.length });
        const r = await calculateRunRange(run, ranges[i][0], ranges[i][1]);
        if (r.error) { setError(r.error); return; }
        people += r.employees ?? 0;
      }
      setProgress({ done: ranges.length, total: ranges.length });
      window.dispatchEvent(new CustomEvent("eternity:toast", { detail: `Calculated ${people} payslips.` }));
      router.refresh();
    } catch {
      setError("The calculation was interrupted. Calculate again: it carries on safely.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <button type="button" onClick={go} disabled={busy} className={btnPrimary}>
        {busy ? (progress ? `Calculating, part ${Math.min(progress.done + 1, progress.total)} of ${progress.total}` : "Calculating") : label}
      </button>
      {error && <p role="alert" className="mt-2 text-[13px] text-cx-bad">{error}</p>}
    </div>
  );
}
