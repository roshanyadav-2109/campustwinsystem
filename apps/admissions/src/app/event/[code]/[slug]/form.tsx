"use client";
import { useActionState } from "react";
import { register, type RegResult } from "./actions";
import { Section } from "@/components/ui";
import { bigBtn, check, Done, field as input, label, Req } from "@/app/apply/[code]/portal-frame";

const when = (t: string) => new Date(t).toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

export function RegisterForm({ code, slug, programmes, consent, utm }: { code: string; slug: string; programmes: { id: number; name: string }[]; consent: string; utm: Record<string, string> }) {
  const [state, run, pending] = useActionState<RegResult, FormData>(register, null);
  if (state?.done) {
    return (
      <Section>
        <Done title="You are registered">
          <p>{state.done.title}</p>
          <p>{when(state.done.starts_at)}</p>
          {state.done.venue && <p>{state.done.venue}</p>}
        </Done>
        {state.done.online_link && <a href={state.done.online_link} target="_blank" rel="noopener noreferrer" className={bigBtn}>Join link (keep it for the day)</a>}
      </Section>
    );
  }
  return (
    <Section>
    <form action={run} className="space-y-4">
      <input type="hidden" name="code" value={code} /><input type="hidden" name="slug" value={slug} />
      {Object.entries(utm).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <div className="absolute -left-[9999px]" aria-hidden="true"><label>Website<input name="website" tabIndex={-1} autoComplete="off" /></label></div>
      <div><label htmlFor="full_name" className={label}>Name<Req /></label><input id="full_name" name="full_name" required minLength={2} maxLength={120} autoComplete="name" className={input} /></div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div><label htmlFor="phone" className={label}>Mobile<Req /></label><input id="phone" name="phone" type="tel" required maxLength={20} autoComplete="tel" className={input} /></div>
        <div><label htmlFor="email" className={label}>Email</label><input id="email" name="email" type="email" maxLength={160} autoComplete="email" className={input} /></div>
        <div><label htmlFor="city" className={label}>City</label><input id="city" name="city" maxLength={80} className={input} /></div>
        {programmes.length > 0 && <div><label htmlFor="programme_id" className={label}>Interested in</label>
          <select id="programme_id" name="programme_id" defaultValue="" className={input}><option value="">Not sure yet</option>{programmes.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>}
      </div>
      <label className="flex items-start gap-3 text-[13.5px] leading-5 text-cx-text"><input type="checkbox" name="consent" required className={check} /><span>{consent}<Req /></span></label>
      {state?.error && <p role="alert" className="text-[13.5px] text-cx-bad">{state.error}</p>}
      <button type="submit" disabled={pending} className={bigBtn}>{pending ? "Registering" : "Register"}</button>
    </form>
    </Section>
  );
}
