"use client";
/* eslint-disable @next/next/no-img-element -- the QR code is a data: image made by the auth server */
import { useState } from "react";
import { startRegistration, browserSupportsWebAuthn } from "@simplewebauthn/browser";
import { passkeyRegisterOptions, passkeyRegisterVerify, totpEnrol, totpEnrolVerify } from "@/app/two-step/actions";
import { inputCls, plainCls, primaryCls } from "@/components/auth/shell";

function deviceName(): string {
  const ua = navigator.userAgent;
  return /iPhone|iPad/.test(ua) ? "iPhone or iPad" : /Android/.test(ua) ? "Android phone" : /Mac/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows PC" : "This device";
}

export function SetupForm({ next, fingerprint = true }: { next: string; fingerprint?: boolean }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [app, setApp] = useState<{ factorId: string; qr: string; secret: string } | null>(null);
  const [code, setCode] = useState("");
  const [codes, setCodes] = useState<string[] | null>(null);
  const [saved, setSaved] = useState(false);
  const go = (to: string) => window.location.assign(to); // eslint-disable-line @next/next/no-location-assign-relative-destination
  const finish = (c: string[] | null) => (c && c.length ? setCodes(c) : go(next));

  async function passkey() {
    setBusy("passkey"); setError(null);
    try {
      if (!browserSupportsWebAuthn()) { setError("This browser can't set up a fingerprint. Use an authenticator app instead."); return; }
      const o = await passkeyRegisterOptions();
      if (!o.ok) { setError(o.error); return; }
      let resp;
      try { resp = await startRegistration({ optionsJSON: o.options }); }
      catch { setError("The fingerprint wasn't set up. Try again, or use an authenticator app."); return; }
      const v = await passkeyRegisterVerify(resp, deviceName());
      if (!v.ok) { setError(v.error); return; }
      finish(v.codes);
    } finally { setBusy(null); }
  }
  async function startApp() {
    setBusy("app"); setError(null);
    const r = await totpEnrol();
    setBusy(null);
    if (!r.ok) { setError(r.error); return; }
    setApp({ factorId: r.factorId, qr: r.qr, secret: r.secret });
  }
  async function confirmApp(e: React.FormEvent) {
    e.preventDefault();
    if (!app) return;
    setBusy("code"); setError(null);
    const r = await totpEnrolVerify(app.factorId, code);
    setBusy(null);
    if (!r.ok) { setError(r.error); return; }
    finish(r.codes);
  }

  if (codes) {
    const text = codes.join("\n");
    return (
      <div className="mt-6 space-y-4">
        <p className="text-[14px] leading-6 text-cx-text">Your second step is ready. Keep these 10 backup codes somewhere safe. Each works once if you lose your device. <b>They are shown only now.</b></p>
        <div className="grid grid-cols-2 gap-x-6 gap-y-1 rounded-md border border-cx-line-strong bg-white p-4 font-mono text-[14px] text-cx-text">{codes.map((c) => <span key={c}>{c}</span>)}</div>
        <div className="flex gap-2">
          <button type="button" className={plainCls} onClick={() => navigator.clipboard?.writeText(text).catch(() => {})}>Copy</button>
          <button type="button" className={plainCls} onClick={() => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([`CampusTwin backup codes\n\n${text}\n`], { type: "text/plain" })); a.download = "campustwin-backup-codes.txt"; a.click(); }}>Download</button>
        </div>
        <label className="flex items-center gap-2 text-[13.5px] text-cx-text"><input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} /> I have saved these codes</label>
        <button type="button" className={primaryCls} disabled={!saved} onClick={() => go(next)}>Continue</button>
      </div>
    );
  }
  return (
    <div className="mt-6 space-y-5">
      {error && <p role="alert" className="rounded-md border border-cx-bad/25 bg-cx-bad/[0.06] px-3 py-2 text-[13px] text-cx-bad">{error}</p>}
      {!app ? (
        <>
          {fingerprint && <div>
            <button type="button" className={primaryCls} disabled={busy !== null} onClick={passkey}>{busy === "passkey" ? "Waiting for your device…" : "Use your fingerprint or face (recommended)"}</button>
            <p className="mt-1.5 text-[12.5px] leading-5 text-cx-muted">One touch with your phone or laptop&apos;s fingerprint, face or screen lock. It is kept safe by your Google, Microsoft or Apple account, so a new phone is no problem. You can also use it to sign in without a password.</p>
          </div>}
          <div>
            <button type="button" className={fingerprint ? plainCls : primaryCls} disabled={busy !== null} onClick={startApp}>{busy === "app" ? "One moment…" : fingerprint ? "Use an authenticator app instead" : "Set up an authenticator app"}</button>
            <p className="mt-1.5 text-[12.5px] leading-5 text-cx-muted">Google Authenticator, Microsoft Authenticator or similar. The same QR code can be scanned on more than one phone, so scan it on each phone that should have the code.</p>
          </div>
        </>
      ) : (
        <form onSubmit={confirmApp} className="space-y-3">
          <p className="text-[14px] leading-6 text-cx-text">Scan this with your authenticator app, then type the 6-digit code it shows.</p>
          <img src={app.qr} alt="QR code for your authenticator app" className="h-44 w-44 rounded-md border border-cx-line-strong bg-white p-2" />
          <p className="text-[12.5px] text-cx-muted">Can&apos;t scan? Type this key into the app: <span className="select-all break-all font-mono text-cx-text">{app.secret}</span></p>
          <input inputMode="numeric" autoComplete="one-time-code" maxLength={7} placeholder="6-digit code" value={code} onChange={(e) => setCode(e.target.value)} className={inputCls} />
          <button type="submit" className={primaryCls} disabled={busy !== null || code.replace(/\s/g, "").length < 6}>{busy === "code" ? "Checking…" : "Confirm"}</button>
          <button type="button" className="text-[13px] text-cx-muted underline" onClick={() => { setApp(null); setCode(""); setError(null); }}>Back</button>
        </form>
      )}
    </div>
  );
}
