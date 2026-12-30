"use client";
import { useCallback, useEffect, useRef, useState } from "react";

// A live call with the helper: it listens, waits for a pause, answers aloud, and stops the moment the person speaks. No sound is kept. What was said stays
// in this browser tab only, and is forgotten when the tab closes or someone else signs in; a short summary of each call is saved for the caller alone.
type Line = { me: boolean; text: string; /** which call it was said in */ n?: number };
export type Past = { id: number; on: string; seconds: number; body: string };
/** The call that has just ended; body is null while its summary is being written. */
export type Ended = { seconds: number; body: string | null; saved: boolean };
export type Source = { from: string; href: string | null };
export type Look = "idle" | "calling" | "listening" | "you" | "thinking" | "speaking";
export type CallFor = { me: string; kids: { id: number; name: string }[]; child: number | null; test: boolean };
const WRONG: Record<string, string> = {
  busy: "Many people are calling now. Say it again in a moment.", balance: "Calls are finished for now. Please tell your institution.", "not-ready": "Calls are not ready here yet.", "no-record": "Your record was not found. Please ask the office.",
  limit: "The test helper has used up its limit. It works again when the limit resets.", code: "Enter the right test code, then call again.", "code-wait": "Too many wrong codes. Try again in 10 minutes.", "signed-out": "Please sign in again.", off: "Voice call was switched off.", "too-long": "That was too long. Say it in parts.",
};
const CODE = "ct-call-code", LANG = "ct-call-lang", LOG = "ct-call-log:";
const box = (k: string, v?: string | null): string | null => { try { if (v === undefined) return sessionStorage.getItem(k); if (v === null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, v); } catch { /* storage off */ } return null; };
const FRAMES = `registerProcessor("ct-call",class extends AudioWorkletProcessor{constructor(){super();this.b=[];this.n=0}process(i){const c=i[0][0];if(c){this.b.push(c.slice());this.n+=c.length;if(this.n>=sampleRate*.03){const o=new Float32Array(this.n);let p=0;for(const x of this.b){o.set(x,p);p+=x.length}this.port.postMessage(o);this.b=[];this.n=0}}return true}})`;

/** The microphone's sound as 16 kHz, 16-bit, in base64. */
function pack(parts: Float32Array[], rate: number): string {
  const all = new Float32Array(parts.reduce((a, x) => a + x.length, 0)); let q = 0;
  for (const x of parts) { all.set(x, q); q += x.length; }
  const k = rate / 16000, n = Math.floor(all.length / k), o = new Int16Array(n);
  for (let i = 0; i < n; i++) { let sum = 0, c = 0; for (let j = Math.floor(i * k); j < Math.floor((i + 1) * k); j++) { sum += all[j]; c++; } o[i] = Math.max(-1, Math.min(1, c ? sum / c : 0)) * 32767; }
  const b = new Uint8Array(o.buffer); let t = "";
  for (let i = 0; i < b.length; i += 8192) t += String.fromCharCode(...b.subarray(i, i + 8192));
  return btoa(t);
}

type Live = { ac: AudioContext; out: GainNode; mic: MediaStream; queue: AudioBuffer[]; src: AudioBufferSourceNode | null; ask: AbortController | null; over: boolean; muted: boolean; lang: string; n: number; /** being spoken, not yet in the log */ half: string; kid: number | null; code: string; awake: { release: () => Promise<void> } | null };

