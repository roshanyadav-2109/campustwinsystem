"use client";
// Twin Agent's one place on the screen, as in Skydive (owner, 27 Dec 2026): the jelly at the middle of the top edge, a slim white pill
// with the words right under it, and a smaller pill below for what else one can do. No glow, no frame, no orange. It listens there, writes
// what it hears, says what it is doing like a caption, and gives the page over there. SAME FILE in every product.
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import * as agent from "./agent";
import { tasksFor, understand, type Page } from "./brain";
import { Caption } from "./caption";
import { Hero, type Mood } from "./hero";
import type { Scenario, TwinCtx } from "./scenarios";
import { listen, muted, quiet, setMuted, speak } from "./voice";

const Svg = ({ d }: { d: string }) => <svg width={20} height={20} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>;
const D = {
  mic: "M10 3a2.5 2.5 0 012.5 2.5v4a2.5 2.5 0 01-5 0v-4A2.5 2.5 0 0110 3zM5 9.5a5 5 0 0010 0M10 14.5V17",
  keys: "M4 5.5h12A1.5 1.5 0 0117.5 7v6a1.5 1.5 0 01-1.5 1.5H4A1.5 1.5 0 012.5 13V7A1.5 1.5 0 014 5.5zM5.5 8.5h.01M8.5 8.5h.01M11.5 8.5h.01M14.5 8.5h.01M7 11.5h6",
  loud: "M4 8v4h2.5L10 15V5L6.5 8zM13 7.5a3.5 3.5 0 010 5M15 5.5a6.5 6.5 0 010 9",
  mute: "M4 8v4h2.5L10 15V5L6.5 8zM13 8l4 4M17 8l-4 4",
  up: "M10 16V4M4.5 9.5L10 4l5.5 5.5",
  x: "M5 5l10 10M15 5L5 15",
  ok: "M4.5 10.5l3.7 3.7 7.3-8",
};

// asking hands over to working without the jelly dropping in again
let leftAt = 0;
const justHere = () => Date.now() - leftAt < 500;

/** Hangs in the middle of the top edge, or of what is free beside an open side panel. */
function Bar({ mood, kind, ring, pill, children }: { mood: Mood; kind: string; /** the typing field has the pill */ ring?: boolean; pill: ReactNode; children?: ReactNode }) {
  const [room, setRoom] = useState(0);
  const [came] = useState(() => kind !== "ask" || justHere()); // at work it is always already there, also when a new page loads
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const look = () => {
      const p = [...document.querySelectorAll("[role=dialog]")].filter((e) => !e.closest(".twd-root")).map((e) => e.getBoundingClientRect()).find((r) => r.width > 200 && r.height > innerHeight * 0.6 && r.right > innerWidth - 20);
      setRoom(p && p.left > 420 ? Math.round(p.left) : 0);
    };
    const t = setInterval(look, 350);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    const out = box.current, home = out?.parentElement;
    return () => {
      leftAt = Date.now();
      if (!out) return;
      // nothing took its place: it goes back up
      const ghost = out.cloneNode(true) as HTMLElement;
      setTimeout(() => {
        if (!home?.isConnected || home.querySelector(".twk")) return;
        ghost.classList.add("out"); ghost.inert = true; home.append(ghost);
        setTimeout(() => ghost.remove(), 260);
      }, 0);
    };
  }, []);
  return (
    <div ref={box} className={`twk ${kind}${came ? " on" : ""}`} style={room ? { "--mid": `${room / 2}px`, "--room": `${room}px` } as CSSProperties : undefined} role="region" aria-label="Twin Agent">
      <div className="twk-j"><Hero mood={mood} /></div>
      <div className={`twk-pill${ring ? " ring" : ""}`}>{pill}</div>
      {children && <div className="twk-more">{children}</div>}
    </div>
  );
}

