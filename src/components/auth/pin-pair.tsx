"use client";
import { useState } from "react";
import { inputCls, primaryCls } from "@/components/auth/shell";

// A new PIN typed twice (set your PIN, and the office's one-time link). Digits only, 6 of them.
export function PinPair({ submit, label }: { submit: (pin: string, again: string) => Promise<{ ok: true; to: string } | { ok: false; error: string }>; label: string }) {
  const [pin, setPin] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const digits = (v: string) => v.replace(/\D/g, "").slice(0, 6);
  async function go(e: React.FormEvent) {
    e.preventDefault();
    if (pin !== again) { setError("The two PINs are not the same."); return; }
    setBusy(true); setError(null);
    const r = await submit(pin, again);
    if (!r.ok) { setError(r.error); setBusy(false); return; }
    window.location.assign(r.to); // eslint-disable-line @next/next/no-location-assign-relative-destination
  }
  const field = (value: string, set: (v: string) => void, text: string) => (
    <label className="grid gap-1.5 text-[14px] font-semibold text-cx-text"><span>{text}<span data-req aria-hidden="true" className="ml-0.5 text-[#d90000]">*</span></span>
      <input type="password" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="new-password" required value={value} onChange={(e) => set(digits(e.target.value))} className={`${inputCls} tracking-[0.3em]`} />
    </label>
  );
  return (
    <form onSubmit={go} className="mt-6 space-y-3">
      {field(pin, setPin, "New PIN (6 digits)")}
      {field(again, setAgain, "New PIN again")}
      {error && <p role="alert" className="text-[13px] text-cx-bad">{error}</p>}
      <button type="submit" className={primaryCls} disabled={busy || pin.length !== 6 || again.length !== 6}>{busy ? "Saving…" : label}</button>
    </form>
  );
}