/** The call itself, without any look: the corner card (computer) and the full screen (phone) are drawn from it. */
export function useCall({ me, kids, child, test }: CallFor) {
  const [lang, setLangNow] = useState<"hi" | "en">("hi"), [kid, setKid] = useState(child ?? kids[0]?.id ?? null), [look, setLook] = useState<Look>("idle"), [note, setNote] = useState(""), [code, setCode] = useState(""), [known, setKnown] = useState(false);
  const [source, setSource] = useState<Source | null>(null), [since, setSince] = useState<number | null>(null), [muted, setMuted] = useState(false), [silent, setSilent] = useState(false);
  const [ended, setEnded] = useState<Ended | null>(null), [past, setPast] = useState<Past[]>([]);
  const live = useRef<Live | null>(null), log = useRef<Line[]>([]), face = useRef<HTMLSpanElement>(null);
  const on = look !== "idle", place = `${LOG}${me}:${kid ?? 0}`;
  useEffect(() => { const t = setTimeout(() => {
    const c = box(CODE), l = box(LANG); if (c) setCode(c); if (l === "hi" || l === "en") { setLangNow(l); setKnown(true); }
    try { for (const k of Object.keys(sessionStorage)) if (k.startsWith(LOG) && !k.startsWith(`${LOG}${me}:`)) sessionStorage.removeItem(k); } catch { /* storage off */ }
  }, 0); return () => clearTimeout(t); }, [me]);

  const keep = (v: Live, lines: Line[]) => { log.current = lines.slice(-80).map((l) => (l.n ? l : { ...l, n: v.n })); if (!v.over) box(place, JSON.stringify(log.current)); };
  const hush = (v: Live) => { v.queue = []; if (v.src) { v.src.onended = null; try { v.src.stop(); } catch { /* not started */ } v.src = null; } };
  const after = async (o: { child: number | null; list?: true; forget?: number; lang?: string; seconds?: number; code?: string; log?: Line[] }) => {
    const r = await fetch("/api/call/end", { method: "POST", keepalive: true, headers: { "x-call": "1", "content-type": "application/json" }, body: JSON.stringify(o) }).catch(() => null);
    const a = (r?.ok ? await r.json().catch(() => null) : null) as { body?: string; saved?: boolean; past?: Past[] } | null;
    if (a?.past) setPast(a.past); return a;
  };
  const lookBack = () => void after({ child: kid, list: true });
  const forget = (id: number) => { setPast((p) => p.filter((x) => x.id !== id)); void after({ child: kid, forget: id }); };
  const sum = useRef(after); useEffect(() => { sum.current = after; });
  const hangUp = useCallback((why = "") => {
    const v = live.current; live.current = null;
    if (v) { v.over = true; v.ask?.abort(); hush(v); v.mic.getTracks().forEach((t) => t.stop()); void v.awake?.release().catch(() => {}); void v.ac.close().catch(() => {});
      const mine = [...log.current.filter((l) => l.n === v.n), ...(v.half.trim() ? [{ me: false, text: v.half.trim() }] : [])], seconds = Math.round((Date.now() - v.n) / 1000);
      if (v.n && mine.some((l) => l.me)) { // nothing was asked: nothing to sum up
        const now = { seconds, body: null, saved: false }; setEnded(now);
        void sum.current({ child: v.kid, lang: v.lang, seconds, code: v.code, log: mine.map((l) => ({ me: l.me, text: l.text.slice(0, 400) })) }).then((a) => setEnded((e) => (e === now ? { seconds, body: a?.body || "", saved: !!a?.saved } : e)));
      } }
    setLook("idle"); setSince(null); setMuted(false); setSilent(false); setSource(null); setNote(why);
  }, []);
  useEffect(() => () => hangUp(), [hangUp]);
  const setChild = (k: number) => { setKid(k); setPast([]); setEnded(null); void after({ child: k, list: true }); };
  const setLang = (l: "hi" | "en") => { setLangNow(l); setKnown(true); box(LANG, l); if (live.current) live.current.lang = l; };
  const mute = () => { const v = live.current; if (!v) return; v.muted = !v.muted; v.mic.getTracks().forEach((t) => { t.enabled = !v.muted; }); setMuted(v.muted); };
  const quiet = () => { const v = live.current; if (!v) return; const to = v.out.gain.value > 0 ? 0 : 1; v.out.gain.value = to; setSilent(!to); };

  const play = (v: Live) => {
    if (v.over || v.src) return;
    const next = v.queue.shift();
    if (!next) { if (!v.ask) setLook("listening"); return; }
    const src = v.ac.createBufferSource(); src.buffer = next; src.connect(v.out); v.src = src;
    src.onended = () => { v.src = null; setTimeout(() => play(v), 170); };
    src.start(); setLook("speaking");
  };
  const sound = (v: Live, b64: string) => {
    const r = atob(b64), n = r.length >> 1; if (!n) return;
    const a = v.ac.createBuffer(1, n, 24000), f = a.getChannelData(0);
    for (let i = 0; i < n; i++) { let x = r.charCodeAt(2 * i) | (r.charCodeAt(2 * i + 1) << 8); if (x > 32767) x -= 65536; f[i] = x / 32768; }
    v.queue.push(a); play(v);
  };
  const turn = async (v: Live, what: { hello?: true; audio?: string }, how: { kid: number | null; code: string }) => {
    v.ask?.abort(); const me = (v.ask = new AbortController());
    if (!what.hello) setLook("thinking"); setNote("");
    let half = "", shown = false; // spoken so far: kept if the person speaks over it, so the helper remembers where it was
    const wrong = (e: string) => { if (e === "code" || e === "code-wait") { box(CODE, null); setCode(""); } if (["code", "code-wait", "signed-out", "off", "not-ready", "balance", "no-record", "limit"].includes(e)) hangUp(WRONG[e]); else setNote(WRONG[e] ?? "That did not work. Say it again."); };
    try {
      const r = await fetch("/api/call", { method: "POST", signal: me.signal, headers: { "x-call": "1", "content-type": "application/json" },
        body: JSON.stringify({ ...what, lang: v.lang, child: how.kid, code: how.code, log: log.current.slice(-16).map((l) => ({ me: l.me, text: l.text })) }) });
      if (!r.ok || !r.body) { wrong(((await r.json().catch(() => null)) as { error?: string } | null)?.error ?? ""); return; }
      const rd = r.body.getReader(), dec = new TextDecoder(); let s = "";
      for (;;) {
        const { done, value } = await rd.read(); if (done) break;
        s += dec.decode(value, { stream: true });
        for (let i = s.indexOf("\n"); i >= 0; i = s.indexOf("\n")) {
          const m = JSON.parse(s.slice(0, i)) as { heard?: string; show?: string; from?: string; open?: number; at?: string; part?: string; sound?: string; error?: string}; s = s.slice(i + 1);
          if (v.over || me.signal.aborted) return;
          if (m.heard) keep(v, [...log.current, { me: true, text: m.heard }]);
          if (m.part && !shown) { half += `${m.part} `; v.half = half; }
          if (m.show) { half = v.half = ""; shown = true; if (!what.hello) { keep(v, [...log.current, { me: false, text: m.show }]); setSource(m.from ? { from: m.from, href: m.open ? `/dashboard/call/source?id=${m.open}&at=${encodeURIComponent(m.at ?? "")}` : null } : null); } }
          if (m.sound) sound(v, m.sound);
          if (m.error) wrong(m.error);
        }
      }
    } catch (e) { if ((e as Error).name !== "AbortError" && !v.over) setNote("The line dropped. Say it again."); }
    finally { if (v.ask === me) v.half = ""; if (half && !v.over) { const mine = { me: false, text: half.trim() }, last = log.current.findLastIndex((l) => l.me); keep(v, me.signal.aborted && last === log.current.length - 1 && v.ask && v.ask !== me ? [...log.current.slice(0, last), mine, ...log.current.slice(last)] : [...log.current, mine]); }
      if (v.ask === me) { v.ask = null; if (!v.over && !v.src && !v.queue.length) setLook("listening"); } }
  };

  const call = async () => {
    if (test && !/^\d{8}$/.test(code.trim())) { setNote("Enter the 8-digit test code."); return; }
    setLook("calling"); setEnded(null); setNote(""); setSource(null); box(LANG, lang); setKnown(true);
    try { const old = JSON.parse(box(place) ?? "[]") as Line[]; log.current = Array.isArray(old) ? old : []; } catch { log.current = []; }
    let mic: MediaStream;
    try { mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); } catch { setLook("idle"); setNote("Please allow the microphone, then call again."); return; }
    const ac = new AudioContext(), out = ac.createGain(); out.connect(ac.destination);
    const v: Live = { ac, out, mic, queue: [], src: null, ask: null, over: false, muted: false, lang, n: 0, half: "", kid, code: code.trim(), awake: null }, how = { kid, code: code.trim() };
    if (test) box(CODE, how.code);
    live.current = v;
    try {
      await ac.resume(); const url = URL.createObjectURL(new Blob([FRAMES], { type: "text/javascript" })); await ac.audioWorklet.addModule(url); URL.revokeObjectURL(url);
    } catch { hangUp("This browser cannot make calls. Try the latest Chrome."); return; }
    if (v.over) return;
    v.n = Date.now(); setSince(v.n); void navigator.wakeLock?.request("screen").then((w) => { if (v.over) void w.release(); else v.awake = w; }).catch(() => {}); // the phone's screen stays on
    const node = new AudioWorkletNode(ac, "ct-call"); ac.createMediaStreamSource(mic).connect(node);
    let floor = 0.006, pre: Float32Array[] = [], heard: Float32Array[] | null = null, loud = 0, quiet = 0, level = 0, idle = 0;
    node.port.onmessage = (e: MessageEvent<Float32Array>) => {
      if (v.over) return;
      const c = e.data, ms = (c.length / ac.sampleRate) * 1000; let p = 0; for (const x of c) p += x * x;
      const l = Math.sqrt(p / c.length), need = Math.max(floor * 3, v.src ? 0.03 : 0.012);
      level = level * 0.7 + l * 0.3; if (face.current) face.current.style.transform = `scale(${1 + Math.min(0.14, level * 2)})`;
      if (!heard) {
        if (l < need) floor = floor * 0.97 + l * 0.03;
        pre.push(c); if (pre.length > 14) pre.shift();
        loud = l > need ? loud + ms : Math.max(0, loud - ms * 0.5);
        idle = v.src || v.ask ? 0 : idle + ms; if (idle > (v.muted ? 600_000 : 90_000)) { hangUp("The call ended because nobody was speaking."); return; }
        if (loud > (v.src ? 240 : 130)) { heard = pre; pre = []; quiet = 0; idle = 0; hush(v); v.ask?.abort(); setLook("you"); }
      } else {
        heard.push(c); quiet = l > need * 0.7 ? 0 : quiet + ms;
        if (quiet > 750 || heard.length * ms > 25_000) { const audio = pack(heard, ac.sampleRate); heard = null; loud = 0; void turn(v, { audio }, how); }
      }
    };
    void turn(v, { hello: true }, how);
  };
  /** nothing to ask first: pressing the phone starts the call at once */
  const straight = known && kids.length < 2 && (!test || /^\d{8}$/.test(code));
  return { look, on, note, setNote, lang, setLang, kid, setKid: setChild, kids, code, setCode, test, source, since, muted, silent, mute, quiet, call, hangUp, straight, face, ended, setEnded, past, lookBack, forget };
}
export type Call = ReturnType<typeof useCall>;
