"use client";
import { useState } from "react";
import { startRegistration, browserSupportsWebAuthn } from "@simplewebauthn/browser";
import { inputCls, labelCls, btnPrimary, btnGhost } from "@/components/ui";
import { beginPasskeyRegistration, finishPasskeyRegistration, issueBackupCodes } from "./actions";
import { browserDb, safeGo } from "./shared";

type Step = "choose" | "app" | "codes";
type Totp = { factorId: string; qr: string; secret: string };

// First set-up of the second step: a passkey (recommended) or an authenticator app. Then, once, 10 backup codes.
export function SetupClient({ next, first }: { next: string; first: boolean }) {
  const [step, setStep] = useState<Step>("choose");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [totp, setTotp] = useState<Totp | null>(null);
  const [codes, setCodes] = useState<string[]>([]);
  const [saved, setSaved] = useState(false);
  const go = () => window.location.assign(safeGo(next));

  async function finish() {
    if (!first) return go();
    const r = await issueBackupCodes();
    if (!r.ok) { setBusy(false); return setError(r.error); }
    setCodes(r.codes); setStep("codes"); setBusy(false);
  }

  async function passkey() {
    setBusy(true); setError(null);
    try {
      const begin = await beginPasskeyRegistration();
      if (!begin.ok) throw new Error(begin.error);
      const response = await startRegistration({ optionsJSON: begin.options as Parameters<typeof startRegistration>[0]["optionsJSON"] });
      const done = await finishPasskeyRegistration(response, "Passkey");
      if (!done.ok) throw new Error(done.error);
      await finish();
    } catch (e) {
      const m = e instanceof Error ? e.message : "";
      setError(/NotAllowed|cancel|abort|timed out/i.test(m) ? "Setting up the passkey was cancelled. Try again." : m || "The passkey could not be set up. Try an authenticator app instead.");
      setBusy(false);
    }
  }

  async function startApp() {
    setBusy(true); setError(null);
    const db = browserDb();
    // an earlier, unfinished try leaves an unverified entry that would block a new one
    const { data: list } = await db.auth.mfa.listFactors();
    for (const f of list?.all ?? []) if (f.status === "unverified") await db.auth.mfa.unenroll({ factorId: f.id });
    const { data, error: err } = await db.auth.mfa.enroll({ factorType: "totp", issuer: "Eternity", friendlyName: "Authenticator app" });
    setBusy(false);
    if (err || !data) return setError("The authenticator app could not be set up. Please try again.");
    setTotp({ factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
    setStep("app");
  }

  async function verifyApp(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!totp) return;
    const value = String(new FormData(e.currentTarget).get("code") ?? "").replace(/\s+/g, "");
    if (!/^\d{6}$/.test(value)) return setError("Enter the 6 digits shown in your authenticator app.");
    setBusy(true); setError(null);
    const { error: err } = await browserDb().auth.mfa.challengeAndVerify({ factorId: totp.factorId, code: value });
    if (err) { setBusy(false); return setError("That code did not work. Check the time on your phone and try the next code."); }
    await finish();
  }

  if (step === "codes") {
    return (
      <div className="space-y-4 rounded-[10px] border border-cx-line bg-cx-card p-5">
        <p className="text-[13.5px] leading-6 text-cx-text-2">Keep these 10 backup codes somewhere safe. Each works once if you lose your passkey or phone. They are shown only now.</p>
        <ul className="grid grid-cols-2 gap-x-4 gap-y-1 rounded-md bg-cx-raised p-3 font-mono text-[14px] text-cx-text">{codes.map((c) => <li key={c}>{c}</li>)}</ul>
        <div className="flex gap-2">
          <button type="button" className={btnGhost} onClick={() => navigator.clipboard?.writeText(codes.join("\n")).catch(() => {})}>Copy</button>
          <button type="button" className={btnGhost} onClick={() => window.print()}>Print</button>
        </div>
        <label className="flex items-center gap-2 text-[13.5px] text-cx-text-2"><input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} /> I have saved my backup codes</label>
        <button type="button" disabled={!saved} onClick={go} className={`${btnPrimary} w-full`}>Continue</button>
      </div>
    );
  }

  return (
    <div className="space-y-4 rounded-[10px] border border-cx-line bg-cx-card p-5">
      {step === "choose" && (
        <>
          <button type="button" disabled={busy} onClick={passkey} className={`${btnPrimary} w-full`}>{busy ? "Waiting for your device" : "Use a passkey (recommended)"}</button>
          <p className="text-[12.5px] leading-5 text-cx-muted">One tap with your phone or laptop screen lock or fingerprint. It is kept safe and recoverable through your Google, Microsoft or Apple account.</p>
          <div className="flex items-center gap-3 text-[12px] text-cx-faint"><span className="h-px flex-1 bg-cx-line" />or<span className="h-px flex-1 bg-cx-line" /></div>
          <button type="button" disabled={busy} onClick={startApp} className={`${btnGhost} w-full`}>Use an authenticator app instead</button>
          {typeof window !== "undefined" && !browserSupportsWebAuthn() && <p className="text-[12.5px] text-cx-muted">This browser does not support passkeys. Use an authenticator app.</p>}
        </>
      )}
      {step === "app" && totp && (
        <form onSubmit={verifyApp} className="space-y-3">
          <p className="text-[13.5px] leading-6 text-cx-text-2">Scan this with Google Authenticator or Microsoft Authenticator, then type the 6 digits it shows.</p>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={totp.qr} alt="QR code for your authenticator app" className="mx-auto h-40 w-40 rounded-md bg-white p-1" />
          <p className="text-center text-[12px] text-cx-faint">Cannot scan? Enter this key: <span className="select-all break-all font-mono text-cx-text-2">{totp.secret}</span></p>
          <div><label htmlFor="code" className={labelCls}>6-digit code</label><input id="code" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={8} className={inputCls} autoFocus /></div>
          <button disabled={busy} className={`${btnPrimary} w-full`}>{busy ? "Checking" : "Turn on"}</button>
        </form>
      )}
      {error && <p role="alert" className="text-[13px] text-cx-bad">{error}</p>}
    </div>
  );
}
