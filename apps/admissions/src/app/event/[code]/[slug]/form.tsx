"use client";
import { useActionState } from "react";
import { register, type RegResult } from "./actions";

const input = "w-full rounded-md border border-cx-line-strong bg-cx-card px-2.5 py-2 text-[14px] text-cx-text outline-none focus:border-cx-text focus:ring-1 focus:ring-cx-text";
const label = "mb-1 block text-[13px] font-medium text-cx-text-2";
const Req = () => <span className="text-cx-bad" aria-hidden="true"> *</span>;
const when = (t: string) => new Date(t).toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

export function RegisterForm({ code, slug, programmes, consent, utm }: { code: string; slug: string; programmes: { id: number; name: string }[]; consent: string; utm: Record<string, string> }) {
  const [state, run, pending] = useActionState<RegResult, FormData>(register, null);
  if (state?.done) {
    return (
      <div role="status" className="rounded-[10px] border border-cx-line bg-cx-card p-6">
        <h2 className="text-[18px] font-semibold text-cx-text">You are registered</h2>
        <p className="mt-2 text-[14px] leading-6 text-cx-text-2">{state.done.title}, {when(state.done.starts_at)}.{state.done.venue ? ` Venue: ${state.done.venue}.` : ""}</p>
        {state.done.online_link && <p className="mt-2 text-[14px]"><a href={state.done.online_link} target="_blank" rel="noopener noreferrer" className="font-medium text-cx-link hover:underline">Join link</a> (keep it for the day)</p>}
      </div>
    );
  }
  return (
    <form action={run} className="space-y-4 rounded-[10px] border border-cx-line bg-cx-card p-6">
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
      <label className="flex items-start gap-2 text-[13.5px] leading-5 text-cx-text"><input type="checkbox" name="consent" required className="mt-0.5 h-4 w-4 shrink-0 accent-cx-text" /><span>{consent}<Req /></span></label>
      {state?.error && <p role="alert" className="text-[13.5px] text-cx-bad">{state.error}</p>}
      <button type="submit" disabled={pending} className="inline-flex h-10 w-full items-center justify-center rounded-md bg-cx-text px-4 text-[14px] font-medium text-white hover:bg-black disabled:opacity-50">{pending ? "Registering" : "Register"}</button>
    </form>
  );
}
