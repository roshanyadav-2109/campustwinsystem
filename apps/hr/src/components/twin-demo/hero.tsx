// Twin Agent in person: the same blue jelly as its button, large, so it can fall, land, wave, listen, shake its head and dive.
// Eyes only, no mouth. The moods are CSS (styles.ts, .twh). SAME FILE in every product.
import { useId } from "react";
import { ARM_L, ARM_R, BODY } from "./jelly-shape";

export type Mood = "fall" | "land" | "wave" | "idle" | "listen" | "think" | "no" | "dive";

export function Hero({ mood }: { mood: Mood }) {
  const id = useId().replace(/:/g, "");
  return (
    <div className={`twh ${mood}`} aria-hidden>
      <svg viewBox="-8 0 80 64">
        <defs>
          <radialGradient id={`b${id}`} gradientUnits="userSpaceOnUse" cx="25" cy="17" r="54"><stop offset="0" stopColor="#dcefff" /><stop offset=".4" stopColor="#86bdf8" /><stop offset=".82" stopColor="#4384de" /><stop offset="1" stopColor="#2a5fb2" /></radialGradient>
          <linearGradient id={`s${id}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff" stopOpacity=".95" /><stop offset="1" stopColor="#fff" stopOpacity=".1" /></linearGradient>
        </defs>
        <g className="twh-all">
          <path className="arm l" d={ARM_L} fill={`url(#b${id})`} /><path className="arm r" d={ARM_R} fill={`url(#b${id})`} />
          <path d={BODY} fill={`url(#b${id})`} />
          <ellipse cx="25.6" cy="12.4" rx="6.2" ry="3.4" fill={`url(#s${id})`} transform="rotate(-24 25.6 12.4)" />
          <path d="M50.5 45.5c2.2 2.6 4 5.2 3.4 7.4-.6 1.8-4 1.6-5.4.2-1.6-1.6.2-6 2-7.6Z" fill="#fff" fillOpacity=".5" />
          <g className="eyes">
            <ellipse cx="25.6" cy="25.6" rx="3.5" ry="4.4" fill="#0f1f3a" /><ellipse cx="38.4" cy="25.6" rx="3.5" ry="4.4" fill="#0f1f3a" />
            <circle cx="26.9" cy="23.7" r="1.35" fill="#fff" /><circle cx="39.7" cy="23.7" r="1.35" fill="#fff" />
          </g>
        </g>
      </svg>
      <span className="twh-drops">{[0, 1, 2, 3, 4, 5].map((i) => <i key={i} />)}</span>
    </div>
  );
}
