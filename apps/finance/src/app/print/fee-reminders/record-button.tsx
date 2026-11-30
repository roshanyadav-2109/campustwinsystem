"use client";
import { useState } from "react";
import { recordReminders } from "@/app/(app)/fees/last-actions";

// Print, then record the letters as sent so the next reminder to the same payer is numbered 2, 3 and so on.
export function ReminderButtons({ payers, asOf, ahead }: { payers: number[]; asOf: string; ahead: number }) {
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function record() {
    setBusy(true);
    const r = await recordReminders(payers, asOf, ahead);
    setMsg(r?.error ?? r?.ok ?? null);
    setBusy(false);
  }
  return (
    <div className="flex items-center gap-2">
      {msg && <span className="text-[13px]" role="status">{msg}</span>}
      <button type="button" onClick={record} disabled={busy} className="inline-flex h-8 items-center rounded-md border border-black px-3 text-[13px] font-medium">Record as printed</button>
      <button type="button" onClick={() => window.print()} className="inline-flex h-8 items-center rounded-md bg-black px-3 text-[13px] font-medium text-white">Print</button>
    </div>
  );
}
