"use client";
// Twin investor demo: "Twin AI" and "Twin Agent" in the sidebar. DEMO BUILDS ONLY: the server renders this only after its own
// demo check (CampusTwin: src/lib/sandbox.ts; the apps: twin-demo/gate.ts), and every action here refuses again unless the
// build flag is on and the address is a demo one (demoAllowed). SAME FILE in CampusTwin and every Eternity app.
import { useEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { TWIN_CSS } from "./styles";
import { agentScenario, agentUnavailable, type TwinCtx } from "./scenarios";
import * as agent from "./agent";
import { ChatPanel } from "./chat";
import { Cell } from "./cell";
import { Jelly } from "./jelly";

export type { TwinCtx };

const CURSOR = <svg width="11" height="14" viewBox="0 0 26 36" aria-hidden><path d="M2 2 L2 28 L8.6 22 L13 32.4 L17.6 30.4 L13.3 20.4 L22.4 20.4 Z" fill="#E8772E" stroke="#fff" strokeWidth="3" strokeLinejoin="round" /></svg>;

const idle = agent.snapshot();
const noop = () => () => {};

export function TwinDemo({ ctx, variant = "list" }: { ctx: TwinCtx; variant?: "list" | "rail" | "top" }) {
  const mounted = useSyncExternalStore(noop, agent.demoAllowed, () => false);
  const [open, setOpen] = useState<"chat" | "agent" | null>(null);
  const st = useSyncExternalStore(agent.subscribe, agent.snapshot, () => idle);
  useEffect(() => {
    if (agent.demoAllowed()) agent.resume(ctx);
  }, [ctx]);
  if (!mounted) return null;
  const busy = st.phase === "voice" || st.phase === "run";
  const showAgent = open === "agent" || busy || st.phase === "done" || st.phase === "stopped";
  return (
    <>
      <div className={`twd-root twd-btns ${variant}`}>
        <button type="button" className="twd-btn" onClick={() => setOpen(open === "chat" ? null : "chat")} aria-pressed={open === "chat"}>
          <Cell size={variant === "rail" ? 22 : 18} />Twin AI
        </button>
        <button type="button" className="twd-btn" onClick={() => { if (!busy) { agent.close(); setOpen(open === "agent" ? null : "agent"); } }} aria-pressed={showAgent}>
          <span className="twd-badge"><Jelly size={variant === "rail" ? 24 : 20} />{CURSOR}</span>Twin Agent
        </button>
      </div>
      {createPortal(
        <div className="twd-root">
          <style>{TWIN_CSS}</style>
          {open === "chat" && !showAgent && <ChatPanel ctx={ctx} onClose={() => setOpen(null)} />}
          {showAgent && <AgentPanel ctx={ctx} st={st} onClose={() => { agent.close(); setOpen(null); }} />}
          {st.phase === "voice" && st.scenario && <VoicePill who={ctx.who ?? "You"} role={ctx.place ?? ""} text={st.scenario.spoken} />}
          {busy && <div className="twd-shield" aria-hidden />}
        </div>,
        document.body,
      )}
    </>
  );
}

function AgentPanel({ ctx, st, onClose }: { ctx: TwinCtx; st: agent.AgentState; onClose: () => void }) {
  const sc = st.scenario ?? agentScenario(ctx);
  const busy = st.phase === "voice" || st.phase === "run";
  return (
    <section className="twd-panel twd-live" aria-label="Twin Agent" role="dialog">
      <div className="twd-hd">
        <Jelly size={40} live={busy} />
        <div><b>Twin Agent</b><span>{sc ? sc.title : "Works on the real screens for you"}</span></div>
        {!busy && <button type="button" className="twd-x" aria-label="Close" onClick={onClose}>×</button>}
      </div>
      <div className="twd-body" aria-live="polite">
        {st.phase === "idle" && (
          <div className="twd-intro">
            {sc ? <>Press Play and say what you need. Twin takes over the screen, does the work on the real pages, and hands control back. Stop at any time.
              <q>&ldquo;{sc.spoken}&rdquo;</q></> : agentUnavailable(ctx)}
          </div>
        )}
        {st.phase === "voice" && <div className="twd-intro">Listening…</div>}
        {st.log.map((l, i) => <StepLine key={i} text={l.text} state={l.state} />)}
        {st.phase === "stopped" && <div className="twd-intro" style={{ marginTop: 8 }}>Stopped. You have control again; nothing else will be done.</div>}
      </div>
      <div className="twd-foot">
        {busy
          ? <button type="button" className="twd-play twd-stop" onClick={() => agent.stop()}>Stop</button>
          : sc && <button type="button" className="twd-play" onClick={() => void agent.start(ctx)}>{st.phase === "idle" ? "Play" : "Play again"}</button>}
        {!busy && st.phase !== "idle" && <button type="button" className="twd-ghost" onClick={onClose}>Close</button>}
      </div>
    </section>
  );
}

function StepLine({ text, state }: { text: string; state: agent.LogLine["state"] }) {
  const [n, setN] = useState(() => (state === "active" && !agent.reduced() ? 0 : text.length));
  useEffect(() => {
    if (n >= text.length) return;
    const t = setTimeout(() => setN((x) => Math.min(text.length, x + 2)), 26);
    return () => clearTimeout(t);
  }, [n, text]);
  return (
    <div className={`twd-step ${state}`}>
      <span className="tk" aria-hidden />
      <span>{text.slice(0, n)}{n < text.length && <span className="twd-caret">▍</span>}{state === "skip" && <span style={{ display: "block", fontSize: 12.5 }}>Not on this page in the demo, moved on.</span>}</span>
    </div>
  );
}

function VoicePill({ who, role, text }: { who: string; role: string; text: string }) {
  const words = text.split(" ");
  const [n, setN] = useState(() => (agent.reduced() ? words.length : 0));
  useEffect(() => {
    if (agent.reduced()) return;
    const first = setTimeout(() => setN(1), 700);
    return () => clearTimeout(first);
  }, [words.length]);
  useEffect(() => {
    if (n === 0 || n >= words.length) return;
    const t = setTimeout(() => setN(n + 1), 200 + Math.random() * 120);
    return () => clearTimeout(t);
  }, [n, words.length]);
  const speaking = n < words.length;
  return (
    <div className="twd-pill twd-root twd-live" role="status" aria-label={`Voice request: ${text}`}>
      <div className="who"><Cell size={40} live /><span><b>{who}</b><small>{role || "Speaking to Twin"}</small></span></div>
      <div className="twd-wave" aria-hidden>{Array.from({ length: 14 }, (_, i) => <i key={i} style={{ animationDelay: `${(i * 0.13) % 0.9}s`, animationPlayState: speaking ? "running" : "paused" }} />)}</div>
      <div className="words">{words.slice(0, n).join(" ")}{speaking && <span style={{ color: "#F5B82E" }}>|</span>}</div>
    </div>
  );
}
