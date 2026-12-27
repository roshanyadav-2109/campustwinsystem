"use client";
// Twin Agent's entrance (owner, 27 Dec 2026): clouds close over the page, the jelly falls in and lands, says hi, then asks and
// listens by itself; typing and ready-made requests are there too. Once it knows what to do it dives through the clouds, they part,
// and the page is below with its cursor on it. Any key or click passes the entrance. SAME FILE in every product.
import { useEffect, useRef, useState } from "react";
import * as agent from "./agent";
import { firstName, tasksFor, understand, type Page } from "./brain";
import { Caption } from "./caption";
import { Hero, type Mood } from "./hero";
import type { Scenario, TwinCtx } from "./scenarios";
import { Sky, type Drive } from "./sky";
import { listen, muted, quiet, setMuted, sound, speak } from "./voice";

type Act = "fall" | "land" | "hi" | "ask" | "dive";
type Mic = "off" | "on" | "blocked" | "none";
const LASTS: Partial<Record<Act, number>> = { fall: 1150, land: 950, hi: 1700 };
const Svg = ({ d, size = 20 }: { d: string; size?: number }) => <svg width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>;
const MIC = "M10 3a2.5 2.5 0 012.5 2.5v4a2.5 2.5 0 01-5 0v-4A2.5 2.5 0 0110 3zM5 9.5a5 5 0 0010 0M10 14.5V17";
const LOUD = "M4 8v4h2.5L10 15V5L6.5 8zM13 7.5a3.5 3.5 0 010 5M15 5.5a6.5 6.5 0 010 9";
const MUTED = "M4 8v4h2.5L10 15V5L6.5 8zM13 8l4 4M17 8l-4 4";

