"use client";
import { useState } from "react";
import { setPasswordWithLink } from "@/lib/auth/actions";
import { inputCls, labelCls, btnPrimary } from "@/components/ui";

// after: the sign-in page at the organisation's main address (0901); otherwise this address's own
export function SetPasswordForm({ token, after }: { token: string; after?: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true); setError(null);
    const r = await setPasswordWithLink(token, String(f.get("password") ?? ""), String(f.get("again") ?? ""));
    if (r.error) { setBusy(false); return setError(r.error); }
    if (r.go) window.location.assign(after ?? r.go);
  }
  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <div><label htmlFor="password" className={labelCls}>New password</label><input id="password" name="password" type="password" autoComplete="new-password" required minLength={10} className={`${inputCls} !h-11`} /></div>
      <div><label htmlFor="again" className={labelCls}>Type it again</label><input id="again" name="again" type="password" autoComplete="new-password" required className={`${inputCls} !h-11`} /></div>
      {error && <p role="alert" className="text-[13px] text-cx-bad">{error}</p>}
      <button type="submit" disabled={busy} className={`${btnPrimary} !h-11 !text-[15px] w-full`}>{busy ? "Saving" : "Save password"}</button>
    </form>
  );
}
