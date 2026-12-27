"use client";
// Twin investor demo: "Twin AI" and "Twin Agent" in the top bar, both marked Beta. DEMO BUILDS ONLY: the server renders this only
// after its own demo check (CampusTwin: src/lib/sandbox.ts; the apps: twin-demo/gate.ts), and every action here refuses again
// unless the build flag is on and the address is a demo one (demoAllowed). SAME FILE in CampusTwin and every Eternity app.
// Owner, 27 Dec 2026: Twin AI opens as a full chat screen and can sit beside the page; Twin Agent works for everyone: it comes out of
// the clouds, asks by voice, dives into the page and works there, and the person can take over at any moment.
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { TWIN_CSS } from "./styles";
import type { TwinCtx } from "./scenarios";
import * as agent from "./agent";
import { menuPages, type Page } from "./brain";
import { Caption } from "./caption";
import { Chat } from "./chat";
import { Cell } from "./cell";
import { Jelly } from "./jelly";
import { Stage } from "./stage";
import { quiet } from "./voice";

export type { TwinCtx };
type View = "full" | "side" | null;

const VIEW = "twd-view-v2";
const idle = agent.snapshot();
const noop = () => () => {};
const Beta = () => <span className="twd-beta">Beta</span>;

function readView(): View {
  try { const v = sessionStorage.getItem(VIEW); return v === "full" || v === "side" ? v : null; } catch { return null; }
}

export function TwinDemo({ ctx, pages, variant = "list" }: { ctx: TwinCtx; /** the person's whole menu, where the product can give it */ pages?: Page[]; variant?: "list" | "rail" | "top" | "bar" }) {
  const mounted = useSyncExternalStore(noop, agent.demoAllowed, () => false);
  if (!mounted) return null;
  return <Twin ctx={ctx} pages={pages} variant={variant} />;
}

