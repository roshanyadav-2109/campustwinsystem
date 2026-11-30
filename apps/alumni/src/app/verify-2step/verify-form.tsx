"use client";
import { useState } from "react";
import { startAuthentication } from "@simplewebauthn/browser";
import { passkeyAuthOptions, passkeyAuthVerify, totpVerify, backupUse } from "@/lib/auth/actions";
import { inputCls, labelCls, btnPrimary, btnGhost } from "@/components/ui";

export function VerifyForm({ next, passkeys, totp }: { next: string; passkeys: number; totp: number }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<"main" | "backup">("main");

  async function go(p: Promise<{ error?: string; go?: string }>) {
    const r = await p;
    if (r.error) { setBusy(false); setError(r.error); return; }
    if (r.go) window.location.assign(r.go);
  }
  async function usePasskey() {
    setBusy(true); setError(null);
    const o = await passkeyAuthOptions();
    if (o.error || !o.options) { setBusy(false); return setError(o.error ?? "Could not start."); }
    let resp;
    try { resp = await startAuthentication({ optionsJSON: o.options as Parameters<typeof startAuthentication>[0]["optionsJSON"] }); }
    catch { setBusy(false); return setError("The passkey was not used. Try again, or use another way."); }
    await go(passkeyAuthVerify(resp, next));
  }
  async function onCode(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const code = String(new FormData(e.currentTarget).get("code") ?? "");
    setBusy(true); setError(null);
    await go(mode === "backup" ? backupUse(code) : totpVerify(code, next));
  }

  return (
    <div className="space-y-4">
      {passkeys > 0 && mode === "main" && (
        <button type="button" onClick={usePasskey} disabled={busy} className={`${btnPrimary} w-full`}>{busy ? "Waiting" : "Use your passkey"}</button>
      )}
      {(totp > 0 || mode === "backup") && (
        <form onSubmit={onCode} className="space-y-3">
          {passkeys > 0 && mode === "main" && <p className="text-center text-[12px] text-cx-faint">or</p>}
          <div>
            <label htmlFor="code" className={labelCls}>{mode === "backup" ? "Backup code" : "Code from your authenticator app"}</label>
            <input id="code" name="code" autoComplete="one-time-code" inputMode={mode === "backup" ? "text" : "numeric"} required className={inputCls} />
          </div>
          <button type="submit" disabled={busy} className={`${mode === "backup" || passkeys === 0 ? btnPrimary : btnGhost} w-full`}>{busy ? "Checking" : mode === "backup" ? "Use backup code" : "Continue"}</button>
        </form>
      )}
      {error && <p role="alert" className="text-[13px] text-cx-bad">{error}</p>}
      <p className="text-[12.5px] leading-5 text-cx-muted">
        {mode === "main"
          ? <>Lost your device? <button type="button" onClick={() => { setMode("backup"); setError(null); }} className="font-medium text-cx-link hover:underline">Use a backup code</button>. It removes your old second steps so you can set up a new one.</>
          : <button type="button" onClick={() => { setMode("main"); setError(null); }} className="font-medium text-cx-link hover:underline">Back</button>}
      </p>
      <form action="/auth/signout" method="post"><button className="text-[12.5px] text-cx-muted hover:underline">Sign out</button></form>
    </div>
  );
}
