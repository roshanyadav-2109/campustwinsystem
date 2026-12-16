"use client";
import { useActionState, useEffect } from "react";
import { requestCode, signIn, type CodeResult } from "./actions";

const input = "w-full rounded-md border border-cx-line-strong bg-cx-card px-2.5 py-2 text-[14px] text-cx-text outline-none focus:border-cx-text focus:ring-1 focus:ring-cx-text";
const button = "inline-flex h-10 items-center justify-center rounded-md bg-cx-text px-4 text-[14px] font-medium text-white hover:bg-black disabled:opacity-50";

// Two steps: the email gets a one-time code (in the demo it is shown here; on live nothing can be sent until the institution connects
// its email), then the code opens the portal.
export function SignIn({ code, contact }: { code: string; contact: string | null }) {
  const [asked, ask, asking] = useActionState<CodeResult, FormData>(requestCode, null);
  const [signed, sign, signing] = useActionState<CodeResult, FormData>(signIn, null);
  useEffect(() => { if (signed?.go) window.location.assign(signed.go); }, [signed]);
  const email = signed?.email ?? asked?.email ?? "";
  if (asked?.step === "code" || signed?.step === "code") {
    return (
      <form action={sign} className="space-y-3">
        <input type="hidden" name="code" value={code} /><input type="hidden" name="email" value={email} />
        {asked?.noSender ? (
          <p role="status" className="rounded-md border border-cx-line bg-cx-raised px-3 py-2 text-[13.5px] text-cx-text-2">This college has not connected its email yet, so the code could not be sent. Please contact the admissions office{contact ? ` (${contact})` : ""}.</p>
        ) : asked?.demoCode ? (
          <p role="status" className="rounded-md border border-cx-line bg-cx-raised px-3 py-2 text-[13.5px] text-cx-text-2">Demo: no email is sent here. Your code is <b className="font-semibold tracking-widest text-cx-text">{asked.demoCode}</b></p>
        ) : <p className="text-[13.5px] text-cx-text-2">We sent a 6-digit code to {email}.</p>}
        <div><label htmlFor="otp" className="mb-1 block text-[13px] font-medium text-cx-text-2">6-digit code<span className="text-cx-bad" aria-hidden="true"> *</span></label>
          <input id="otp" name="otp" required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7} className={input} /></div>
        {signed?.error && <p role="alert" className="text-[13.5px] text-cx-bad">{signed.error}</p>}
        <button type="submit" disabled={signing} className={button}>{signing ? "Checking" : "Sign in"}</button>
      </form>
    );
  }
  return (
    <form action={ask} className="space-y-3">
      <input type="hidden" name="code" value={code} />
      <div><label htmlFor="email" className="mb-1 block text-[13px] font-medium text-cx-text-2">Your email<span className="text-cx-bad" aria-hidden="true"> *</span></label>
        <input id="email" name="email" type="email" required maxLength={160} autoComplete="email" className={input} /></div>
      {asked?.error && <p role="alert" className="text-[13.5px] text-cx-bad">{asked.error}</p>}
      <button type="submit" disabled={asking} className={button}>{asking ? "Sending" : "Get a sign-in code"}</button>
      <p className="text-[12.5px] text-cx-muted">No password: each time you sign in we send a fresh code to this email.</p>
    </form>
  );
}