function Twin({ ctx, pages, variant }: { ctx: TwinCtx; pages?: Page[]; variant: "list" | "rail" | "top" | "bar" }) {
  const [view, setViewState] = useState<View>(readView);
  // the entrance, with the pages the person had in the menu when it opened
  const [stage, setStage] = useState<{ quick: boolean; pages: Page[] } | null>(null);
  const st = useSyncExternalStore(agent.subscribe, agent.snapshot, () => idle);
  const router = useRouter();
  const setView = (v: View) => { setViewState(v); try { if (v) sessionStorage.setItem(VIEW, v); else sessionStorage.removeItem(VIEW); } catch { /* storage off */ } };
  useEffect(() => { agent.setRouter((p) => router.push(p)); agent.resume(ctx); return () => agent.setRouter(null); }, [ctx, router]);

  const working = st.phase !== "idle";
  const shown: View = working || stage ? null : view;

  // the page makes room for the panel (each product's own frame reads this mark)
  useEffect(() => {
    const root = document.documentElement;
    const mark = working || stage ? "work" : shown === "side" ? "side" : shown === "full" ? "full" : "";
    if (mark) root.dataset.twin = mark; else delete root.dataset.twin;
    return () => { delete root.dataset.twin; };
  }, [working, stage, shown]);

  useEffect(() => {
    if (stage) return; // the entrance has its own keys
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (st.phase === "run") { e.preventDefault(); agent.takeOver(); }
      else if (shown === "full" && !(e.target instanceof HTMLTextAreaElement)) setView(null);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  const openChat = () => { if (working) agent.close(); setView(shown === "full" || shown === "side" ? null : "full"); };
  const openAgent = (quick: boolean) => { quiet(); agent.close(); setView(null); setStage({ quick, pages: pages?.length ? pages : menuPages() }); };
  const gone = useCallback(() => setStage(null), []);

  return (
    <>
      <div className={`twd-root twd-btns ${variant}`}>
        <button type="button" className="twd-btn" onClick={openChat} disabled={st.phase === "run"} aria-label="Twin AI, beta" aria-pressed={shown === "full" || shown === "side"}>
          <Cell size={variant === "rail" ? 22 : 18} /><span className="twd-t">Twin AI</span><Beta />
        </button>
        <button type="button" className="twd-btn" onClick={() => openAgent(false)} disabled={st.phase === "run"} aria-label="Twin Agent, beta" aria-pressed={working || !!stage}>
          <Jelly size={variant === "rail" ? 24 : 20} live={st.phase === "run"} /><span className="twd-t">Twin Agent</span><Beta />
        </button>
      </div>
      {createPortal(
        <div className="twd-root">
          <style>{TWIN_CSS}</style>
          {(shown === "full" || shown === "side") && <Chat ctx={ctx} mode={shown} onMode={setView} onClose={() => setView(null)} />}
          {working && <Working st={st} onAgain={() => openAgent(true)} />}
          {stage && <Stage ctx={ctx} pages={stage.pages} quick={stage.quick} onGone={gone} onClose={gone} />}
        </div>,
        document.body,
      )}
    </>
  );
}

function Tick({ state }: { state: agent.LogLine["state"] }) {
  if (state === "done") return <svg className="tk" width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M4.5 10.5l3.6 3.6 7.4-8" /></svg>;
  return <span className="tk" aria-hidden />;
}

/** While it works: the sky frames the page, and the strip hangs from the top with what was asked and the way to take over; captions
 *  at the foot say each step. When the page is the person's again the frame goes and the strip stays, with the way back. */
function Working({ st, onAgain }: { st: agent.AgentState; onAgain: () => void }) {
  const [open, setOpen] = useState(false);
  const running = st.phase === "run";
  const total = st.scenario?.steps.length ?? 1;
  const hand = st.phase === "hand" ? st.scenario?.steps[st.step] : undefined;
  const text: string = st.phase === "paused" ? "You have the page" : hand?.do === "hand" ? hand.say : st.log.at(-1)?.text ?? "Starting";
  const head: string = st.phase === "hand" ? "Your turn" : st.phase === "done" ? "Done" : st.phase === "paused" ? text : st.scenario?.title ?? "Working";
  const past = running ? st.log.slice(0, -1) : st.log;
  const finish = () => { quiet(); agent.close(); };
  return (
    <div className={`twd-work ${st.phase}`}>
      {/* a press on the page while it works means "let me" */}
      {running && <div className="twd-shield" title="Press to take over" onPointerDown={agent.takeOver} />}
      {running && <div className="twd-sky" aria-hidden />}
      <div className="twd-strip">
        <div className="twd-strip-row">
          <Jelly size={34} live={running} />
          <div className="twd-now">
            <b key={head}>{head}</b>
            {running && <span className="twd-bar" aria-hidden><i style={{ transform: `scaleX(${Math.min(1, st.step / total)})` }} /></span>}
          </div>
          {past.length > 0 && st.phase !== "hand" && (
            <button type="button" className="twd-more" aria-expanded={open} aria-label={open ? "Hide the steps" : "Show the steps"} onClick={() => setOpen(!open)}>
              <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={open ? "M5 12.5L10 7.5l5 5" : "M5 7.5l5 5 5-5"} /></svg>
            </button>
          )}
          <div className="twd-acts">
            {running && <><button type="button" className="twd-halt" onClick={agent.takeOver} title="Take over (Esc)">Take over</button><button type="button" className="twd-soft" onClick={finish}>Stop</button></>}
            {st.phase === "paused" && <><button type="button" className="twd-halt" onClick={agent.carryOn}>Let Twin continue</button><button type="button" className="twd-soft" onClick={finish}>Finish</button></>}
            {st.phase === "hand" && <button type="button" className="twd-halt" onClick={finish}>Got it</button>}
            {st.phase === "done" && <><button type="button" className="twd-halt" onClick={onAgain}>Ask again</button><button type="button" className="twd-soft" onClick={finish}>Close</button></>}
          </div>
        </div>
        {open && <ul className="twd-past">{past.slice(-7).map((l, i) => <li key={i} className={l.state}><Tick state={l.state} />{l.text}</li>)}</ul>}
      </div>
      {st.phase !== "paused" && <div className="twd-foot"><Caption text={text} /></div>}
    </div>
  );
}
