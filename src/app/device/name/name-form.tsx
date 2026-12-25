"use client";
import { useState } from "react";
import { nameDevice, skipDevice } from "@/app/device/actions";
import { inputCls, plainCls, primaryCls } from "@/components/auth/classes";

export function NameForm({ next, canSkip }: { next: string; canSkip: boolean }) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const go = (to: string) => window.location.assign(to); // eslint-disable-line @next/next/no-location-assign-relative-destination
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy("save"); setError(null);
    const r = await nameDevice(name, next);
    if (!r.ok) { setError(r.error); setBusy(null); return; }
    go(r.to);
  }
  async function skip() {
    setBusy("skip"); setError(null);
    const r = await skipDevice(next);
    if (!r.ok) { setError(r.error); setBusy(null); return; }
    go(r.to);
  }
  return (
    <form onSubmit={save} className="mt-6 space-y-3">
      {error && <p role="alert" className="rounded-md border border-cx-bad/25 bg-cx-bad/[0.06] px-3 py-2 text-[13px] text-cx-bad">{error}</p>}
      <label className="block text-[13px] font-medium text-cx-text" htmlFor="dn">Name this computer</label>
      <input required id="dn" autoFocus maxLength={60} placeholder={canSkip ? "My laptop" : "Registrar desk"} value={name} onChange={(e) => setName(e.target.value)} className={inputCls} />
      <button type="submit" className={primaryCls} disabled={busy !== null || name.trim().length < 2}>{busy === "save" ? "Saving…" : "Save and continue"}</button>
      {canSkip && <button type="button" className={plainCls} disabled={busy !== null} onClick={skip}>{busy === "skip" ? "One moment…" : "Skip"}</button>}
    </form>
  );
}
