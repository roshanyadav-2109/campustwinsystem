"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { btnGhost, btnPrimary } from "@/components/ui";
import { startPayout, sendPayoutBatch, retryPayout, refreshPayout } from "@/app/(app)/payroll/payout-actions";

// Pay salaries: queues the payments, then sends them in small batches (each call stays short), showing progress.
export function PayoutRunner({ run, live, failed, canPay, pending }: { run: number; live: boolean; failed: number; canPay: boolean; pending: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const toast = (t: string) => window.dispatchEvent(new CustomEvent("eternity:toast", { detail: t }));

  async function drain() {
    let total = 0, idle = 0;
    for (let i = 0; i < 200; i++) {
      const r = await sendPayoutBatch(run);
      if (r.error) { setErr(r.error); return; }
      total += r.sent ?? 0;
      setMsg(`Sent ${total}, ${r.remaining ?? 0} waiting`);
      if (!r.remaining) break;
      if (!r.sent && ++idle >= 2) { setMsg(`${r.remaining} could not be sent just now (provider busy). Press Pay salaries again in a few minutes; nobody is paid twice.`); break; }
    }
  }
  async function go(kind: "pay" | "retry" | "refresh") {
    if (kind !== "refresh" && live && !window.confirm("This is LIVE mode: real money leaves your account. Continue?")) return;
    setBusy(true); setErr(null); setMsg(null);
    try {
      if (kind === "refresh") { const r = await refreshPayout(run); if (r.error) setErr(r.error); else setMsg(r.ok ?? null); }
      else {
        const s = kind === "pay" ? await startPayout(run) : await retryPayout(run);
        if (s.error) { setErr(s.error); return; }
        if (kind === "pay" && s.left_out?.length) setMsg(`${s.left_out.length} left out (hold, missing or invalid bank details); see below.`);
        await drain();
        toast("Payments sent. Results arrive from the provider.");
      }
      router.refresh();
    } catch {
      setErr("Interrupted. Press the button again: nobody is paid twice.");
    } finally { setBusy(false); }
  }
  return (
    <div>
      <div className="flex flex-wrap gap-2">
        {canPay && <button type="button" disabled={busy} onClick={() => go("pay")} className={btnPrimary}>{busy ? "Working" : pending ? "Send the rest" : "Pay salaries"}</button>}
        {canPay && failed > 0 && <button type="button" disabled={busy} onClick={() => go("retry")} className={btnGhost}>Retry {failed} failed</button>}
        <button type="button" disabled={busy} onClick={() => go("refresh")} className={btnGhost}>Refresh status</button>
      </div>
      {msg && <p className="mt-2 text-[13px] text-cx-text-2">{msg}</p>}
      {err && <p role="alert" className="mt-2 text-[13px] text-cx-bad">{err}</p>}
    </div>
  );
}
