"use client";
// Twin Agent's one place on the screen: a black notch hanging from the top edge, with the jelly in it (owner, 27 Dec 2026). It listens there, writes
// what it hears, says what it is doing like a caption, and gives the page over there. SAME FILE in every product.
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import * as agent from "./agent";
import { tasksFor, understand, type Page } from "./brain";
import { Caption } from "./caption";
import { Hero, type Mood } from "./hero";
import type { Scenario, TwinCtx } from "./scenarios";
import { listen, muted, quiet, setMuted } from "./voice";

const Svg = ({ d }: { d: string }) => <svg width={20} height={20} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>;
const D = {
  mic: "M10 3a2.5 2.5 0 012.5 2.5v4a2.5 2.5 0 01-5 0v-4A2.5 2.5 0 0110 3zM5 9.5a5 5 0 0010 0M10 14.5V17",
  keys: "M4 5.5h12A1.5 1.5 0 0117.5 7v6a1.5 1.5 0 01-1.5 1.5H4A1.5 1.5 0 012.5 13V7A1.5 1.5 0 014 5.5zM5.5 8.5h.01M8.5 8.5h.01M11.5 8.5h.01M14.5 8.5h.01M7 11.5h6",
  loud: "M4 8v4h2.5L10 15V5L6.5 8zM13 7.5a3.5 3.5 0 010 5M15 5.5a6.5 6.5 0 010 9",
  mute: "M4 8v4h2.5L10 15V5L6.5 8zM13 8l4 4M17 8l-4 4",
  up: "M10 16V4M4.5 9.5L10 4l5.5 5.5",
  x: "M5 5l10 10M15 5L5 15",
};

// one notch: asking hands its size to working, so it stretches instead of starting again
type Size = { w: number; h: number };
let left: (Size & { at: number }) | null = null;
const before = (): Size | null => (left && Date.now() - left.at < 500 ? { w: left.w, h: left.h } : null);

/** Hangs from the middle of the top edge, or of what is free beside an open side panel. Its size follows what is in it. */
function Bar({ mood, kind, children }: { mood: Mood; kind: string; children: ReactNode }) {
  const [room, setRoom] = useState(0);
  const [came] = useState(before); // where it was a moment ago, when it was already there
  const [size, setSize] = useState<Size | null>(came);
  const box = useRef<HTMLDivElement>(null), inner = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const look = () => {
      const p = [...document.querySelectorAll("[role=dialog]")].filter((e) => !e.closest(".twd-root")).map((e) => e.getBoundingClientRect()).find((r) => r.width > 200 && r.height > innerHeight * 0.6 && r.right > innerWidth - 20);
      setRoom(p && p.left > 420 ? Math.round(p.left) : 0);
    };
    const t = setInterval(look, 350);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    const el = inner.current, out = box.current, home = out?.parentElement;
    if (!el || !out) return;
    const now = { w: 0, h: 0 };
    const fit = () => { now.w = el.offsetWidth; now.h = el.offsetHeight; setSize({ ...now }); };
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => {
      ro.disconnect();
      left = { ...now, at: Date.now() };
      // nothing took its place: it slides back up
      const ghost = out.cloneNode(true) as HTMLElement;
      setTimeout(() => {
        if (!home?.isConnected || home.querySelector(".twk")) return;
        ghost.classList.add("out"); ghost.inert = true; home.append(ghost);
        setTimeout(() => ghost.remove(), 300);
      }, 0);
    };
  }, []);
  const style = { ...(size ? { width: size.w, height: size.h } : {}), ...(room ? { "--mid": `${room / 2}px`, "--room": `${room}px` } : {}) } as CSSProperties;
  return (
    <div ref={box} className={`twk ${kind}${came ? " on" : ""}`} style={style} role="region" aria-label="Twin Agent">
      <div className="twk-clip"><div ref={inner} className="twk-in">
        <div className="twk-j"><Hero mood={mood} /></div>
        {children}
      </div></div>
    </div>
  );
}

type Mic = "on" | "off" | "blocked" | "none";

