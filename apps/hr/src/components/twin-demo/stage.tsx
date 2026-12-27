"use client";
// Twin Agent's entrance, the first time only (owner, 27 Dec 2026): clouds close over the page, the jelly falls in, lands, says hi and
// dives back through them onto the dashboard, all by itself. Everything after that happens in the bar (dock.tsx). Any key or click
// passes it. SAME FILE in every product.
import { useEffect, useRef, useState } from "react";
import { reduced } from "./agent";
import { firstName } from "./brain";
import { Hero } from "./hero";
import type { TwinCtx } from "./scenarios";
import { Sky, type Drive } from "./sky";
import { quiet, sound, speak } from "./voice";

type Act = "fall" | "land" | "wave" | "dive";
const LASTS: Record<Act, number> = { fall: 950, land: 800, wave: 1500, dive: 1800 };
const NEXT: Partial<Record<Act, Act>> = { fall: "land", land: "wave", wave: "dive" };
const SEEN = "twd-seen-v1";
export const seen = () => { if (reduced()) return true; try { return localStorage.getItem(SEEN) === "1"; } catch { return false; } };

export function Stage({ ctx, onGone }: { ctx: TwinCtx; onGone: () => void }) {
  const [act, setAct] = useState<Act>("fall");
  const drive = useRef<Drive>({ speed: 1.6, open: 0 });
  const name = firstName(ctx);

  useEffect(() => { try { localStorage.setItem(SEEN, "1"); } catch { /* storage off: it plays again */ } }, []);
  useEffect(() => {
    if (act === "land") sound("land");
    if (act === "wave") { drive.current.speed = 0.12; void speak(name ? `Hi ${name}!` : "Hi there!"); }
    if (act === "dive") { sound("wind"); drive.current.speed = 3.2; }
    const part = act === "dive" ? setTimeout(() => { drive.current.open = 1; }, 700) : undefined;
    const t = setTimeout(() => { const n = NEXT[act]; if (n) setAct(n); else onGone(); }, LASTS[act]);
    return () => { clearTimeout(t); clearTimeout(part); };
  }, [act, name, onGone]);
  useEffect(() => {
    const pass = (e: KeyboardEvent) => { if (["Escape", "Enter", " "].includes(e.key)) { e.preventDefault(); e.stopPropagation(); quiet(); onGone(); } };
    addEventListener("keydown", pass, true);
    return () => removeEventListener("keydown", pass, true);
  }, [onGone]);

  return (
    <div className={`tws ${act}`} role="dialog" aria-modal="true" aria-label="Twin Agent" onClick={() => { quiet(); onGone(); }}>
      <Sky drive={drive} />
      <div className="tws-in">
        <div className="tws-j">
          <Hero mood={act} talk={act === "wave"} />
          <svg className="tws-cloud" viewBox="0 0 220 60" aria-hidden><g fill="#d3e6fb"><ellipse cx="110" cy="42" rx="98" ry="17" /></g><g fill="#fff"><ellipse cx="110" cy="35" rx="94" ry="16" /><circle cx="58" cy="28" r="18" /><circle cx="94" cy="22" r="21" /><circle cx="134" cy="23" r="20" /><circle cx="166" cy="30" r="16" /></g></svg>
        </div>
        <p className="tws-hi">{act === "wave" || act === "dive" ? (name ? `Hi ${name}!` : "Hi there!") : " "}</p>
      </div>
    </div>
  );
}
