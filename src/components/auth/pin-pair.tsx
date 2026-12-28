"use client";
import { useState } from "react";
import { PinBoxes } from "@/components/auth/pin-boxes";

// A new PIN in two steps (owner, 25 Dec 2026): "Set your PIN" in six boxes (the sixth digit moves on), then "Confirm your PIN". Used to set or
// change a PIN and by the office's one-time link. The screen's own title comes from here, so the frame gets an empty one.
export function PinPair({ submit, label, title = "Set your PIN" }: { submit: (pin: string, again: string) => Promise<{ ok: true; to: string } | { ok: false; error: string }>; label: string; title?: string }) {
  const [pin, setPin] = useState("");
  const [again, setAgain] = useState("");
  const [second, setSecond] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const H1 = "text-[32px] font-[650] leading-[38px] tracking-[-0.03em]";
  const back = () => { setSecond(false); setPin(""); setAgain(""); setError(null); };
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
      <div className="mt-7"><PinBoxes id="pin-b" label="The same PIN again" value={again} onChange={(v) => { setAgain(v); if (v) setError(null); }} onFull={() => (document.getElementById("pin-save") as HTMLButtonElement | null)?.click()} corner={{ text: "Back", onClick: back }} error={error} busy={busy && "Saving"} /></div>
      {/* the sixth digit saves by itself, so there is no button to press */}
      <button id="pin-save" type="submit" tabIndex={-1} className="sr-only" disabled={busy}>{label}</button>
      <button type="button" className="ct-typed mt-2 text-[14px] font-semibold" onClick={back}>Back</button>
    </form>
  ) : (
    <form key="a" className="ct-step text-center" onSubmit={(e) => { e.preventDefault(); if (pin.length === 6) setSecond(true); }}>
      <h1 className={H1}>{title}</h1>
      <div className="mt-7"><PinBoxes id="pin-a" label="New PIN, 6 digits" value={pin} onChange={setPin} onFull={() => setSecond(true)} /></div>
    </form>
  );
}
