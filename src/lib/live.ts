"use client";
// Live signals (eternity-jobs, wss://live.campustwin.org/ws; migration 0835). The database says "something changed" (a
// notification, a TALK reply, a chat message) and the screen re-reads with its own sign-in, instead of asking every few
// seconds. One connection per tab, shared by every screen that listens; the sign-in token goes as a subprotocol, never in the
// address. A screen keeps its ordinary polling until the live service's heartbeat arrives, and again whenever it has been
// silent for 90 s (useLive returns false then), so nothing goes stale if live is down.
// The same file is in apps/hr/src/lib/live.ts (only the sign-in client differs): change both.
import { useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";

async function token(): Promise<string | null> {
  try { return (await createClient().auth.getSession()).data.session?.access_token ?? null; } catch { return null; }
}

type Fn = (topic: string) => void;
const BASE = process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org";
const listeners = new Map<number, { topics: string[]; fn: Fn }>();
const readyWatchers = new Set<(r: boolean) => void>();
let seq = 0;
let ws: WebSocket | null = null;
let ready = false;
let lastBeat = 0;
let tries = 0;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let watchTimer: ReturnType<typeof setInterval> | null = null;

function endpoint(): string | null {
  if (typeof window === "undefined" || typeof WebSocket === "undefined") return null;
  const h = window.location.hostname;
  return h === BASE || h.endsWith("." + BASE) ? `wss://live.${BASE}/ws` : null;   // other hosts keep polling
}
function setReady(r: boolean) {
  if (r === ready) return;
  ready = r;
  for (const f of readyWatchers) f(r);
}
// open topics are sent to the server; "notif", "talk" and "chat:*" come by person and need no opening
const opened = (ts: string[]) => ts.filter((t) => !t.endsWith("*") && t !== "notif" && t !== "talk");
const wanted = () => [...new Set([...listeners.values()].flatMap((l) => opened(l.topics)))];
const matches = (p: string, t: string) => (p.endsWith("*") ? t.startsWith(p.slice(0, -1)) : p === t);
const send = (m: object) => { if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m)); };

function later() {
  if (retryTimer || !listeners.size) return;
  const waits = [1000, 2000, 5000, 10000, 30000, 60000];
  retryTimer = setTimeout(() => { retryTimer = null; void connect(); }, waits[Math.min(tries++, waits.length - 1)] + Math.random() * 1000);
}

async function connect() {
  const url = endpoint();
  if (!url || ws || !listeners.size) return;
  const t = await token();
  if (ws || !listeners.size) return;
  if (!t) { later(); return; }
  const sock = new WebSocket(url, ["eternity-live", t]);
  ws = sock;
  sock.onopen = () => { tries = 0; const w = wanted(); if (w.length) sock.send(JSON.stringify({ sub: w })); };
  sock.onmessage = (e) => {
    let m: { t?: unknown; hb?: unknown };
    try { m = JSON.parse(String(e.data)); } catch { return; }   // "pong"
    if (m.hb) { lastBeat = Date.now(); setReady(true); }
    for (const topic of Array.isArray(m.t) ? m.t : []) {
      if (typeof topic !== "string") continue;
      for (const l of listeners.values()) if (l.topics.some((p) => matches(p, topic))) { try { l.fn(topic); } catch { /* the screen's own error */ } }
    }
  };
  sock.onclose = () => { if (ws === sock) ws = null; setReady(false); later(); };
  if (!watchTimer) {
    watchTimer = setInterval(() => {
      if (ready && Date.now() - lastBeat > 90_000) setReady(false);
      if (ws?.readyState === WebSocket.OPEN) ws.send("ping");   // answered by Cloudflare; keeps the connection open through proxies
    }, 30_000);
  }
}

/** Calls onSignal(topic) when one of the topics changes ("chat:*" = any chat). True while live is working: poll slowly then. */
export function useLive(topics: string[], onSignal: Fn): boolean {
  const fn = useRef(onSignal);
  useEffect(() => { fn.current = onSignal; }, [onSignal]);
  const [isReady, setIsReady] = useState(false);
  const key = topics.join("|");
  useEffect(() => {
    const id = ++seq;
    const ts = key ? key.split("|") : [];
    listeners.set(id, { topics: ts, fn: (t) => fn.current(t) });
    readyWatchers.add(setIsReady);
    queueMicrotask(() => setIsReady(ready));
    if (ws) { if (opened(ts).length) send({ sub: opened(ts) }); } else if (!retryTimer) void connect();
    return () => {
      listeners.delete(id);
      readyWatchers.delete(setIsReady);
      const still = new Set(wanted());
      const drop = opened(ts).filter((t) => !still.has(t));
      if (drop.length) send({ unsub: drop });
      if (!listeners.size && ws) { const s = ws; ws = null; s.close(1000); setReady(false); }
    };
  }, [key]);
  return isReady;
}
