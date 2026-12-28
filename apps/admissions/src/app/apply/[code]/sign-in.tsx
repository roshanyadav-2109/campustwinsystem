"use client";
import { useActionState, useEffect } from "react";
import { requestCode, signIn, type CodeResult } from "./actions";
import { bigBtn, field, label, Note, Req } from "./portal-frame";

// Two steps: the email gets a one-time code (in the demo it is shown here; on live nothing can be sent until the institution connects
// its email), then the code opens the portal.
export function SignIn({ code, contact }: { code: string; contact: string | null }) {
  const [asked, ask, asking] = useActionState<CodeResult, FormData>(requestCode, null);
  const [signed, sign, signing] = useActionState<CodeResult, FormData>(signIn, null);
  useEffect(() => { if (signed?.go) window.location.assign(signed.go); }, [signed]);
  const email = signed?.email ?? asked?.email ?? "";
  if (asked?.step === "code" || signed?.step === "code") {
    return (
      <form action={sign} className="space-y-4">
        <input type="hidden" name="code" value={code} /><input type="hidden" name="email" value={email} />
        {asked?.noSender ? (
          <Note>This college has not connected its email yet, so the code could not be sent. Please contact the admissions office{contact ? ` (${contact})` : ""}.</Note>
        ) : asked?.demoCode ? (
          <Note>Demo: no email is sent here. Your code is <b className="font-semibold tracking-widest">{asked.demoCode}</b></Note>
        ) : <p className="break-words text-center text-[14px] text-cx-text-2">Code sent to {email}</p>}
        <div><label htmlFor="otp" className={label}>6-digit code<Req /></label>
          <input id="otp" name="otp" required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7} className={`${field} text-center text-[22px] tracking-[0.4em]`} autoFocus /></div>
        {signed?.error && <p role="alert" className="text-[13.5px] text-cx-bad">{signed.error}</p>}
        <button type="submit" disabled={signing} className={bigBtn}>{signing ? "Checking" : "Sign in"}</button>
      </form>
    );
  }
  return (
    <form action={ask} className="space-y-4">
      <input type="hidden" name="code" value={code} />
      <div><label htmlFor="email" className={label}>Your email<Req /></label>
        <input id="email" name="email" type="email" required maxLength={160} autoComplete="email" className={field} /></div>
      {asked?.error && <p role="alert" className="text-[13.5px] text-cx-bad">{asked.error}</p>}
      <button type="submit" disabled={asking} className={bigBtn}>{asking ? "Sending" : "Get a sign-in code"}</button>
    </form>
  );
}