/** The round black button at the end of the pill. */
const Dot = ({ label, onClick, d, type = "button", disabled }: { label: string; onClick?: () => void; d?: string; type?: "button" | "submit"; disabled?: boolean }) => (
  <button type={type} className="twk-dot" aria-label={label} title={label} onClick={onClick} disabled={disabled}>{d ? <Svg d={d} /> : <i aria-hidden />}</button>
);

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
    if (ctx.real) { clearTimeout(first.current); deaf.current(); quiet(); onClose(); void agent.startJob(ctx, said.trim(), pages); return; }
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
  const off = () => { deaf.current(); setMic("off"); };
  const example = tasks[hint % Math.max(1, tasks.length)]?.label ?? "Take me round my dashboard";
  const small = (d: string, label: string, onClick: () => void, on?: boolean) => <button type="button" className="twk-i" aria-label={label} title={label} aria-pressed={on} onClick={onClick}><Svg d={d} /></button>;
  const voice = small(still ? D.mute : D.loud, still ? "Turn its voice on" : "Turn its voice off", () => { setMuted(!still); setStill(!still); }, still);
  return (
    <Bar kind="ask" ring={typing} mood={miss ? "no" : mic === "on" ? "listen" : "idle"} pill={typing ? (
      <form onSubmit={(e) => { e.preventDefault(); ask(text); }}>
        <input ref={box} value={text} maxLength={200} autoComplete="off" aria-label="Tell Twin Agent what to do" placeholder="Type what you want done" onChange={(e) => { setMiss(false); setText(e.target.value); }} />
        {small(D.mic, "Speak", () => { quietTimes.current = 0; hear(); })}
        {text.trim() ? <>{small(D.x, "Close", onClose)}<Dot type="submit" label="Send" d={D.up} /></> : <>{voice}<Dot label="Close" d={D.x} onClick={onClose} /></>}
      </form>
    ) : (
      <>
        <Caption live={!!text} soft={!text} text={text || (mic === "on" ? "Listening" : "Press the microphone and speak")} />
        {mic !== "on" && small(D.mic, "Speak", () => { quietTimes.current = 0; hear(); })}
        {small(D.keys, "Type instead", type)}
        {voice}
        {mic === "on" && text ? <Dot label="Stop listening" onClick={off} /> : <Dot label="Close" d={D.x} onClick={onClose} />}
      </>
    )}>
      {miss && <p className="twk-note">I can’t do that one yet. Try one of these.</p>}
      {!miss && typing && (mic === "blocked" || mic === "none") && <p className="twk-note">{mic === "blocked" ? "The microphone is off for this site, so type it or pick one." : "This browser can’t turn speech into text, so type it or pick one."}</p>}
      {miss || typing
        ? tasks.slice(0, 3).map((x) => <button key={x.label} type="button" className="twk-b" onClick={() => (ctx.real ? ask(x.label) : go(x.scenario))}>{x.label}</button>)
        : !text && <p className="twk-note" key={example}>Say “{example}”</p>}
    </Bar>
  );
}

/** Its question to the person: yes or no before anything is sent or saved, or a short answer. Said aloud too. */
function Answer({ q }: { q: agent.Question }) {
  const [text, setText] = useState(""), deaf = useRef<() => void>(() => {});
  useEffect(() => {
    let over = false;
    const hear = (left: number) => { deaf.current = listen({ text: (t) => setText(t), end: (how, said) => {
      if (over) return;
      if (how !== "said") { setText(""); if (how === "silent" && left) hear(left - 1); return; }
      const t = said.toLowerCase().trim();
      if (!q.sure) { agent.reply(said); return; }
      if (/^(no|nahi|nahin|mat|ruko|wait|stop|cancel|don'?t|नहीं|मत|रुको)\b|नहीं|\b(nahi|mat|don'?t)\b/.test(t)) agent.reply(/^(no|nahi|nahin|नहीं)$/.test(t) ? "no" : said);
      else if (/^(yes|yeah|yep|haan|han|ha|ok|okay|sure|send|bhej|kar|theek|हाँ|हां|हा|ठीक|भेज|कर)/.test(t)) agent.reply("yes");
      else agent.reply(`no, instead: ${said}`);
    } }); };
    void speak(q.text).then(() => { if (!over) hear(1); });
    return () => { over = true; deaf.current(); quiet(); };
  }, [q]);
  if (q.sure) return <div className="twk-yn"><button type="button" className="twk-b yes" onClick={() => agent.reply("yes")}>Yes</button><button type="button" className="twk-b" onClick={() => agent.reply("no")}>No</button></div>;
  return (
    <form className="twk-pill ring" onSubmit={(e) => { e.preventDefault(); if (text.trim()) agent.reply(text.trim()); }}>
      <input autoFocus value={text} maxLength={300} autoComplete="off" aria-label="Your answer" placeholder="Speak or type" onChange={(e) => { deaf.current(); setText(e.target.value); }} />
      <Dot type="submit" label="Send" d={D.up} disabled={!text.trim()} />
    </form>
  );
}

/** At work, taken over, waiting for the person's own press, or finished. */
export function Working({ st, onAgain }: { st: agent.AgentState; onAgain: () => void }) {
  const running = st.phase === "run";
  const hand = st.phase === "hand" ? st.scenario?.steps[st.step] : undefined;
  const q = st.phase === "ask" ? st.question : null;
  const text: string = q ? q.text : st.phase === "paused" ? "You have the page" : hand?.do === "hand" ? hand.say : st.log.at(-1)?.text ?? "";
  const finish = () => { quiet(); agent.close(); };
  return (
    <>
      {/* a press on the page while it works means "let me" */}
      {running && <div className="twd-shield" title="Press to take over" onPointerDown={agent.takeOver} />}
      <Bar kind={st.phase} mood={running ? "think" : q ? "listen" : "idle"} pill={
        <><Caption text={text} />{running || q ? <Dot label="Stop" onClick={finish} /> : st.phase === "hand" ? <Dot label="Got it" d={D.ok} onClick={finish} /> : <Dot label={st.phase === "paused" ? "Finish" : "Close"} d={D.x} onClick={finish} />}</>
      }>
        {q && <Answer key={q.text + st.log.length} q={q} />}
        {running && <button type="button" className="twk-b" onClick={agent.takeOver} title="Take over (Esc)">Take over</button>}
        {st.phase === "paused" && <button type="button" className="twk-b" onClick={agent.carryOn}>Let Twin continue</button>}
        {st.phase === "done" && <button type="button" className="twk-b" onClick={onAgain}>Ask again</button>}
      </Bar>
    </>
  );
}
