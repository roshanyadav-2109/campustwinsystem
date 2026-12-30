"use client";
import { useEffect, useState } from "react";
import type { Call } from "./use-call";

// Small pieces both looks of the call share: its few icons, the running time and what is asked before a first call.
const D = { mic: "M12 3a3.2 3.2 0 0 1 3.2 3.2v5a3.2 3.2 0 0 1-6.4 0v-5A3.2 3.2 0 0 1 12 3ZM5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M9 21h6", off: "M4 4l16 16", sound: "M4 9.6v4.8h3.4L12 18.4V5.6L7.4 9.6ZM15.4 9.2a4 4 0 0 1 0 5.6M18 6.8a7.4 7.4 0 0 1 0 10.4", small: "M19.5 4.5 14 10M14 5.6V10h4.4M4.5 19.5 10 14M10 18.4V14H5.6" };
export const Pic = ({ name, cut, size }: { name: "mic" | "sound" | "small"; cut?: boolean; size: number }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={D[name]} />{cut && <path d={D.off} />}</svg>;
export const Down = ({ size }: { size: number }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d="M12 8.2c-3.9 0-7.3 1.2-9.3 3.2-.8.8-.9 2-.3 3l1 1.6c.4.7 1.3 1 2.1.7l2.5-.9c.7-.3 1.2-.9 1.2-1.7v-1.5c1.8-.5 3.8-.5 5.6 0v1.5c0 .8.5 1.4 1.2 1.7l2.5.9c.8.3 1.7 0 2.1-.7l1-1.6c.6-1 .5-2.200-.3-3-2-2-5.400-3.200-9.300-3.200Z" /></svg>;

export function Time({ since }: { since: number | null }) {
  const [now, setNow] = useState(0);
  useEffect(() => { if (!since) return; const go = () => setNow(Math.floor((Date.now() - since) / 1000)), a = setTimeout(go, 0), t = setInterval(go, 500); return () => { clearTimeout(a); clearInterval(t); }; }, [since]);
  const p = (n: number) => String(n).padStart(2, "0"), s = since ? now : 0;
  return <span className="tabular-nums">{since ? `${s >= 3600 ? `${Math.floor(s / 3600)}:` : ""}${p(Math.floor((s % 3600) / 60))}:${p(s % 60)}` : "Calling"}</span>;
}
/** Asked only when needed: which child, which language the first time, and the test code in our own test institutions. */
export function Before({ c }: { c: Call }) {
  const pick = (yes: boolean) => `min-h-10 flex-1 rounded-[10px] px-3 text-[14px] ${yes ? "bg-white text-[#1b1b1d]" : "bg-white/12 text-white"}`;
  return (
    <form className="flex w-full flex-col gap-2.5" onSubmit={(e) => { e.preventDefault(); void c.call(); }}>
      {c.kids.length > 1 && <div className="flex flex-wrap gap-2" role="group" aria-label="About">{c.kids.map((k) => <button key={k.id} type="button" aria-pressed={c.kid === k.id} onClick={() => c.setKid(k.id)} className={pick(c.kid === k.id)}>{k.name}</button>)}</div>}
      <div className="flex gap-2" role="group" aria-label="Language">{([["hi", "Hinglish"], ["en", "English"]] as const).map(([k, n]) => <button key={k} type="button" aria-pressed={c.lang === k} onClick={() => c.setLang(k)} className={pick(c.lang === k)}>{n}</button>)}</div>
      {c.test && <input type="password" value={c.code} onChange={(e) => c.setCode(e.target.value.replace(/\D/g, "").slice(0, 8))} inputMode="numeric" autoComplete="off" aria-label="Test code" placeholder="Test code" className="h-11 rounded-[10px] bg-white/12 px-3 text-center text-[16px] text-white placeholder:text-white/70" />}
      <button type="submit" className="min-h-11 rounded-full bg-[#2fa84f] text-[15px] font-semibold text-white">Call</button>
    </form>
  );
}
export const SourceLine = ({ c }: { c: Call }) => !c.source ? null : c.source.href ? <a href={c.source.href} target="_blank" rel="noopener" className="block truncate text-[13px] text-white/85 underline underline-offset-2">{c.source.from}</a> : <span className="block truncate text-[13px] text-white/75">{c.source.from}</span>;
