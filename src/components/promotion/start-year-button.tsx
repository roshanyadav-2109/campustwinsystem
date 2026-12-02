"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { startNewYear } from "@/app/dashboard/promotion/actions";

// Start the new year (0802): one confirm step; "Start anyway" when the checklist has warnings.
export function StartYearButton({ fromYear, toYear, toName, warnings }: { fromYear: number; toYear: number; toName: string; warnings: number }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [pending, start] = useTransition();
  const label = warnings > 0 ? "Start anyway" : `Start ${toName}`;

  function go() {
    setError(null);
    start(async () => {
      const res = await startNewYear({ fromYear, toYear, force: warnings > 0 });
      if (!res.ok) { setError(res.error); setConfirming(false); return; }
      setDone(true);
      router.push("/dashboard/promotion");
      router.refresh();
    });
  }

  if (done) return <p role="status" className="text-[13px] font-medium text-up">{toName} has started.</p>;
  return (
    <div className="space-y-2">
      {!confirming ? (
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={() => setConfirming(true)}>{label}</Button>
          {warnings > 0 && <span className="text-[13px] text-ink-700">{warnings} {warnings === 1 ? "item needs" : "items need"} a look; none of them stops the start.</span>}
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2 rounded-sm border border-hair bg-panel px-3 py-2">
          <span className="text-[13px] text-ink-900">Make {toName} the current year for everyone now?</span>
          <Button size="sm" disabled={pending} onClick={go}>{pending ? "Starting…" : `Yes, start ${toName}`}</Button>
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => setConfirming(false)}>Not now</Button>
        </div>
      )}
      {error && <p role="alert" className="text-[13px] text-down">{error}</p>}
    </div>
  );
}
