"use client";
import { useState } from "react";
import { startAuthentication, browserSupportsWebAuthn } from "@simplewebauthn/browser";
import { passkeyAuthOptions, passkeyAuthVerify, totpVerify, useBackupCode } from "@/app/two-step/actions";
import { inputCls, plainCls, primaryCls } from "@/components/auth/shell";

export function VerifyForm({ next, passkeys, totp }: { next: string; passkeys: boolean; totp: boolean }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [backup, setBackup] = useState(false);
  const [backupCode, setBackupCode] = useState("");
  const go = (to: string) => window.location.assign(to); // eslint-disable-line @next/next/no-location-assign-relative-destination

  async function passkey() {
    setBusy("passkey"); setError(null);
    try {
      if (!browserSupportsWebAuthn()) { setError("This browser can't use fingerprint. Use another way."); return; }
      const o = await passkeyAuthOptions();
      if (!o.ok) { setError(o.error); return; }
      let resp;
      try { resp = await startAuthentication({ optionsJSON: o.options }); }
      catch { setError("The fingerprint wasn't used. Try again, or use another way."); return; }
      const v = await passkeyAuthVerify(resp);
      if (!v.ok) { setError(v.error); return; }
      go(next);
    } finally { setBusy(null); }
  }
  async function app(e: React.FormEvent) {
    e.preventDefault();
    setBusy("totp"); setError(null);
    const r = await totpVerify(code);
    if (!r.ok) { setError(r.error); setBusy(null); return; }
    go(next);
  }
  async function useCode(e: React.FormEvent) {
    e.preventDefault();
    setBusy("backup"); setError(null);
    const r = await useBackupCode(backupCode);
    if (!r.ok) { setError(r.error); setBusy(null); return; }
    go(r.to + "?next=" + encodeURIComponent(next));
  }
  return (
    <div className="mt-6 space-y-5">
      {error && <p role="alert" className="rounded-md border border-cx-bad/25 bg-cx-bad/[0.06] px-3 py-2 text-[13px] text-cx-bad">{error}</p>}
      {passkeys && (
        <div>
          <button type="button" className={primaryCls} disabled={busy !== null} onClick={passkey}>{busy === "passkey" ? "Waiting for your device…" : "Use your fingerprint or face"}</button>
          <p className="mt-1.5 text-[12.5px] text-cx-muted">Your phone or laptop asks for its screen lock or fingerprint.</p>
        </div>
      )}
      {totp && (
        <form onSubmit={app} className="space-y-2">
          <label className="block text-[13px] font-medium text-cx-text" htmlFor="code">Code from your authenticator app</label>
          <input id="code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} placeholder="6-digit code" value={code} onChange={(e) => setCode(e.target.value)} className={inputCls} />
          <button type="submit" className={passkeys ? plainCls : primaryCls} disabled={busy !== null || code.replace(/\s/g, "").length < 6}>{busy === "totp" ? "Checking…" : "Confirm"}</button>
        </form>
      )}
      <div className="border-t border-cx-line pt-4">
        {!backup ? (
          <button type="button" className="text-[13px] text-cx-muted underline" onClick={() => setBackup(true)}>Lost your device? Use a backup code</button>
        ) : (
          <form onSubmit={useCode} className="space-y-2">
            <label className="block text-[13px] font-medium text-cx-text" htmlFor="bk">Backup code</label>
            <input id="bk" autoComplete="off" placeholder="XXXXX-XXXXX" value={backupCode} onChange={(e) => setBackupCode(e.target.value)} className={inputCls} />
            <p className="text-[12.5px] leading-5 text-cx-muted">A backup code works once and removes your old fingerprint or authenticator. You then set up a new one straight away.</p>
            <button type="submit" className={plainCls} disabled={busy !== null || backupCode.replace(/[^A-Za-z0-9]/g, "").length < 10}>{busy === "backup" ? "Checking…" : "Use this code"}</button>
          </form>
        )}
      </div>
    </div>
  );
}
