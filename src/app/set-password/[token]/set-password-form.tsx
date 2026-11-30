"use client";
import { useState } from "react";
import { setPasswordWithLink } from "@/app/set-password/actions";
import { inputCls, primaryCls } from "@/components/auth/shell";

export function SetPasswordForm({ token }: { token: string }) {
  const [pw, setPw] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (pw !== again) { setError("The two passwords are not the same."); return; }
    setBusy(true); setError(null);
    const r = await setPasswordWithLink(token, pw);
    if (!r.ok) { setError(r.error); setBusy(false); return; }
    window.location.assign("/login?password=set"); // eslint-disable-line @next/next/no-location-assign-relative-destination
  }
  return (
    <form onSubmit={submit} className="mt-6 space-y-2">
      <input type="password" autoComplete="new-password" required placeholder="New password" value={pw} onChange={(e) => setPw(e.target.value)} className={inputCls} />
      <input type="password" autoComplete="new-password" required placeholder="New password again" value={again} onChange={(e) => setAgain(e.target.value)} className={inputCls} />
      {error && <p role="alert" className="text-[13px] text-cx-bad">{error}</p>}
      <button type="submit" className={primaryCls} disabled={busy || !pw || !again}>{busy ? "Saving…" : "Save password"}</button>
    </form>
  );
}
