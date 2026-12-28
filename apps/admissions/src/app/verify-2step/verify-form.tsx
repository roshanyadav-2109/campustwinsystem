"use client";
import { useState } from "react";
import { totpVerify, backupUse } from "@/lib/auth/actions";
import { inputCls, labelCls, btnPrimary } from "@/components/ui";

export function VerifyForm({ next, totp }: { next: string; totp: number }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<"main" | "backup">("main");

  async function go(p: Promise<{ error?: string; go?: string }>) {
    const r = await p;
    if (r.error) { setBusy(false); setError(r.error); return; }
    if (r.go) window.location.assign(r.go);
  }
  async function onCode(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const code = String(new FormData(e.currentTarget).get("code") ?? "");
    setBusy(true); setError(null);
    await go(mode === "backup" ? backupUse(code) : totpVerify(code, next));
  }

  return (
    <div className="space-y-4">
      {(totp > 0 || mode === "backup") && (
        <form onSubmit={onCode} className="space-y-3">
          <div>
            <label htmlFor="code" className={labelCls}>{mode === "backup" ? "Backup code" : "Code from your authenticator app"}</label>
            <input id="code" name="code" autoComplete="one-time-code" inputMode={mode === "backup" ? "text" : "numeric"} required className={`${inputCls} !h-11`} />
          </div>
          <button type="submit" disabled={busy} className={`${btnPrimary} !h-11 !text-[15px] w-full`}>{busy ? "Checking" : mode === "backup" ? "Use backup code" : "Continue"}</button>
        </form>
      )}
      {error && <p role="alert" className="text-[13px] text-cx-bad">{error}</p>}
      <p className="text-[12.5px] leading-5 text-cx-muted">
        {mode === "main"
          ? <>Lost your device? <button type="button" onClick={() => { setMode("backup"); setError(null); }} className="font-medium text-cx-link hover:underline">Use a backup code</button>. It removes your old second step.</>
          : <button type="button" onClick={() => { setMode("main"); setError(null); }} className="font-medium text-cx-link hover:underline">Back</button>}
      </p>
      <form action="/auth/signout" method="post"><button className="text-[12.5px] text-cx-muted hover:underline">Sign out</button></form>
    </div>
  );
}
