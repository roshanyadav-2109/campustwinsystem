"use client";
import { useState } from "react";
import { primaryCls } from "@/components/auth/classes";
import { Dots } from "@/components/auth/dots";
import { PinBoxes } from "@/components/auth/pin-boxes";

// A new PIN in two steps (owner, 25 Dec 2026): "Set your PIN" in six boxes (the sixth digit moves on), then "Confirm your PIN", Save. Used to set or
// change a PIN and by the office's one-time link. The screen's own title comes from here, so the frame gets an empty one.
export function PinPair({ submit, label, title = "Set your PIN" }: { submit: (pin: string, again: string) => Promise<{ ok: true; to: string } | { ok: false; error: string }>; label: string; title?: string }) {
  const [pin, setPin] = useState("");
  const [again, setAgain] = useState("");
  const [second, setSecond] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const H1 = "text-[26px] font-[680] leading-8 tracking-[-0.02em]";
  async function save() {
    if (pin !== again) { setError("The two PINs are not the same."); setAgain(""); setTimeout(() => document.getElementById("pin-b-0")?.focus(), 0); return; }
    setBusy(true); setError(null);
    const r = await submit(pin, again);
    if (!r.ok) { setError(r.error); setBusy(false); return; }
    window.location.assign(r.to); // eslint-disable-line @next/next/no-location-assign-relative-destination
  }
  return second ? (
    <form key="b" className="ct-step text-center" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <h1 className={H1}>Confirm your PIN</h1>
      <div className="mt-7"><PinBoxes id="pin-b" label="The same PIN again" value={again} onChange={(v) => { setAgain(v); if (v) setError(null); }} /></div>
      {error && <p role="alert" className="mt-2 text-[14px] font-medium text-[#b00012]">{error}</p>}
      <button type="submit" className={`mt-7 ${primaryCls}`} disabled={busy || again.length !== 6}>{busy ? <><Dots /><span className="sr-only">Saving</span></> : label}</button>
      <button type="button" className="mt-4 text-[13px] font-semibold underline underline-offset-[3px]" onClick={() => { setSecond(false); setPin(""); setAgain(""); setError(null); }}>Back</button>
    </form>
  ) : (
    <form key="a" className="ct-step text-center" onSubmit={(e) => { e.preventDefault(); if (pin.length === 6) setSecond(true); }}>
      <h1 className={H1}>{title}</h1>
      <div className="mt-7"><PinBoxes id="pin-a" label="New PIN, 6 digits" value={pin} onChange={setPin} onFull={() => setSecond(true)} /></div>
    </form>
  );
}
