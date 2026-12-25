// Twin Agent's avatar (owner, 25 Dec 2026): a soft, see-through jelly with eyes, so it never looks like Twin AI's cell.
// Blue jelly, a light shine on top, two dark eyes with a glint; it wobbles a little while it works. SAME FILE in every product.
import { useId } from "react";

export function Jelly({ size, live }: { size: number; live?: boolean }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden className={live ? "twd-jelly twd-jelly-live" : "twd-jelly"} style={{ flex: "none", overflow: "visible" }}>
      <defs>
        <radialGradient id={`b${id}`} cx="38%" cy="30%" r="75%">
          <stop offset="0" stopColor="#d9ecff" />
          <stop offset=".45" stopColor="#7fb6f5" />
          <stop offset=".85" stopColor="#3f7fd8" />
          <stop offset="1" stopColor="#2c63b8" />
        </radialGradient>
        <radialGradient id={`d${id}`} cx="50%" cy="100%" r="60%">
          <stop offset="0" stopColor="#1d4f9c" stopOpacity=".55" />
          <stop offset="1" stopColor="#1d4f9c" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`s${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity=".95" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
      {/* body: a dome that sags a little at the base */}
      <path className="twd-jelly-b" d="M32 7C17 7 8 19 8 33c0 9 2 15 5 19 3 4 8 5 19 5s16-1 19-5c3-4 5-10 5-19C56 19 47 7 32 7Z" fill={`url(#b${id})`} fillOpacity=".92" />
      <path d="M32 7C17 7 8 19 8 33c0 9 2 15 5 19 3 4 8 5 19 5s16-1 19-5c3-4 5-10 5-19C56 19 47 7 32 7Z" fill={`url(#d${id})`} />
      {/* the shine on top and a small one at the side */}
      <ellipse cx="25" cy="17" rx="11" ry="6" fill={`url(#s${id})`} transform="rotate(-18 25 17)" />
      <ellipse cx="48" cy="38" rx="2.2" ry="4" fill="#fff" fillOpacity=".45" />
      {/* eyes */}
      <g className="twd-jelly-eyes">
        <ellipse cx="24.5" cy="34" rx="4.6" ry="5.6" fill="#0f1f3a" />
        <ellipse cx="39.5" cy="34" rx="4.6" ry="5.6" fill="#0f1f3a" />
        <circle cx="26.2" cy="31.6" r="1.7" fill="#fff" />
        <circle cx="41.2" cy="31.6" r="1.7" fill="#fff" />
      </g>
      <style>{`.twd-jelly-live .twd-jelly-b{transform-origin:32px 57px;animation:twd-wob 1.6s ease-in-out infinite}
.twd-jelly-eyes{transform-origin:32px 34px;animation:twd-blink 5s infinite}
@keyframes twd-wob{0%,100%{transform:scale(1,1)}50%{transform:scale(1.05,.95)}}
@keyframes twd-blink{0%,94%,100%{transform:scaleY(1)}97%{transform:scaleY(.1)}}
@media (prefers-reduced-motion:reduce){.twd-jelly-b,.twd-jelly-eyes{animation:none!important}}`}</style>
    </svg>
  );
}
