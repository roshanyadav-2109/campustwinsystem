"use client";
import type { Call } from "@/components/call/use-call";
import { Face } from "@/components/call/face";
import { useRoute } from "./sound-route";
import { After, Before, Down, Pic, SourceLine, Time } from "@/components/call/pieces";

// The call on a phone: the whole screen, like a phone call, on a deep blue sky with soft clouds. It can be made small to use the app while talking.
const CLOUD = `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='900' height='1100'><filter id='c' x='0' y='0' width='100%' height='100%'><feTurbulence type='fractalNoise' baseFrequency='.0044 .0066' numOctaves='5' seed='23' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 .86  0 0 0 0 .93  0 0 0 0 1  1.5 1.5 0 0 -1.12'/><feGaussianBlur stdDeviation='7'/></filter><rect width='900' height='1100' filter='url(#c)'/></svg>`)}")`;
function Sky() {
  return (
    <span aria-hidden className="absolute inset-0 -z-10 overflow-hidden" style={{ background: "radial-gradient(90% 46% at 50% 0%, #1f7fce 0%, transparent 78%), linear-gradient(180deg, #0a66b6 0%, #0058a6 46%, #004688 78%, #003a74 100%)" }}>
      <span className="ct-sky absolute inset-y-0 left-0 w-[1800px] opacity-[.42]" style={{ backgroundImage: CLOUD, backgroundSize: "900px 100%", maskImage: "linear-gradient(180deg, #000 0%, rgb(0 0 0 / .75) 45%, transparent 88%)", WebkitMaskImage: "linear-gradient(180deg, #000 0%, rgb(0 0 0 / .75) 45%, transparent 88%)" }} />
      <style>{`.ct-sky{animation:ct-sky 150s linear infinite;will-change:transform}@keyframes ct-sky{to{transform:translate3d(-900px,0,0)}}@media (prefers-reduced-motion:reduce){.ct-sky{animation:none}}`}</style>
    </span>
  );
}

export function PhoneCall({ c, small, setSmall, onClose }: { c: Call; small: boolean; setSmall: (s: boolean) => void; onClose: () => void }) {
  const route = useRoute(!!c.since), [heard, icon] = ({ speaker: ["Speaker", "sound"], bluetooth: ["Bluetooth", "bluetooth"], headphones: ["Headphones", "headphones"] } as const)[route];
  if (small && c.on) return <button type="button" onClick={() => setSmall(false)} aria-label="Open the call" className="fixed right-3 z-[90] flex items-center gap-2 rounded-full bg-[#0058a6] py-1.5 pl-2.5 pr-4 text-[15px] font-semibold text-white shadow-[0_10px_28px_-8px_rgb(0_0_0/.5)]" style={{ bottom: "calc(84px + env(safe-area-inset-bottom))" }}><Face size={32} live={c.look === "speaking"} /><Time since={c.since} /></button>;
  const round = (label: string, go: () => void, look: string, pic: React.ReactNode, pressed?: boolean) => (
    <span className="flex w-20 flex-col items-center gap-2"><button type="button" onClick={go} aria-pressed={pressed} aria-label={label} className={`flex h-[74px] w-[74px] items-center justify-center rounded-full ${look}`}>{pic}</button><span aria-hidden className="text-[14px]">{label}</span></span>
  );
  return (
    <section role="dialog" aria-modal="true" aria-label="Call with Twin Agent" className="fixed inset-0 isolate z-[96] flex h-[100dvh] flex-col items-center overflow-hidden px-5 text-center text-white" style={{ paddingTop: "calc(20px + env(safe-area-inset-top))", paddingBottom: "calc(40px + env(safe-area-inset-bottom))" }}>
      <Sky />
      <button type="button" onClick={() => (c.on ? setSmall(true) : onClose())} aria-label={c.on ? "Make the call small" : "Close"} className="absolute left-4 flex h-11 w-11 items-center justify-center rounded-full bg-white/16"><Pic name="small" size={20} /></button>
      <span ref={c.face} className="mt-1 flex motion-reduce:!transform-none"><Face size={78} live={c.look === "speaking" || c.look === "thinking"} /></span>
      <b className="mt-2 text-[17px] font-semibold">Twin Agent</b>
      {c.on ? <>
        <span role="status" className={`mt-9 max-w-full ${c.note ? "text-[17px]" : "text-[25px] font-semibold"}`}>{c.note || <Time since={c.since} />}</span>
        <span className="mt-3 max-w-full"><SourceLine c={c} /></span>
        <span className="flex-1" />
        <div className="flex w-full max-w-[330px] justify-between">
          {round(heard, c.quiet, c.silent ? "bg-white/16 text-white" : "bg-white text-[#1b1b1d]", <Pic name={icon} cut={c.silent} size={29} />, !c.silent)}
          {round("End", () => c.hangUp(), "bg-[#de302d] text-white", <Down size={37} />)}
          {round("Mute", c.mute, c.muted ? "bg-white text-[#1b1b1d]" : "bg-white/16 text-white", <Pic name="mic" cut size={29} />, c.muted)}
        </div>
      </> : <>
        {c.note && <span role="status" className="mt-6 max-w-full text-[17px]">{c.note}</span>}
        <div className="my-6 flex min-h-0 w-full max-w-[360px] flex-1 flex-col justify-center"><div className="min-h-0 overflow-y-auto"><After c={c} sky /></div></div>
        <div className="w-full max-w-[330px]"><Before c={c} /></div>
      </>}
    </section>
  );
}
