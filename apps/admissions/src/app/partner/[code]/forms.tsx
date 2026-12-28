"use client";
import { useActionState, useEffect, useRef } from "react";
import { addStudent, partnerCode, partnerSignIn, type PResult } from "./actions";
import { bigBtn, check, field as input, label, Note, Req } from "@/app/apply/[code]/portal-frame";

export function PartnerSignIn({ code }: { code: string }) {
  const [asked, ask, asking] = useActionState<PResult, FormData>(partnerCode, null);
  const [signed, sign, signing] = useActionState<PResult, FormData>(partnerSignIn, null);
  useEffect(() => { if (signed?.go) window.location.assign(signed.go); }, [signed]);
  const email = signed?.email ?? asked?.email ?? "";
  if (asked?.step === "code" || signed?.step === "code") {
    return (
      <form action={sign} className="space-y-4">
        <input type="hidden" name="code" value={code} /><input type="hidden" name="email" value={email} />
        {asked?.noSender ? <Note>The institution has not connected its email yet. Ask the admissions office for your access link.</Note>
          : asked?.demoCode ? <Note>Demo: no email is sent. Your code is <b className="tracking-widest">{asked.demoCode}</b></Note>
          : <p className="break-words text-center text-[14px] text-cx-text-2">If {email} is a partner email, a code is on its way.</p>}
        <div><label htmlFor="otp" className={label}>6-digit code<Req /></label><input id="otp" name="otp" required inputMode="numeric" autoComplete="one-time-code" maxLength={7} className={`${input} text-center text-[22px] tracking-[0.4em]`} /></div>
        {signed?.error && <p role="alert" className="text-[13.5px] text-cx-bad">{signed.error}</p>}
        <button disabled={signing} className={bigBtn}>{signing ? "Checking" : "Sign in"}</button>
      </form>
    );
  }
  return (
    <form action={ask} className="space-y-4">
      <input type="hidden" name="code" value={code} />
      <div><label htmlFor="email" className={label}>Your partner email<Req /></label><input id="email" name="email" type="email" required maxLength={160} autoComplete="email" className={input} /></div>
      {asked?.error && <p role="alert" className="text-[13.5px] text-cx-bad">{asked.error}</p>}
      <button disabled={asking} className={bigBtn}>{asking ? "Sending" : "Get a sign-in code"}</button>
    </form>
  );
}

export function AddStudent({ code, programmes }: { code: string; programmes: { id: number; name: string }[] }) {
  const ref = useRef<HTMLFormElement>(null);
  const [state, run, pending] = useActionState<PResult, FormData>(async (p: PResult, f: FormData) => { const r = await addStudent(p, f); if (r?.ok) ref.current?.reset(); return r; }, null);
  return (
    <form ref={ref} action={run} className="space-y-4">
      <input type="hidden" name="code" value={code} />
      <div className="space-y-4">
        <div><label htmlFor="s_full_name" className={label}>Student&apos;s name<Req /></label><input id="s_full_name" name="full_name" required maxLength={120} className={input} /></div>
        <div><label htmlFor="s_phone" className={label}>Mobile<Req /></label><input id="s_phone" name="phone" type="tel" maxLength={20} className={input} /></div>
        <div><label htmlFor="s_email" className={label}>Email</label><input id="s_email" name="email" type="email" maxLength={160} className={input} /></div>
        <div><label htmlFor="s_city" className={label}>City</label><input id="s_city" name="city" maxLength={80} className={input} /></div>
        <div><label htmlFor="s_programme_id" className={label}>Interested in</label><select id="s_programme_id" name="programme_id" className={input}><option value="">Not sure yet</option>{programmes.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
        <div><label htmlFor="s_note" className={label}>Note</label><input id="s_note" name="note" maxLength={300} className={input} /></div>
      </div>
      <label className="flex items-start gap-3 text-[13.5px] leading-5 text-cx-text"><input type="checkbox" name="consent" className={check} /><span>The student (or parent) agreed that the institution may contact them.<Req /></span></label>
      {state?.error && <p role="alert" className="text-[13.5px] text-cx-bad">{state.error}</p>}
      {state?.ok && <p role="status" className="rounded-lg bg-[#e1f8ec] px-4 py-3 text-[14px] text-[#0f7f50]">{state.ok}</p>}
      <button disabled={pending} className={bigBtn}>{pending ? "Adding" : "Add student"}</button>
    </form>
  );
}
