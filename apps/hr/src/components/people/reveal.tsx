"use client";
import { useEffect, useState } from "react";
import { revealStatutory, type Revealed } from "@/app/(app)/people-actions";
import { btnGhost } from "@/components/ui";

// Shows PAN and bank details in full for a short time. The database logs each opening.
export function Reveal({ employeeId }: { employeeId: number }) {
  const [shown, setShown] = useState<Revealed | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!shown || "error" in shown) return;
    const t = setTimeout(() => setShown(null), 30_000);
    return () => clearTimeout(t);
  }, [shown]);

  if (shown && !("error" in shown)) {
    return (
      <div className="rounded-md border border-cx-line bg-cx-raised p-3 text-[13.5px]">
        <dl className="grid gap-x-6 gap-y-1 sm:grid-cols-3">
          <div><dt className="text-[12.5px] text-cx-muted">PAN</dt><dd className="font-mono">{shown.pan ?? "Not given"}</dd></div>
          <div><dt className="text-[12.5px] text-cx-muted">Account number</dt><dd className="font-mono">{shown.account ?? "Not given"}</dd></div>
          <div><dt className="text-[12.5px] text-cx-muted">IFSC</dt><dd className="font-mono">{shown.ifsc ?? "Not given"}</dd></div>
        </dl>
        <button type="button" onClick={() => setShown(null)} className="mt-2 text-[13px] text-cx-link hover:underline">Hide</button>
        <span className="ml-3 text-[12px] text-cx-faint">Hides itself after 30 seconds.</span>
      </div>
    );
  }
  return (
    <div>
      <button
        type="button"
        disabled={busy}
        className={btnGhost}
        onClick={async () => {
          setBusy(true);
          setShown(await revealStatutory(employeeId));
          setBusy(false);
        }}
      >
        {busy ? "Opening" : "Show PAN and bank details"}
      </button>
      {shown && "error" in shown && <p role="alert" className="mt-2 text-[13px] text-cx-bad">{shown.error}</p>}
      <p className="mt-1 text-[12px] text-cx-faint">Opening these details is recorded in the access log.</p>
    </div>
  );
}
