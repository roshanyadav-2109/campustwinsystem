"use client";
// Twin investor demo: "Twin AI" and "Twin Agent" in the top bar, both marked Beta. DEMO BUILDS ONLY: the server renders this only
// after its own demo check (CampusTwin: src/lib/sandbox.ts; the apps: twin-demo/gate.ts), and every action here refuses again
// unless the build flag is on and the address is a demo one (demoAllowed). SAME FILE in CampusTwin and every Eternity app.
// Owner, 27 Dec 2026: Twin AI opens as a full chat screen and can sit beside the page; Twin Agent works for everyone: the
// first time it comes out of the clouds (stage.tsx), after that it is the jelly at the top edge with one pill under it (dock.tsx).
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { TWIN_CSS } from "./styles";
import type { TwinCtx } from "./scenarios";
import * as agent from "./agent";
import { menuPages, type Page } from "./brain";
import { Chat } from "./chat";
import { Cell } from "./cell";
import { Jelly } from "./jelly";
import { Ask, Working } from "./dock";
import { Stage, seen } from "./stage";
import { quiet } from "./voice";

export type { TwinCtx };
type View = "full" | "side" | null;

const VIEW = "twd-view-v2";
const idle = agent.snapshot();
const noop = () => () => {};
const Beta = () => <span className="twd-beta">Beta</span>;

/** Where Twin is drawn. While a window of the page is open, everything outside it can be neither seen well nor pressed, so Twin moves into it. */
let place: HTMLElement | null = null;
function host(): HTMLElement {
  if (!place) { place = document.createElement("div"); place.className = "twd-host"; }
  const top = [...document.querySelectorAll<HTMLElement>("dialog:modal")].at(-1) ?? document.body;
  if (place.parentElement !== top) top.append(place);
  return place;
}

function readView(): View {
  try { const v = sessionStorage.getItem(VIEW); return v === "full" || v === "side" ? v : null; } catch { return null; }
}

export function TwinDemo({ ctx, pages, variant = "list" }: { ctx: TwinCtx; /** the person's whole menu, where the product can give it */ pages?: Page[]; variant?: "list" | "rail" | "top" | "bar" }) {
  const mounted = useSyncExternalStore(noop, () => !!ctx.real || agent.demoAllowed(), () => false);
  if (!mounted) return null;
  return <Twin ctx={ctx} pages={pages} variant={variant} />;
}

function Twin({ ctx, pages, variant }: { ctx: TwinCtx; pages?: Page[]; variant: "list" | "rail" | "top" | "bar" }) {
  const demo = agent.demoAllowed(); // outside the demo there is only the real agent, not the prepared chat
  const [view, setViewState] = useState<View>(() => (demo ? readView() : null));
  // in: the entrance is playing. ask: the bar listens, with the pages the person had in the menu when it opened
  const [stage, setStage] = useState<{ at: "in" | "ask"; pages: Page[] } | null>(null);
  const st = useSyncExternalStore(agent.subscribe, agent.snapshot, () => idle);
  const router = useRouter();
  const setView = (v: View) => { setViewState(v); try { if (v) sessionStorage.setItem(VIEW, v); else sessionStorage.removeItem(VIEW); } catch { /* storage off */ } };
  useEffect(() => { agent.setReal(!!ctx.real); agent.setRouter((p) => router.push(p)); agent.resume(ctx); return () => agent.setRouter(null); }, [ctx, router]);

  const working = st.phase !== "idle";
  const shown: View = working || stage ? null : view;

  const busy = working || !!stage;
  useEffect(() => { host(); if (!busy) return; const t = setInterval(host, 100); return () => { clearInterval(t); host(); }; }, [busy]);

  // the page makes room for the panel (each product's own frame reads this mark)
  useEffect(() => {
    const root = document.documentElement;
    const mark = working || stage ? "work" : shown === "side" ? "side" : shown === "full" ? "full" : "";
    if (mark) root.dataset.twin = mark; else delete root.dataset.twin;
    return () => { delete root.dataset.twin; };
  }, [working, stage, shown]);

  useEffect(() => {
    if (stage) return; // the entrance and the bar have their own keys
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (st.phase === "run" || st.phase === "ask") { e.preventDefault(); agent.takeOver(); }
      else if (shown === "full" && !(e.target instanceof HTMLTextAreaElement)) setView(null);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  const openChat = () => { setStage(null); if (working) agent.close(); setView(shown === "full" || shown === "side" ? null : "full"); };
  const openAgent = () => {
    quiet(); agent.close(); setView(null);
    setStage({ at: seen() ? "ask" : "in", pages: pages?.length ? pages : menuPages() });
  };
  const landed = useCallback(() => setStage((x) => (x ? { ...x, at: "ask" } : x)), []);
  const closeAsk = useCallback(() => setStage(null), []);

  return (
    <>
      <div className={`twd-root twd-btns ${variant}`}>
        {demo && <button type="button" className="twd-btn" onClick={openChat} disabled={st.phase === "run"} aria-label="Twin AI, beta" aria-pressed={shown === "full" || shown === "side"}>
          <Cell size={variant === "rail" ? 22 : 18} /><span className="twd-t">Twin AI</span><Beta />
        </button>}
        <button type="button" className="twd-btn" onClick={() => (stage ? closeAsk() : openAgent())} disabled={st.phase === "run" || st.phase === "ask"} aria-label="Twin Agent, beta" aria-pressed={working || !!stage}>
          <Jelly size={variant === "rail" ? 24 : 20} live={st.phase === "run"} /><span className="twd-t">Twin Agent</span><Beta />
        </button>
      </div>
      {createPortal(
        <div className="twd-root">
          <style>{TWIN_CSS}</style>
          {(shown === "full" || shown === "side") && <Chat ctx={ctx} mode={shown} onMode={setView} onClose={() => setView(null)} />}
          {working && <Working st={st} onAgain={openAgent} />}
          {stage?.at === "in" && <Stage ctx={ctx} onGone={landed} />}
          {stage?.at === "ask" && <Ask ctx={ctx} pages={stage.pages} onClose={closeAsk} />}
        </div>,
        host(),
      )}
    </>
  );
}
