"use client";
import { useActionState, useEffect, useRef } from "react";
import { addStudent, partnerCode, partnerSignIn, type PResult } from "./actions";

const input = "w-full rounded-md border border-cx-line-strong bg-cx-card px-2.5 py-2 text-[14px] text-cx-text outline-none focus:border-cx-text focus:ring-1 focus:ring-cx-text";
const button = "inline-flex h-10 items-center justify-center rounded-md bg-cx-text px-4 text-[14px] font-medium text-white hover:bg-black disabled:opacity-50";
const label = "mb-1 block text-[13px] font-medium text-cx-text-2";

export function PartnerSignIn({ code }: { code: string }) {
  const [asked, ask, asking] = useActionState<PResult, FormData>(partnerCode, null);
  const [signed, sign, signing] = useActionState<PResult, FormData>(partnerSignIn, null);
  useEffect(() => { if (signed?.go) window.location.assign(signed.go); }, [signed]);
  const email = signed?.email ?? asked?.email ?? "";
  if (asked?.step === "code" || signed?.step === "code") {
    return (
      <form action={sign} className="space-y-3">
        <input type="hidden" name="code" value={code} /><input type="hidden" name="email" value={email} />
        {asked?.noSender ? <p role="status" className="rounded-md bg-cx-raised px-3 py-2 text-[13.5px] text-cx-text-2">The institution has not connected its email yet. Ask the admissions office for your access link.</p>
          : asked?.demoCode ? <p role="status" className="rounded-md bg-cx-raised px-3 py-2 text-[13.5px] text-cx-text-2">Demo: no email is sent. Your code is <b className="tracking-widest">{asked.demoCode}</b></p>
          : <p className="text-[13.5px] text-cx-text-2">If {email} is a partner email, a 6-digit code is on its way.</p>}
        <div><label htmlFor="otp" className={label}>6-digit code *</label><input id="otp" name="otp" required inputMode="numeric" autoComplete="one-time-code" maxLength={7} className={input} /></div>
        {signed?.error && <p role="alert" className="text-[13.5px] text-cx-bad">{signed.error}</p>}
        <button disabled={signing} className={button}>{signing ? "Checking" : "Sign in"}</button>
      </form>
    );
  }
  return (
    <form action={ask} className="space-y-3">
      <input type="hidden" name="code" value={code} />
      <div><label htmlFor="email" className={label}>Your partner email *</label><input id="email" name="email" type="email" required maxLength={160} autoComplete="email" className={input} /></div>
      {asked?.error && <p role="alert" className="text-[13.5px] text-cx-bad">{asked.error}</p>}
      <button disabled={asking} className={button}>{asking ? "Sending" : "Get a sign-in code"}</button>
    </form>
  );
}

export function AddStudent({ code, programmes }: { code: string; programmes: { id: number; name: string }[] }) {
  const ref = useRef<HTMLFormElement>(null);
  const [state, run, pending] = useActionState<PResult, FormData>(async (p: PResult, f: FormData) => { const r = await addStudent(p, f); if (r?.ok) ref.current?.reset(); return r; }, null);
  return (
    <form ref={ref} action={run} className="space-y-3">
      <input type="hidden" name="code" value={code} />
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label className={label}>Student&apos;s name *</label><input name="full_name" required maxLength={120} className={input} /></div>
        <div><label className={label}>Mobile *</label><input name="phone" type="tel" maxLength={20} className={input} /></div>
        <div><label className={label}>Email</label><input name="email" type="email" maxLength={160} className={input} /></div>
        <div><label className={label}>City</label><input name="city" maxLength={80} className={input} /></div>
        <div><label className={label}>Interested in</label><select name="programme_id" className={input}><option value="">Not sure yet</option>{programmes.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
        <div><label className={label}>Note</label><input name="note" maxLength={300} className={input} /></div>
      </div>
      <label className="flex items-start gap-2 text-[13.5px] text-cx-text"><input type="checkbox" name="consent" className="mt-0.5 h-4 w-4 accent-cx-text" /> The student (or parent) agreed that the institution may contact them. *</label>
      {state?.error && <p role="alert" className="text-[13.5px] text-cx-bad">{state.error}</p>}
      {state?.ok && <p role="status" className="text-[13.5px] text-cx-text">{state.ok}</p>}
      <button disabled={pending} className={button}>{pending ? "Adding" : "Add student"}</button>
    </form>
  );
}
