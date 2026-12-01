"use client";
import { useState } from "react";
import { totpEnrolStart, totpEnrolVerify } from "@/lib/auth/actions";
import { inputCls, labelCls, btnPrimary } from "@/components/ui";

type Totp = { factorId: string; qr: string; secret: string };

export function SetupForm({ next }: { next: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [totp, setTotp] = useState<Totp | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [saved, setSaved] = useState(false);

  async function startTotp() {
    setBusy(true); setError(null);
    const r = await totpEnrolStart();
    setBusy(false);
    if (r.error || !r.factorId || !r.qr || !r.secret) return setError(r.error ?? "Could not start.");
    setTotp({ factorId: r.factorId, qr: r.qr, secret: r.secret });
  }
  async function verifyTotp(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!totp) return;
    setBusy(true); setError(null);
    const r = await totpEnrolVerify(totp.factorId, String(new FormData(e.currentTarget).get("code") ?? ""));
    setBusy(false);
    if (r.error) return setError(r.error);
    setCodes(r.codes ?? []);
  }

  if (codes) {
    return (
      <div className="space-y-4">
        <p className="text-[14px] font-medium text-cx-text">Second step is set up.</p>
        {codes.length > 0 && (
          <>
            <p className="text-[13.5px] leading-6 text-cx-text-2">Keep these backup codes somewhere safe. Each works once, if you lose your device. They are shown only now.</p>
            <ul className="grid grid-cols-2 gap-x-4 gap-y-1 rounded-md border border-cx-line bg-cx-raised p-3 font-mono text-[14px] text-cx-text">{codes.map((c) => <li key={c}>{c}</li>)}</ul>
            <label className="flex items-center gap-2 text-[13.5px] text-cx-text-2"><input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} className="h-4 w-4 accent-cx-text" /> I have saved these codes</label>
          </>
        )}
        <button type="button" disabled={codes.length > 0 && !saved} onClick={() => window.location.assign(next)} className={`${btnPrimary} w-full`}>Continue</button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div>
        <p className="text-[14px] font-medium text-cx-text">Set up your authenticator app</p>
        <p className="mt-1 text-[13px] leading-5 text-cx-muted">Each sign-in with your password also asks for a 6-digit code from an authenticator app. You get backup codes in case you lose your phone.</p>
        {!totp ? (
          <button type="button" onClick={startTotp} disabled={busy} className={`${btnPrimary} mt-2 w-full`}>Set up authenticator app</button>
        ) : (
          <form onSubmit={verifyTotp} className="mt-2 space-y-3">
            <p className="text-[13px] leading-5 text-cx-muted">Scan this with Google Authenticator or Microsoft Authenticator, then type the 6 digits it shows.</p>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={totp.qr} alt="QR code for your authenticator app" width={176} height={176} className="mx-auto rounded-md border border-cx-line bg-white p-2" />
            <p className="break-all text-center font-mono text-[12.5px] text-cx-text-2">Or type this key: {totp.secret}</p>
            <div><label htmlFor="code" className={labelCls}>6-digit code</label><input id="code" name="code" inputMode="numeric" autoComplete="one-time-code" required className={inputCls} /></div>
            <button type="submit" disabled={busy} className={`${btnPrimary} w-full`}>{busy ? "Checking" : "Confirm"}</button>
          </form>
        )}
      </div>
      {error && <p role="alert" className="text-[13px] text-cx-bad">{error}</p>}
      <form action="/auth/signout" method="post"><button className="text-[12.5px] text-cx-muted hover:underline">Sign out</button></form>
    </div>
  );
}
