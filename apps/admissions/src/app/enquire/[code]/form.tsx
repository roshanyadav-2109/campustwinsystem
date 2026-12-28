"use client";
import { useActionState } from "react";
import { sendEnquiry, type EnquiryResult } from "./actions";
import { Section } from "@/components/ui";
import { bigBtn, check, Done, field as input, label, Req } from "@/app/apply/[code]/portal-frame";


export function EnquiryForm({ code, programmes, consent, utm, src }: { code: string; programmes: { id: number; name: string }[]; consent: string; utm: Record<string, string>; src: string }) {
  const [state, run, pending] = useActionState<EnquiryResult, FormData>(sendEnquiry, null);
  if (state?.done) {
    return (
      <Section>
        <Done title="Thank you">
          <p>A counsellor{state.done.name ? ` from ${state.done.name}` : ""} will call you soon.</p>
          {state.done.lead_no && <p>Enquiry number <b className="font-semibold text-cx-text">{state.done.lead_no}</b></p>}
        </Done>
      </Section>
    );
  }
  return (
    <Section>
    <form action={run} className="space-y-4">
      <input type="hidden" name="code" value={code} />
      <input type="hidden" name="src" value={src} />
      {Object.entries(utm).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <div className="absolute -left-[9999px]" aria-hidden="true"><label>Website<input name="website" tabIndex={-1} autoComplete="off" /></label></div>
      <div><label htmlFor="full_name" className={label}>Student&apos;s name<Req /></label><input id="full_name" name="full_name" required minLength={2} maxLength={120} autoComplete="name" className={input} /></div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div><label htmlFor="phone" className={label}>Mobile<Req /></label><input id="phone" name="phone" type="tel" inputMode="tel" required maxLength={20} autoComplete="tel" className={input} /></div>
        <div><label htmlFor="email" className={label}>Email</label><input id="email" name="email" type="email" maxLength={160} autoComplete="email" className={input} /></div>
      </div>
      {programmes.length > 0 && (
        <div><label htmlFor="programme_id" className={label}>Programme you like</label>
          <select id="programme_id" name="programme_id" defaultValue="" className={input}><option value="">Not sure yet</option>{programmes.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
      )}
      <div className="grid grid-cols-2 gap-3">
        <div><label htmlFor="city" className={label}>City</label><input id="city" name="city" maxLength={80} autoComplete="address-level2" className={input} /></div>
        <div><label htmlFor="state" className={label}>State</label><input id="state" name="state" maxLength={60} autoComplete="address-level1" className={input} /></div>
        <div><label htmlFor="last_exam" className={label}>Last exam</label><input id="last_exam" name="last_exam" maxLength={80} placeholder="Class 12 (CBSE)" className={input} /></div>
        <div><label htmlFor="last_exam_pct" className={label}>Marks (%)</label><input id="last_exam_pct" name="last_exam_pct" type="number" min={0} max={100} step="0.01" className={input} /></div>
      </div>
      <div><label htmlFor="note" className={label}>Your question</label><textarea id="note" name="note" rows={3} maxLength={500} className={input} /></div>
      <label className="flex items-start gap-3 text-[13.5px] leading-5 text-cx-text"><input type="checkbox" name="consent" required className={check} /><span>{consent}<Req /></span></label>
      {state?.error && <p role="alert" className="text-[13.5px] text-cx-bad">{state.error}</p>}
      <button type="submit" disabled={pending} className={bigBtn}>{pending ? "Sending" : "Send enquiry"}</button>
    </form>
    </Section>
  );
}
