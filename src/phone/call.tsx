"use client";
import { Jelly } from "@/components/twin-demo/jelly";
import type { Call } from "@/components/call/use-call";
import { Before, Down, Pic, SourceLine, Time } from "@/components/call/pieces";

// The call on a phone: the whole screen, like a phone call. It can be made small to use the app while talking.
const SKY = "radial-gradient(60% 34% at 8% 12%, rgb(205 216 232 / .62), transparent 72%), radial-gradient(52% 30% at 98% 20%, rgb(190 203 222 / .5), transparent 74%), linear-gradient(180deg, #48678f 0%, #274a78 38%, #1b3a66 66%, #0a1a35 100%)";

export function PhoneCall({ c, small, setSmall, onClose }: { c: Call; small: boolean; setSmall: (s: boolean) => void; onClose: () => void }) {
  if (small && c.on) return <button type="button" onClick={() => setSmall(false)} aria-label="Open the call" className="fixed right-3 z-[90] flex items-center gap-2 rounded-full bg-[#2b2b2d] py-1.5 pl-2 pr-4 text-[15px] text-white shadow-[0_10px_28px_-8px_rgb(0_0_0/.5)]" style={{ bottom: "calc(84px + env(safe-area-inset-bottom))" }}><Jelly size={32} live={c.look === "speaking"} /><Time since={c.since} /></button>;
  const round = (label: string, go: () => void, look: string, pic: React.ReactNode, pressed?: boolean) => (
    <span className="flex w-20 flex-col items-center gap-2"><button type="button" onClick={go} aria-pressed={pressed} aria-label={label} className={`flex h-[72px] w-[72px] items-center justify-center rounded-full ${look}`}>{pic}</button><span aria-hidden className="text-[14px] text-white">{label}</span></span>
  );
  return (
    <section role="dialog" aria-modal="true" aria-label="Call with Twin Agent" className="fixed inset-0 z-[96] flex h-[100dvh] flex-col items-center px-6 text-center text-white" style={{ background: SKY, paddingTop: "calc(28px + env(safe-area-inset-top))", paddingBottom: "calc(36px + env(safe-area-inset-bottom))" }}>
      <button type="button" onClick={() => (c.on ? setSmall(true) : onClose())} aria-label={c.on ? "Make the call small" : "Close"} className="absolute right-4 flex h-11 w-11 items-center justify-center rounded-full bg-white/22"><Pic name="small" size={20} /></button>
      <span ref={c.face} className="mt-1 flex motion-reduce:!transform-none"><Jelly size={84} live={c.look === "speaking" || c.look === "thinking"} /></span>
      <b className="mt-2 text-[17px] font-semibold">Twin Agent</b>
      <span role="status" className="mt-6 max-w-full text-[20px]">{c.note || (c.on ? <Time since={c.since} /> : "")}</span>
      <span className="mt-3 max-w-full"><SourceLine c={c} /></span>
      <span className="flex-1" />
      {c.on ? (
        <div className="flex w-full max-w-[340px] justify-between">
          {round("Speaker", c.quiet, c.silent ? "bg-white/22 text-white" : "bg-white text-[#1b1b1d]", <Pic name="sound" cut={c.silent} size={28} />, !c.silent)}
          {round("End", () => c.hangUp(), "bg-[#ff1f3d] text-white", <Down size={36} />)}
          {round("Mute", c.mute, c.muted ? "bg-white text-[#1b1b1d]" : "bg-white/22 text-white", <Pic name="mic" cut size={28} />, c.muted)}
        </div>
      ) : <div className="w-full max-w-[340px]"><Before c={c} /></div>}
    </section>
  );
}