/** Asks and listens by itself. It starts on its own as soon as it has understood. */
export function Ask({ ctx, pages, onClose }: { ctx: TwinCtx; pages: Page[]; onClose: () => void }) {
  const [mic, setMic] = useState<Mic>("off");
  const [typing, setTyping] = useState(false);
  const [text, setText] = useState("");
  const [miss, setMiss] = useState(false);
  const [hint, setHint] = useState(0);
  const [still, setStill] = useState(muted);
  const [tasks] = useState(() => tasksFor(ctx, pages));
  const deaf = useRef<() => void>(() => {});
  const quietTimes = useRef(0); // nobody spoke: it listens again twice, then waits for a press
  const box = useRef<HTMLInputElement>(null);
  const first = useRef<ReturnType<typeof setTimeout>>(undefined); // it starts listening by itself, unless the person chose first

  const go = (sc: Scenario) => { clearTimeout(first.current); deaf.current(); quiet(); onClose(); void agent.start(ctx, sc); };
  const ask = (said: string) => {
    if (!said.trim()) return;
    const sc = understand(said, ctx, pages);
    if (sc) go(sc); else { setMiss(true); setMic("off"); }
  };
  const hear = () => {
    deaf.current(); quiet();
    setTyping(false); setMiss(false); setText(""); setMic("on");
    deaf.current = listen({
      text: setText,
      end: (how, said) => {
        if (how === "said") { quietTimes.current = 0; now.current.ask(said); return; }
        if (how === "silent" && quietTimes.current < 2) { quietTimes.current++; now.current.hear(); return; }
        setMic(how === "blocked" ? "blocked" : how === "none" ? "none" : "off");
        if (how !== "silent") setTyping(true);
      },
    });
  };
  const now = useRef({ ask, hear });
  useEffect(() => { now.current = { ask, hear }; });
  useEffect(() => {
    first.current = setTimeout(() => now.current.hear(), 500);
    return () => { clearTimeout(first.current); deaf.current(); };
  }, []);
  useEffect(() => { if (typing) box.current?.focus(); }, [typing]);

  // while nobody speaks it says what one could say
  const idle = !typing && !text && !miss;
  useEffect(() => {
    if (!idle) return;
    const t = setInterval(() => setHint((n) => n + 1), 3400);
    return () => clearInterval(t);
  }, [idle]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); onClose(); } };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, [onClose]);

  const type = () => { clearTimeout(first.current); deaf.current(); setMic("off"); setMiss(false); setTyping(true); };
  const example = tasks[hint % Math.max(1, tasks.length)]?.label ?? "Take me round my dashboard";
  return (
    <Bar kind="ask" mood={miss ? "no" : mic === "on" ? "listen" : "idle"}>
      <div className="twk-row">
        {typing ? (
          <form onSubmit={(e) => { e.preventDefault(); ask(text); }}>
            <input ref={box} value={text} maxLength={200} autoComplete="off" aria-label="Tell Twin Agent what to do" placeholder="Type what you want done" onChange={(e) => { setMiss(false); setText(e.target.value); }} />
            <button type="submit" className="twk-i on" aria-label="Send" disabled={!text.trim()}><Svg d={D.up} /></button>
          </form>
        ) : <Caption live={!!text} soft={!text && !miss} text={miss ? "I can’t do that one yet. Try one of these" : text || `Say “${example}”`} />}
        <div className="twk-acts">
          {mic === "on"
            ? <button type="button" className="twk-i on" aria-label="Stop listening" onClick={() => { deaf.current(); setMic("off"); }}><span className="twd-wave" aria-hidden>{[0, 1, 2, 3].map((i) => <i key={i} style={{ animationDelay: `${i * 0.13}s` }} />)}</span></button>
            : <button type="button" className="twk-i" aria-label="Speak" title="Speak" onClick={() => { quietTimes.current = 0; hear(); }}><Svg d={D.mic} /></button>}
          {!typing && <button type="button" className="twk-i" aria-label="Type instead" title="Type instead" onClick={type}><Svg d={D.keys} /></button>}
          <button type="button" className="twk-i" aria-label={still ? "Turn its voice on" : "Turn its voice off"} title={still ? "Voice off" : "Voice on"} aria-pressed={still} onClick={() => { setMuted(!still); setStill(!still); }}><Svg d={still ? D.mute : D.loud} /></button>
          <button type="button" className="twk-i" aria-label="Close" title="Close" onClick={onClose}><Svg d={D.x} /></button>
        </div>
      </div>
      {miss && typing && <p className="twk-note">I can’t do that one yet. Try one of these.</p>}
      {!miss && (mic === "blocked" || mic === "none") && <p className="twk-note">{mic === "blocked" ? "The microphone is off for this site, so type it or pick one." : "This browser can’t turn speech into text, so type it or pick one."}</p>}
      {(miss || !text) && <ul>{tasks.slice(0, 3).map((x) => <li key={x.label}><button type="button" onClick={() => go(x.scenario)}>{x.label}</button></li>)}</ul>}
    </Bar>
  );
}

/** At work, taken over, waiting for the person's own press, or finished. */
export function Working({ st, onAgain }: { st: agent.AgentState; onAgain: () => void }) {
  const total = st.scenario?.steps.length ?? 1, running = st.phase === "run";
  const hand = st.phase === "hand" ? st.scenario?.steps[st.step] : undefined;
  const text: string = st.phase === "paused" ? "You have the page" : hand?.do === "hand" ? hand.say : st.log.at(-1)?.text ?? "";
  const finish = () => { quiet(); agent.close(); };
  return (
    <>
      {/* a press on the page while it works means "let me" */}
      {running && <div className="twd-shield" title="Press to take over" onPointerDown={agent.takeOver} />}
      <Bar kind={st.phase} mood={running ? "think" : "idle"}>
        <div className="twk-row">
          <Caption text={text} />
          <div className="twk-acts">
            {running && <><button type="button" className="twk-b main" onClick={agent.takeOver} title="Take over (Esc)">Take over</button><button type="button" className="twk-b" onClick={finish}>Stop</button></>}
            {st.phase === "paused" && <><button type="button" className="twk-b main" onClick={agent.carryOn}>Let Twin continue</button><button type="button" className="twk-b" onClick={finish}>Finish</button></>}
            {st.phase === "hand" && <button type="button" className="twk-b main" onClick={finish}>Got it</button>}
            {st.phase === "done" && <><button type="button" className="twk-b main" onClick={onAgain}>Ask again</button><button type="button" className="twk-b" onClick={finish}>Close</button></>}
          </div>
        </div>
        {running && <span className="twk-bar" aria-hidden><i style={{ transform: `scaleX(${Math.min(1, st.step / total)})` }} /></span>}
      </Bar>
    </>
  );
}
