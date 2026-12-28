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
        <p role="status" className="flex items-center gap-3 text-[16px] font-semibold text-cx-text"><span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#16a765] text-white"><svg width="18" height="18" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M2.5 6.4l2.4 2.3 4.6-5" /></svg></span>Second step is set up</p>
        {codes.length > 0 && (
          <>
            <p className="text-[13.5px] leading-6 text-cx-text-2">Save these backup codes. They are shown only now.</p>
            <ul className="grid grid-cols-2 gap-x-4 gap-y-1 rounded-lg bg-[#f6f7fb] p-3 font-mono text-[14px] text-cx-text">{codes.map((c) => <li key={c}>{c}</li>)}</ul>
            <label className="flex items-center gap-2 text-[13.5px] text-cx-text-2"><input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} className="h-4 w-4 accent-cx-text" /> I have saved these codes</label>
          </>
        )}
        <button type="button" disabled={codes.length > 0 && !saved} onClick={() => window.location.assign(next)} className={`${btnPrimary} !h-11 !text-[15px] w-full`}>Continue</button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div>
        {!totp ? (
          <button type="button" onClick={startTotp} disabled={busy} className={`${btnPrimary} !h-11 w-full !text-[15px]`}>Set up authenticator app</button>
        ) : (
          <form onSubmit={verifyTotp} className="space-y-3">
            <p className="text-[13px] leading-5 text-cx-muted">Scan with Google or Microsoft Authenticator.</p>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={totp.qr} alt="QR code for your authenticator app" width={176} height={176} className="mx-auto edge rounded-lg bg-white p-2" />
            <p className="break-all text-center font-mono text-[12.5px] text-cx-text-2">Or type this key: {totp.secret}</p>
            <div><label htmlFor="code" className={labelCls}>6-digit code</label><input id="code" name="code" inputMode="numeric" autoComplete="one-time-code" required className={`${inputCls} !h-11`} /></div>
            <button type="submit" disabled={busy} className={`${btnPrimary} !h-11 !text-[15px] w-full`}>{busy ? "Checking" : "Confirm"}</button>
          </form>
        )}
      </div>
      {error && <p role="alert" className="text-[13px] text-cx-bad">{error}</p>}
      <form action="/auth/signout" method="post"><button className="text-[12.5px] text-cx-muted hover:underline">Sign out</button></form>
    </div>
  );
}
