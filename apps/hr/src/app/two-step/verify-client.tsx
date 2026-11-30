"use client";
import { useState } from "react";
import { startAuthentication } from "@simplewebauthn/browser";
import { inputCls, labelCls, btnPrimary, btnGhost } from "@/components/ui";
import { beginPasskeyCheck, finishPasskeyCheck, useBackupCode } from "./actions";
import { browserDb, safeGo } from "./shared";

// The check after a password: a passkey (one tap), or the 6-digit code from an authenticator app, or a backup code.
export function VerifyClient({ passkeys, totp, codes, next }: { passkeys: boolean; totp: boolean; codes: boolean; next: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<"main" | "backup">("main");
  const go = () => window.location.assign(safeGo(next));

  async function passkey() {
    setBusy(true); setError(null);
    try {
      const begin = await beginPasskeyCheck();
      if (!begin.ok) throw new Error(begin.error);
      const response = await startAuthentication({ optionsJSON: begin.options as Parameters<typeof startAuthentication>[0]["optionsJSON"] });
      const done = await finishPasskeyCheck(response);
      if (!done.ok) throw new Error(done.error);
      go();
    } catch (e) {
      const m = e instanceof Error ? e.message : "";
      setError(/NotAllowed|cancel|abort|timed out/i.test(m) ? "The passkey check was cancelled. Try again." : m || "The passkey did not work. Please try again.");
      setBusy(false);
    }
  }

  async function code(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const value = String(new FormData(e.currentTarget).get("code") ?? "").replace(/\s+/g, "");
    if (!/^\d{6}$/.test(value)) return setError("Enter the 6 digits shown in your authenticator app.");
    setBusy(true); setError(null);
    const db = browserDb();
    const { data: list } = await db.auth.mfa.listFactors();
    const factor = list?.totp?.find((f) => f.status === "verified");
    if (!factor) { setBusy(false); return setError("No authenticator app is set up. Use a passkey or a backup code."); }
    const { error: err } = await db.auth.mfa.challengeAndVerify({ factorId: factor.id, code: value });
    if (err) { setBusy(false); return setError("That code did not work. Check the time on your phone and try the next code."); }
    go();
  }

  async function backup(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true); setError(null);
    const r = await useBackupCode(String(new FormData(e.currentTarget).get("backup") ?? ""));
    if (!r.ok) { setBusy(false); return setError(r.error); }
    window.location.assign(`/setup-2step?next=${encodeURIComponent(next)}`);
  }

  return (
    <div className="space-y-4 rounded-[10px] border border-cx-line bg-cx-card p-5">
      {mode === "main" ? (
        <>
          {passkeys && (
            <button type="button" disabled={busy} onClick={passkey} className={`${btnPrimary} w-full`}>{busy ? "Waiting for your passkey" : "Use your passkey"}</button>
          )}
          {passkeys && totp && <div className="flex items-center gap-3 text-[12px] text-cx-faint"><span className="h-px flex-1 bg-cx-line" />or<span className="h-px flex-1 bg-cx-line" /></div>}
          {totp && (
            <form onSubmit={code} className="space-y-3">
              <div>
                <label htmlFor="code" className={labelCls}>Code from your authenticator app</label>
                <input id="code" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={8} className={inputCls} autoFocus={!passkeys} />
              </div>
              <button disabled={busy} className={passkeys ? `${btnGhost} w-full` : `${btnPrimary} w-full`}>{busy ? "Checking" : "Check code"}</button>
            </form>
          )}
          {codes && <button type="button" onClick={() => { setMode("backup"); setError(null); }} className="text-[13px] font-medium text-cx-link hover:underline">Lost your device? Use a backup code</button>}
          {!codes && <p className="text-[12.5px] text-cx-muted">Lost your device? Ask your HR Head to reset your 2-step.</p>}
        </>
      ) : (
        <form onSubmit={backup} className="space-y-3">
          <div>
            <label htmlFor="backup" className={labelCls}>Backup code</label>
            <input id="backup" name="backup" autoComplete="off" autoCapitalize="characters" placeholder="XXXXX-XXXXX" className={inputCls} autoFocus />
            <p className="mt-1 text-[12px] text-cx-faint">A backup code works once. It removes your old passkey and app so you can set up a new one straight away.</p>
          </div>
          <button disabled={busy} className={`${btnPrimary} w-full`}>{busy ? "Checking" : "Use backup code"}</button>
          <button type="button" onClick={() => { setMode("main"); setError(null); }} className="text-[13px] font-medium text-cx-link hover:underline">Back</button>
        </form>
      )}
      {error && <p role="alert" className="text-[13px] text-cx-bad">{error}</p>}
    </div>
  );
}
