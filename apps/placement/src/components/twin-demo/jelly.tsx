// Twin Agent's avatar: a soft blue jelly with two short arms and eyes, so it never looks like Twin AI's cell. No mouth.
// It wobbles a little while it works. SAME FILE in every product.
import { useId } from "react";
import { ARM_L, ARM_R, BODY } from "./jelly-shape";

export function Jelly({ size, live }: { size: number; live?: boolean }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg width={size} height={size} viewBox="-7 -7 78 78" aria-hidden className={live ? "twd-jelly twd-jelly-live" : "twd-jelly"} style={{ flex: "none", overflow: "visible" }}>
      <defs>
          <radialGradient id={`b${id}`} gradientUnits="userSpaceOnUse" cx="25" cy="17" r="54"><stop offset="0" stopColor="#dcefff" /><stop offset=".4" stopColor="#86bdf8" /><stop offset=".82" stopColor="#4384de" /><stop offset="1" stopColor="#2a5fb2" /></radialGradient>
          <linearGradient id={`s${id}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff" stopOpacity=".95" /><stop offset="1" stopColor="#fff" stopOpacity=".1" /></linearGradient>
      </defs>
      <g className="twd-jelly-b">
          <path d={`${ARM_L}${ARM_R}`} fill={`url(#b${id})`} /><path d={BODY} fill={`url(#b${id})`} />
          <ellipse cx="25.6" cy="12.4" rx="6.2" ry="3.4" fill={`url(#s${id})`} transform="rotate(-24 25.6 12.4)" />
          <path d="M50.5 45.5c2.2 2.6 4 5.2 3.4 7.4-.6 1.8-4 1.6-5.4.2-1.6-1.6.2-6 2-7.6Z" fill="#fff" fillOpacity=".5" />
          <g className="twd-jelly-eyes">
            <ellipse cx="25.6" cy="25.6" rx="3.5" ry="4.4" fill="#0f1f3a" /><ellipse cx="38.4" cy="25.6" rx="3.5" ry="4.4" fill="#0f1f3a" />
            <circle cx="26.9" cy="23.7" r="1.35" fill="#fff" /><circle cx="39.7" cy="23.7" r="1.35" fill="#fff" />
          </g>
      </g>
      <style>{`.twd-jelly-live .twd-jelly-b{transform-origin:32px 58px;animation:twd-wob 1.6s ease-in-out infinite}
.twd-jelly-eyes{transform-origin:32px 25.6px;animation:twd-blink 5s infinite}
@keyframes twd-wob{0%,100%{transform:scale(1,1)}50%{transform:scale(1.05,.95)}}
@keyframes twd-blink{0%,94%,100%{transform:scaleY(1)}97%{transform:scaleY(.1)}}
@media (prefers-reduced-motion:reduce){.twd-jelly-b,.twd-jelly-eyes{animation:none!important}}`}</style>
    </svg>
  );
}