export function Stage({ ctx, pages, quick, onGone, onClose }: { ctx: TwinCtx; pages: Page[]; /** asked again: no entrance */ quick: boolean; onGone: () => void; onClose: () => void }) {
  const [act, setAct] = useState<Act>(() => (quick || agent.reduced() ? "ask" : "fall"));
  const [mic, setMic] = useState<Mic>("off");
  const [text, setText] = useState("");
  const [miss, setMiss] = useState(false);
  const [talk, setTalk] = useState(false);
  const [still, setStill] = useState(muted);
  const [tasks] = useState(() => tasksFor(ctx, pages));
  const drive = useRef<Drive>({ speed: quick ? 0.9 : 1.8, open: 0 });
  const box = useRef<HTMLInputElement>(null);
  const deaf = useRef<() => void>(() => {});
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const quietTimes = useRef(0); // nobody spoke: it listens again twice, then waits to be asked
  const [job, setJob] = useState("");
  const [hint, setHint] = useState(0);
  const name = firstName(ctx);

  const later = (ms: number, f: () => void) => { timers.current.push(setTimeout(f, ms)); };
  useEffect(() => { const all = timers.current; return () => { all.forEach(clearTimeout); deaf.current(); quiet(); }; }, []);

  // the entrance, act by act
  useEffect(() => {
    const ms = LASTS[act];
    if (!ms) return;
    if (act === "land") sound("land");
    if (act === "hi") { drive.current.speed = 0.05; void speak(name ? `Hi ${name}!` : "Hi there!"); }
    const t = setTimeout(() => setAct(act === "fall" ? "land" : act === "land" ? "hi" : "ask"), ms);
    return () => clearTimeout(t);
  }, [act, name]);

  const dive = (sc: Scenario) => {
    deaf.current(); deaf.current = () => {};
    setMic("off"); setJob(sc.title); setAct("dive");
    sound("ok"); void speak("On it!");
    const fast = agent.reduced();
    later(fast ? 0 : 1100, () => { sound("wind"); drive.current.speed = 3.4; });
    later(fast ? 100 : 2300, () => { drive.current.open = 1; });
    later(fast ? 200 : 2700, () => { void agent.start(ctx, sc); });
    later(fast ? 500 : 3350, onGone);
  };
  const ask = (said: string) => {
    if (!said.trim() || act === "dive") return;
    const sc = understand(said, ctx, pages);
    if (sc) { setText(said); setMiss(false); dive(sc); return; }
    deaf.current(); setMic("off"); setMiss(true);
    void speak("I can't do that one yet.");
    box.current?.select();
  };

  // it asks aloud, then listens; the microphone opens only after it has finished talking
  const askNow = useRef(ask);
  const hearNow = useRef<() => void>(() => {});
  useEffect(() => { askNow.current = ask; });
  // while it listens the caption says what one could say, one after the other
  const waiting = mic === "on" && !text;
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(() => setHint((n) => n + 1), 3200);
    return () => clearInterval(t);
  }, [waiting]);

  const hear = () => {
    deaf.current(); quiet();
    setMiss(false); setText(""); setMic("on");
    deaf.current = listen({
      text: setText,
      end: (how, said) => {
        setMic(how === "blocked" ? "blocked" : how === "none" ? "none" : "off");
        if (how === "said") { quietTimes.current = 0; askNow.current(said); }
        else if (how === "silent" && quietTimes.current < 2) { quietTimes.current++; hearNow.current(); }
      },
    });
  };
  useEffect(() => { hearNow.current = hear; });
  useEffect(() => {
    if (act !== "ask") return;
    let live = true;
    drive.current.speed = 0.05;
    if (matchMedia("(pointer:fine)").matches) box.current?.focus();
    const t = setTimeout(async () => {
      setTalk(true); await speak("What should I do for you?"); if (!live) return;
      setTalk(false);
      if (!box.current?.value) hearNow.current(); // already typing: leave them to it
    }, 250);
    return () => { live = false; clearTimeout(t); };
  }, [act]);

  // the entrance can be passed; Esc closes
  const passing = act === "fall" || act === "land" || act === "hi";
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onClose(); }
      else if (passing && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); setAct("ask"); }
    };
    addEventListener("keydown", key, true);
    return () => removeEventListener("keydown", key, true);
  }, [passing, onClose]);

  const mood: Mood = act === "fall" ? "fall" : act === "land" ? "land" : act === "hi" ? "wave" : act === "dive" ? "dive" : miss ? "no" : mic === "on" ? "listen" : "idle";
  const said = act === "dive" ? job : miss ? "I can’t do that one yet" : "What should I do for you?";
  return (
    <div className={`tws ${act}${quick ? " quick" : ""}`} role="dialog" aria-modal="true" aria-label="Twin Agent" onClick={passing ? () => setAct("ask") : undefined}>
      <Sky drive={drive} />
      <div className="tws-in">
        <div className="tws-j"><Hero mood={mood} talk={talk || act === "hi"} />
          <svg className="tws-cloud" viewBox="0 0 220 60" aria-hidden><g fill="#d3e6fb"><ellipse cx="110" cy="42" rx="98" ry="17" /></g><g fill="#fff"><ellipse cx="110" cy="35" rx="94" ry="16" /><circle cx="58" cy="28" r="18" /><circle cx="94" cy="22" r="21" /><circle cx="134" cy="23" r="20" /><circle cx="166" cy="30" r="16" /></g></svg>
        </div>
        {(act === "fall" || act === "land") && <p className="tws-title">Twin Agent</p>}
        {act === "hi" && <h2 className="tws-hi" key="hi">{name ? `Hi ${name}!` : "Hi there!"}</h2>}
        {(act === "ask" || act === "dive") && (
          <div className="tws-ask">
            <h2 aria-live="polite">{said}</h2>
            {(mic === "on" || act === "dive") && <div className="tws-cap"><Caption live={!!text} text={text || `Say “${tasks[hint % Math.max(1, tasks.length)]?.label ?? "Take me round my dashboard"}”`} /></div>}
            {mic === "on" && act === "ask" && <button type="button" className="tws-type" onClick={() => { deaf.current(); setMic("off"); setTimeout(() => box.current?.focus(), 30); }}><span className="twd-wave" aria-hidden>{[0, 1, 2, 3].map((i) => <i key={i} style={{ animationDelay: `${i * 0.13}s` }} />)}</span>Type instead</button>}
            {mic !== "on" && act === "ask" && <><form onSubmit={(e) => { e.preventDefault(); ask(text); }}>
              <button type="button" className="tws-mic" aria-label="Speak" onClick={() => { quietTimes.current = 0; hear(); }}><Svg d={MIC} /></button>
              <input ref={box} value={text} maxLength={200} autoComplete="off" aria-label="Tell Twin Agent what to do"
                placeholder="Type what you want done"
                onChange={(e) => { setMiss(false); setText(e.target.value); }} />
              <button type="submit" className="tws-send" aria-label="Send" disabled={!text.trim()}><Svg d="M10 16V4M4.5 9.5L10 4l5.5 5.5" size={18} /></button>
            </form>
            <p className="tws-note">{mic === "blocked" ? "The microphone is off for this site. Type it, or pick one below." : mic === "none" ? "This browser can’t turn speech into text. Type it, or pick one below." : miss ? "Try one of these." : " "}</p>
            </>}
            <ul>{tasks.map((x) => <li key={x.label}><button type="button" disabled={act === "dive"} onClick={() => { setText(x.label); dive(x.scenario); }}>{x.label}</button></li>)}</ul>
          </div>
        )}
      </div>
      <div className="tws-top">
        <button type="button" aria-label={still ? "Turn its voice on" : "Turn its voice off"} aria-pressed={still} onClick={(e) => { e.stopPropagation(); setMuted(!still); setStill(!still); }}><Svg d={still ? MUTED : LOUD} /></button>
        <button type="button" aria-label="Close" onClick={(e) => { e.stopPropagation(); onClose(); }}><Svg d="M5 5l10 10M15 5L5 15" /></button>
      </div>
    </div>
  );
}
