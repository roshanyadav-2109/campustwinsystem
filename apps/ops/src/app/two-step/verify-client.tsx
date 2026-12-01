"use client";
import { useState } from "react";
import { inputCls, labelCls, btnPrimary } from "@/components/ui";
import { useBackupCode as redeemBackupCode } from "./actions";
import { browserDb, safeGo } from "./shared";

// The check after a password: the 6-digit code from an authenticator app, or a backup code if the phone is lost.
export function VerifyClient({ codes, next }: { codes: boolean; next: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<"main" | "backup">("main");
  const go = () => window.location.assign(safeGo(next));

  async function code(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const value = String(new FormData(e.currentTarget).get("code") ?? "").replace(/\s+/g, "");
    if (!/^\d{6}$/.test(value)) return setError("Enter the 6 digits shown in your authenticator app.");
    setBusy(true); setError(null);
    const db = browserDb();
    const { data: list } = await db.auth.mfa.listFactors();
    const factor = list?.totp?.find((f) => f.status === "verified");
    if (!factor) { setBusy(false); return setError("No authenticator app is set up. Use a backup code or ask your office to reset your 2-step in CampusTwin."); }
    const { error: err } = await db.auth.mfa.challengeAndVerify({ factorId: factor.id, code: value });
    if (err) { setBusy(false); return setError("That code did not work. Check the time on your phone and try the next code."); }
    go();
  }

  async function backup(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true); setError(null);
    const r = await redeemBackupCode(String(new FormData(e.currentTarget).get("backup") ?? ""));
    if (!r.ok) { setBusy(false); return setError(r.error); }
    window.location.assign(`/setup-2step?next=${encodeURIComponent(next)}`);
  }

  return (
    <div className="space-y-4 rounded-[10px] border border-cx-line bg-cx-card p-5">
      {mode === "main" ? (
        <>
          {(
            <form onSubmit={code} className="space-y-3">
              <div>
                <label htmlFor="code" className={labelCls}>Code from your authenticator app</label>
                <input id="code" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={8} className={inputCls} autoFocus />
              </div>
              <button disabled={busy} className={`${btnPrimary} w-full`}>{busy ? "Checking" : "Check code"}</button>
            </form>
          )}
          {codes && <button type="button" onClick={() => { setMode("backup"); setError(null); }} className="text-[13px] font-medium text-cx-link hover:underline">Lost your phone? Use a backup code</button>}
          {!codes && <p className="text-[12.5px] text-cx-muted">Lost your phone? Ask your office to reset your 2-step in CampusTwin.</p>}
        </>
      ) : (
        <form onSubmit={backup} className="space-y-3">
          <div>
            <label htmlFor="backup" className={labelCls}>Backup code</label>
            <input id="backup" name="backup" autoComplete="off" autoCapitalize="characters" placeholder="XXXXX-XXXXX" className={inputCls} autoFocus />
            <p className="mt-1 text-[12px] text-cx-faint">A backup code works once. It removes your old authenticator so you can set up a new one straight away.</p>
          </div>
          <button disabled={busy} className={`${btnPrimary} w-full`}>{busy ? "Checking" : "Use backup code"}</button>
          <button type="button" onClick={() => { setMode("main"); setError(null); }} className="text-[13px] font-medium text-cx-link hover:underline">Back</button>
        </form>
      )}
      {error && <p role="alert" className="text-[13px] text-cx-bad">{error}</p>}
    </div>
  );
}
