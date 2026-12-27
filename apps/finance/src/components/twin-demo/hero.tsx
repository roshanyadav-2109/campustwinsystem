// Twin Agent in person: the same blue jelly as its button, large, with arms, cheeks and a mouth, so it can fall, land, wave, listen,
// shake its head and dive. The moods are CSS (styles.ts, .twh). SAME FILE in every product.
import { useId } from "react";

export type Mood = "fall" | "land" | "wave" | "idle" | "listen" | "think" | "no" | "dive";

export function Hero({ mood, talk }: { mood: Mood; talk?: boolean }) {
  const id = useId().replace(/:/g, "");
  const body = "M32 7C17 7 8 19 8 33c0 9 2 15 5 19 3 4 8 5 19 5s16-1 19-5c3-4 5-10 5-19C56 19 47 7 32 7Z";
  return (
    <div className={`twh ${mood}${talk ? " talk" : ""}`} aria-hidden>
      <svg viewBox="-8 0 80 64">
        <defs>
          <radialGradient id={`b${id}`} cx="38%" cy="28%" r="78%"><stop offset="0" stopColor="#e4f2ff" /><stop offset=".42" stopColor="#86bdf8" /><stop offset=".84" stopColor="#3f7fd8" /><stop offset="1" stopColor="#2a5fb2" /></radialGradient>
          <linearGradient id={`s${id}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff" stopOpacity=".95" /><stop offset="1" stopColor="#fff" stopOpacity="0" /></linearGradient>
          <linearGradient id={`l${id}`} x1="0" y1="0" x2="0" y2="1"><stop offset=".5" stopColor="#1d4f9c" stopOpacity="0" /><stop offset="1" stopColor="#1d4f9c" stopOpacity=".42" /></linearGradient>
        </defs>
        <g className="twh-all">
          <path className="arm l" d="M13 34C6 34 1 38 1 43c0 4 4 5 7 3 3-2 6-3 8-4Z" fill="#5c9cec" />
          <path className="arm r" d="M51 34c7 0 12 4 12 9 0 4-4 5-7 3-3-2-6-3-8-4Z" fill="#4c8de2" />
          <path d={body} fill={`url(#b${id})`} fillOpacity=".96" />
          <path d={body} fill={`url(#l${id})`} />
          <ellipse cx="24" cy="16.5" rx="11" ry="6" fill={`url(#s${id})`} transform="rotate(-20 24 16.5)" />
          <g className="face">
            <ellipse cx="17.4" cy="41.6" rx="3.6" ry="2.2" fill="#ff9fb4" fillOpacity=".7" /><ellipse cx="46.6" cy="41.6" rx="3.6" ry="2.2" fill="#ff9fb4" fillOpacity=".7" />
            <g className="eyes">
              <ellipse cx="24" cy="33.5" rx="4.4" ry="5.5" fill="#0f1f3a" /><ellipse cx="40" cy="33.5" rx="4.4" ry="5.5" fill="#0f1f3a" />
              <circle cx="25.7" cy="31.2" r="1.7" fill="#fff" /><circle cx="41.7" cy="31.2" r="1.7" fill="#fff" /><circle cx="22.8" cy="35.8" r=".8" fill="#fff" fillOpacity=".7" /><circle cx="38.8" cy="35.8" r=".8" fill="#fff" fillOpacity=".7" />
            </g>
            <path className="smile" d="M28.4 41.4c1.8 2.4 5.4 2.4 7.2 0" fill="none" stroke="#0f1f3a" strokeWidth="1.7" strokeLinecap="round" />
            <path className="mouth" d="M27.6 40.6h8.8c0 4-1.7 6.4-4.4 6.4s-4.4-2.4-4.4-6.4Z" fill="#0f1f3a" />
          </g>
        </g>
      </svg>
      <span className="twh-drops">{[0, 1, 2, 3, 4, 5].map((i) => <i key={i} />)}</span>
    </div>
  );
}
