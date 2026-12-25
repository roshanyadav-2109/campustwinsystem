"use client";
import { useState } from "react";
import { startRegistration, browserSupportsWebAuthn } from "@simplewebauthn/browser";
import { fingerprintAddOptions, fingerprintAddVerify } from "./actions";
import { plainCls, primaryCls } from "@/components/auth/classes";

function deviceName(): string {
  const ua = navigator.userAgent;
  return /iPhone|iPad/.test(ua) ? "iPhone or iPad" : /Android/.test(ua) ? "Android phone" : /Mac/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows PC" : "This device";
}

export function AddForm({ next, count }: { next: string; count: number }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [have, setHave] = useState(count);
  const [added, setAdded] = useState(false);
  const go = (to: string) => window.location.assign(to); // eslint-disable-line @next/next/no-location-assign-relative-destination

  async function add() {
    setBusy(true); setError(null);
    try {
      if (!browserSupportsWebAuthn()) { setError("This browser can't set up a fingerprint. Try another browser or device."); return; }
      const o = await fingerprintAddOptions();
      if (!o.ok) { setError(o.error); return; }
      let resp;
      try { resp = await startRegistration({ optionsJSON: o.options }); }
      catch (e) { setError((e as { name?: string })?.name === "InvalidStateError" ? "This device already has your fingerprint set up." : "The fingerprint wasn't set up. Try again."); return; }
      const v = await fingerprintAddVerify(resp, deviceName());
      if (!v.ok) { setError(v.error); return; }
      setHave(v.count); setAdded(true);
    } finally { setBusy(false); }
  }
  return (
    <div className="mt-6 space-y-4">
      {error && <p role="alert" className="rounded-md border border-cx-bad/25 bg-cx-bad/[0.06] px-3 py-2 text-[13px] text-cx-bad">{error}</p>}
      {added && <p role="status" className="rounded-md border border-cx-line-strong bg-white px-3 py-2 text-[13px] text-cx-text">Done. Next time, choose &ldquo;Sign in with fingerprint&rdquo; on the sign-in page.</p>}
      {!added && have > 0 && <p className="text-[13px] text-cx-muted">You have {have === 1 ? "1 fingerprint" : `${have} fingerprints`} set up.</p>}
      <button type="button" className={primaryCls} disabled={busy} onClick={add}>{busy ? "Waiting for your device…" : have > 0 ? "Add fingerprint on another device" : "Set up fingerprint sign-in"}</button>
      <button type="button" className={plainCls} onClick={() => go(next)}>Back</button>
    </div>
  );
}
