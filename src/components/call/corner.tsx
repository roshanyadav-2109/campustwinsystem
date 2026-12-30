"use client";
import { useEffect, useRef, useState } from "react";
import type { Call } from "./use-call";
import { Face } from "./face";
import { After, Before, Down, Pic, SourceLine, Time } from "./pieces";

// The call on a computer: a small card in the corner that can be dragged anywhere, while the page behind stays in use.
const W = 300, SPOT = "ct-call-spot";
const inside = (x: number, y: number, h: number) => ({ x: Math.max(8, Math.min(x, innerWidth - W - 8)), y: Math.max(8, Math.min(y, innerHeight - h - 8)) });

export function CallCorner({ c, onClose }: { c: Call; onClose: () => void }) {
  const card = useRef<HTMLElement>(null), grab = useRef<{ dx: number; dy: number } | null>(null), [at, setAt] = useState<{ x: number; y: number } | null>(null);
  useEffect(() => {
    const fit = () => setAt((p) => { const s = p ?? (() => { try { return JSON.parse(sessionStorage.getItem(SPOT) ?? "null") as { x: number; y: number } | null; } catch { return null; } })(); return s && inside(s.x, s.y, card.current?.offsetHeight ?? 120); });
    const t = setTimeout(fit, 0); addEventListener("resize", fit); return () => { clearTimeout(t); removeEventListener("resize", fit); };
  }, [c.on, c.ended, c.past]);
  const down = (e: React.PointerEvent) => { if (e.button || (e.target as HTMLElement).closest("button, a, input")) return; const r = card.current!.getBoundingClientRect(); grab.current = { dx: e.clientX - r.left, dy: e.clientY - r.top }; card.current!.setPointerCapture(e.pointerId); };
  const move = (e: React.PointerEvent) => { if (grab.current) setAt(inside(e.clientX - grab.current.dx, e.clientY - grab.current.dy, card.current!.offsetHeight)); };
  const up = () => { if (grab.current && at) try { sessionStorage.setItem(SPOT, JSON.stringify(at)); } catch { /* storage off */ } grab.current = null; };
  const wide = "flex h-9 flex-1 items-center justify-center rounded-full text-white";
  return (
    <section ref={card} aria-label="Call with Twin Agent" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
      style={{ width: W, ...(at ? { left: at.x, top: at.y } : { right: 16, top: 72 }) }} className="ct-call-card fixed z-[90] cursor-grab touch-none select-none rounded-[18px] bg-[#2b2b2d] p-3 text-white shadow-[0_12px_32px_-8px_rgb(0_0_0/.45)] active:cursor-grabbing">
      <div className="mb-3 flex items-center gap-2.5">
        <span ref={c.face} className="flex shrink-0 motion-reduce:!transform-none"><Face size={36} live={c.look === "speaking" || c.look === "thinking"} /></span>
        <span className="min-w-0 flex-1"><b className="block text-[15px] font-semibold leading-5">Twin Agent</b>
          <span className="block text-[14px] leading-5 text-white/75">{c.note || (c.on ? <Time since={c.since} /> : "Ready to talk")}</span><SourceLine c={c} /></span>
        {!c.on && <button type="button" onClick={onClose} aria-label="Close" className="flex h-8 w-8 items-center justify-center self-start rounded-full bg-white/12"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden><path d="M5 5l14 14M19 5 5 19" /></svg></button>}
      </div>
      {c.on ? (
        <div className="flex gap-2">
          <button type="button" onClick={c.mute} aria-pressed={c.muted} aria-label={c.muted ? "Unmute" : "Mute"} title={c.muted ? "Unmute" : "Mute"} className={`${wide} ${c.muted ? "!bg-white !text-[#1b1b1d]" : "bg-white/12"}`}><Pic name="mic" cut size={19} /></button>
          <button type="button" onClick={() => c.hangUp()} aria-label="End call" title="End call" className={`${wide} bg-[#fb3b3b]`}><Down size={22} /></button>
        </div>
      ) : <div className="flex flex-col gap-2.5"><div className="max-h-[46vh] overflow-y-auto empty:hidden"><After c={c} /></div><Before c={c} /></div>}
      <span role="status" className="sr-only">{c.on ? { calling: "Calling", listening: "Listening", you: "Listening to you", thinking: "Thinking", speaking: "Speaking", idle: "" }[c.look] : c.note}</span>
    </section>
  );
}
