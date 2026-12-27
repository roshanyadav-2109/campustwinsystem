"use client";
// Twin investor demo: "Twin AI" and "Twin Agent" in the top bar, both marked Beta. DEMO BUILDS ONLY: the server renders this only
// after its own demo check (CampusTwin: src/lib/sandbox.ts; the apps: twin-demo/gate.ts), and every action here refuses again
// unless the build flag is on and the address is a demo one (demoAllowed). SAME FILE in CampusTwin and every Eternity app.
// Owner, 27 Dec 2026: Twin AI opens as a full chat screen and can sit beside the page; Twin Agent is always a side panel, and
// while it works the panel goes away: a sky frame closes round the page and its strip comes down from the top.
import { useEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { TWIN_CSS } from "./styles";
import { agentScenario, agentUnavailable, type TwinCtx } from "./scenarios";
import * as agent from "./agent";
import { Chat } from "./chat";
import { Cell } from "./cell";
import { Jelly } from "./jelly";

export type { TwinCtx };
type View = "full" | "side" | "agent" | null;

const VIEW = "twd-view-v2";
const idle = agent.snapshot();
const noop = () => () => {};
const Beta = () => <span className="twd-beta">Beta</span>;
const X = <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden><path d="M5 5l10 10M15 5L5 15" /></svg>;

function readView(): View {
  try { const v = sessionStorage.getItem(VIEW); return v === "full" || v === "side" || v === "agent" ? v : null; } catch { return null; }
}

export function TwinDemo({ ctx, variant = "list" }: { ctx: TwinCtx; variant?: "list" | "rail" | "top" | "bar" }) {
  const mounted = useSyncExternalStore(noop, agent.demoAllowed, () => false);
  if (!mounted) return null;
  return <Twin ctx={ctx} variant={variant} />;
}

function Twin({ ctx, variant }: { ctx: TwinCtx; variant: "list" | "rail" | "top" | "bar" }) {
  const [view, setViewState] = useState<View>(readView);
  const st = useSyncExternalStore(agent.subscribe, agent.snapshot, () => idle);
  const setView = (v: View) => { setViewState(v); try { if (v) sessionStorage.setItem(VIEW, v); else sessionStorage.removeItem(VIEW); } catch { /* storage off */ } };
  useEffect(() => { agent.resume(ctx); }, [ctx]);

  const busy = st.phase === "voice" || st.phase === "run";
  const over = st.phase === "done" || st.phase === "stopped";
  const shown: View = busy ? null : over ? "agent" : view;

  // the page makes room for the panel (each product's own frame reads this mark)
  useEffect(() => {
    const root = document.documentElement;
    const mark = busy ? "work" : shown === "side" || shown === "agent" ? "side" : shown === "full" ? "full" : "";
    if (mark) root.dataset.twin = mark; else delete root.dataset.twin;
    return () => { delete root.dataset.twin; };
  }, [busy, shown]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (busy) { e.preventDefault(); agent.stop(); }
      else if (shown === "full" && !(e.target instanceof HTMLTextAreaElement)) setView(null);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  const closeAgent = () => { agent.close(); setView(null); };
  const openChat = () => { if (over) agent.close(); setView(shown === "full" || shown === "side" ? null : "full"); };
  const openAgent = () => { if (busy) return; if (shown === "agent") closeAgent(); else setView("agent"); };

  return (
    <>
      <div className={`twd-root twd-btns ${variant}`}>
        <button type="button" className="twd-btn" onClick={openChat} disabled={busy} aria-label="Twin AI, beta" aria-pressed={shown === "full" || shown === "side"}>
          <Cell size={variant === "rail" ? 22 : 18} /><span className="twd-t">Twin AI</span><Beta />
        </button>
        <button type="button" className="twd-btn" onClick={openAgent} aria-label="Twin Agent, beta" aria-pressed={shown === "agent" || busy}>
          <Jelly size={variant === "rail" ? 24 : 20} live={busy} /><span className="twd-t">Twin Agent</span><Beta />
        </button>
      </div>
      {createPortal(
        <div className="twd-root">
          <style>{TWIN_CSS}</style>
          {(shown === "full" || shown === "side") && <Chat ctx={ctx} mode={shown} onMode={setView} onClose={() => setView(null)} />}
          {shown === "agent" && <AgentPanel ctx={ctx} st={st} onClose={closeAgent} />}
          {busy && <Working st={st} />}
        </div>,
        document.body,
      )}
    </>
  );
}

function AgentPanel({ ctx, st, onClose }: { ctx: TwinCtx; st: agent.AgentState; onClose: () => void }) {
  const sc = st.scenario ?? agentScenario(ctx);
  const left = sc ? sc.steps.slice(st.step).some((s) => s.do !== "pause") : false;
  return (
    <section className="twd-side" aria-label="Twin Agent" role="complementary">
      <header className="twd-sh">
        <Jelly size={22} /><b>Twin Agent</b><Beta />
        <button type="button" className="twd-ib" aria-label="Close Twin Agent" onClick={onClose}>{X}</button>
      </header>
      <div className="twd-sheet">
        {st.phase === "idle" ? (
          <div className="twd-hello">
            <Jelly size={72} live />
            <h2>What should I do for you?</h2>
            <p>{sc ? "I work on your real pages while you watch." : agentUnavailable(ctx)}</p>
          </div>
        ) : (
          <div className="twd-log" aria-live="polite">
            {sc && <div className="twd-said">{sc.spoken}</div>}
            <ul>
              {st.log.map((l, i) => (
                <li key={i} className={l.state}><Tick state={l.state} /><span>{l.text}{l.state === "skip" && <small>Not on this page, so I moved on.</small>}</span></li>
              ))}
            </ul>
            {st.phase === "stopped" && <p className="twd-end">Stopped. What is already saved stays saved.</p>}
          </div>
        )}
        <div className="twd-ask">
          {st.phase === "idle" && sc && (
            <button type="button" className="twd-task" onClick={() => void agent.start(ctx)}>
              <span>{sc.spoken}</span>
              <i aria-hidden><svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M10 16V4M4.5 9.5L10 4l5.5 5.5" /></svg></i>
            </button>
          )}
          {st.phase === "stopped" && left && <button type="button" className="twd-main" onClick={() => agent.carryOn()}>Continue from here</button>}
          {st.phase === "done" && <button type="button" className="twd-main" onClick={onClose}>Done</button>}
          {(st.phase === "done" || st.phase === "stopped") && sc && <button type="button" className="twd-second" onClick={() => void agent.start(ctx)}>Start again</button>}
          <small>Twin Agent is in beta. Check what it did.</small>
        </div>
      </div>
    </section>
  );
}

function Tick({ state }: { state: agent.LogLine["state"] }) {
  if (state === "done") return <svg className="tk" width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M4.5 10.5l3.6 3.6 7.4-8" /></svg>;
  return <span className="tk" aria-hidden />;
}

/** While it works: the sky closes in as a frame round the page, and the strip hangs from the top with what it is doing now. */
function Working({ st }: { st: agent.AgentState }) {
  const [open, setOpen] = useState(false);
  const [entry] = useState(st.phase === "voice"); // a page that loads in the middle of the work is already in the sky
  const sc = st.scenario;
  const now = st.log.at(-1);
  const total = sc ? sc.steps.length : 1;
  return (
    <div className={`twd-work${entry ? " enter" : ""}`}>
      <div className="twd-shield" aria-hidden />
      <div className="twd-sky" aria-hidden />
      <div className={`twd-strip${st.phase === "voice" ? " hear" : ""}`} role="status">
        <div className="twd-strip-row">
          <Jelly size={34} live />
          {st.phase === "voice" && sc ? <Heard text={sc.spoken} /> : (
            <div className="twd-now">
              <b key={now?.text ?? "start"}>{now?.text ?? "Starting"}</b>
              <span className="twd-bar" aria-hidden><i style={{ transform: `scaleX(${Math.min(1, st.step / total)})` }} /></span>
            </div>
          )}
          {st.phase === "run" && st.log.length > 1 && (
            <button type="button" className="twd-more" aria-expanded={open} aria-label={open ? "Hide the steps" : "Show the steps"} onClick={() => setOpen(!open)}>
              <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={open ? "M5 12.5L10 7.5l5 5" : "M5 7.5l5 5 5-5"} /></svg>
            </button>
          )}
          <button type="button" className="twd-halt" onClick={() => agent.stop()} title="Stop (Esc)">Stop</button>
        </div>
        {open && st.phase === "run" && <ul className="twd-past">{st.log.slice(0, -1).slice(-7).map((l, i) => <li key={i} className={l.state}><Tick state={l.state} />{l.text}</li>)}</ul>}
      </div>
    </div>
  );
}

/** The request, word by word, with a small voice wave. */
function Heard({ text }: { text: string }) {
  const words = text.split(" ");
  const [n, setN] = useState(() => (agent.reduced() ? words.length : 0));
  useEffect(() => {
    if (n >= words.length) return;
    const t = setTimeout(() => setN(n + 1), n === 0 ? 700 : 200 + Math.random() * 120);
    return () => clearTimeout(t);
  }, [n, words.length]);
  return (
    <div className="twd-heard">
      <span className="twd-wave" aria-hidden>{Array.from({ length: 5 }, (_, i) => <i key={i} style={{ animationDelay: `${i * 0.13}s`, animationPlayState: n < words.length ? "running" : "paused" }} />)}</span>
      <p aria-label={text}>{n === 0 ? "Listening" : words.slice(0, n).join(" ")}</p>
    </div>
  );
}
