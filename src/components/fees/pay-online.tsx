"use client";
import { useState, useTransition } from "react";
import { startOnlinePayment } from "@/app/dashboard/fees/pay/actions";
import { BTN_PRIMARY } from "@/components/fees/ui";

// "Pay online" on a family's bill. The amount is the bill's balance.
export function PayOnline({ invoiceId, label }: { invoiceId: number; label: string }) {
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-col items-end gap-1">
      <button type="button" className={`${BTN_PRIMARY} h-8! px-3!`} disabled={pending} onClick={() => start(async () => {
        setErr(null);
        const r = await startOnlinePayment(invoiceId);
        if (r.ok) window.location.assign(r.url); else setErr(r.error);
      })}>{pending ? "Opening" : label}</button>
      {err && <span role="alert" className="max-w-[220px] text-right text-[12px] text-[var(--ct-bad)]">{err}</span>}
    </div>
  );
}
