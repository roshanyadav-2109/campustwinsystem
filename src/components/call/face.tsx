import { useId } from "react";
import { ARM_L, ARM_R, BODY } from "@/components/twin-demo/jelly-shape";

/** Twin Agent on a call: the same character in white (owner, 30 Dec 2026). It sways a little while it speaks. */
export function Face({ size, live }: { size: number; live?: boolean }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg width={size} height={size} viewBox="-7 -3 78 68" aria-hidden className={live ? "ct-agent ct-agent-live" : "ct-agent"} style={{ flex: "none", overflow: "visible" }}>
      <defs>
        <radialGradient id={`w${id}`} gradientUnits="userSpaceOnUse" cx="25" cy="16" r="56"><stop offset="0" stopColor="#fff" /><stop offset=".5" stopColor="#f3f5fd" /><stop offset=".84" stopColor="#d9dff3" /><stop offset="1" stopColor="#bcc6e4" /></radialGradient>
        <linearGradient id={`s${id}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff" /><stop offset="1" stopColor="#fff" stopOpacity="0" /></linearGradient>
      </defs>
      <g className="ct-agent-b">
        <path d={`${ARM_L}${ARM_R}`} fill={`url(#w${id})`} /><path d={BODY} fill={`url(#w${id})`} />
        <ellipse cx="25.6" cy="12" rx="6.4" ry="3.2" fill={`url(#s${id})`} transform="rotate(-24 25.6 12)" />
        <g className="ct-agent-eyes"><ellipse cx="25.8" cy="25.6" rx="3" ry="4.5" fill="#121318" /><ellipse cx="38.2" cy="25.6" rx="3" ry="4.5" fill="#121318" /><circle cx="26.8" cy="23.6" r="1" fill="#fff" /><circle cx="39.2" cy="23.6" r="1" fill="#fff" /></g>
      </g>
      <style>{`.ct-agent-live .ct-agent-b{transform-origin:32px 58px;animation:ct-agent-s 1.5s ease-in-out infinite}.ct-agent-eyes{transform-origin:32px 25.6px;animation:ct-agent-e 5s infinite}
@keyframes ct-agent-s{0%,100%{transform:scale(1,1)}50%{transform:scale(1.045,.955)}}@keyframes ct-agent-e{0%,94%,100%{transform:scaleY(1)}97%{transform:scaleY(.1)}}
@media (prefers-reduced-motion:reduce){.ct-agent-b,.ct-agent-eyes{animation:none!important}}`}</style>
    </svg>
  );
}
