"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { ShellIcon } from "@/ui/shell-icons";

// A live call with the helper: it listens, waits for a pause, answers aloud, and stops the moment the person speaks. No sound is kept.
type Line = { me: boolean; text: string; from?: string; took?: string; open?: number; at?: string };
type Look = "idle" | "calling" | "listening" | "you" | "thinking" | "speaking";
const WORD: Record<Look, string> = { idle: "Use earphones for the best call", calling: "Calling", listening: "Listening", you: "Listening to you", thinking: "Thinking", speaking: "Speaking" };
const WRONG: Record<string, string> = {
  busy: "Many people are calling now. Say it again in a moment.", balance: "Calls are finished for now. Please tell your institution.", "not-ready": "Calls are not ready here yet.", "no-record": "Your record was not found. Please ask the office.",
  limit: "The test helper has used up its limit. It works again when the limit resets.", code: "Enter the right test code, then call again.", "code-wait": "Too many wrong codes. Try again in 10 minutes.", "signed-out": "Please sign in again.", off: "Voice call was switched off.", "too-long": "That was too long. Say it in parts.",
};
const CODE = "ct-call-code";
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

type Live = { ac: AudioContext; mic: MediaStream; queue: AudioBuffer[]; src: AudioBufferSourceNode | null; ask: AbortController | null; over: boolean };

export function CallScreen({ kids, child, test }: { kids: { id: number; name: string }[]; child: number | null; test: boolean }) {
  const [lang, setLang] = useState<"hi" | "en">("hi"), [kid, setKid] = useState(child), [look, setLook] = useState<Look>("idle"), [note, setNote] = useState(""), [lines, setLines] = useState<Line[]>([]), [typed, setTyped] = useState(""), [code, setCode] = useState("");
  const live = useRef<Live | null>(null), log = useRef<Line[]>([]), ball = useRef<HTMLSpanElement>(null), end = useRef<HTMLDivElement>(null);
  const on = look !== "idle";
  useEffect(() => { const t = setTimeout(() => { try { setCode(sessionStorage.getItem(CODE) ?? ""); } catch { /* storage off */ } }, 0); return () => clearTimeout(t); }, []);
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }); }, [lines]);

  const put = (l: Line) => { log.current = [...log.current, l]; setLines(log.current); };
  const hush = (v: Live) => { v.queue = []; if (v.src) { v.src.onended = null; try { v.src.stop(); } catch { /* not started */ } v.src = null; } };
  const hangUp = useCallback((why = "") => {
    const v = live.current; live.current = null;
    if (v) { v.over = true; v.ask?.abort(); hush(v); v.mic.getTracks().forEach((t) => t.stop()); void v.ac.close().catch(() => {}); }
    setLook("idle"); setNote(why);
  }, []);
  useEffect(() => () => hangUp(), [hangUp]);

  const play = (v: Live) => {
    if (v.over || v.src) return;
    const next = v.queue.shift();
    if (!next) { if (!v.ask) setLook("listening"); return; }
    const src = v.ac.createBufferSource(); src.buffer = next; src.connect(v.ac.destination); v.src = src;
    src.onended = () => { v.src = null; setTimeout(() => play(v), 170); };
    src.start(); setLook("speaking");
  };
  const sound = (v: Live, b64: string) => {
    const r = atob(b64), n = r.length >> 1; if (!n) return;
    const a = v.ac.createBuffer(1, n, 24000), f = a.getChannelData(0);
    for (let i = 0; i < n; i++) { let x = r.charCodeAt(2 * i) | (r.charCodeAt(2 * i + 1) << 8); if (x > 32767) x -= 65536; f[i] = x / 32768; }
    v.queue.push(a); play(v);
  };
  const turn = async (v: Live, what: { hello?: true; audio?: string; text?: string }, how: { lang: string; kid: number | null; code: string }) => {
    v.ask?.abort(); const me = (v.ask = new AbortController());
    if (!what.hello) setLook("thinking"); setNote("");
    let half = "", shown = false; // spoken so far: kept if the person speaks over it, so the helper remembers where it was
    const wrong = (e: string) => { if (e === "code" || e === "code-wait") { try { sessionStorage.removeItem(CODE); } catch { /* storage off */ } setCode(""); } if (["code", "code-wait", "signed-out", "off", "not-ready", "balance", "no-record", "limit"].includes(e)) hangUp(WRONG[e]); else setNote(WRONG[e] ?? "That did not work. Say it again."); };
    try {
      const r = await fetch("/api/call", { method: "POST", signal: me.signal, headers: { "x-call": "1", "content-type": "application/json" },
        body: JSON.stringify({ ...what, lang: how.lang, child: how.kid, code: how.code, log: log.current.slice(-10).map((l) => ({ me: l.me, text: l.text })) }) });
      if (!r.ok || !r.body) { wrong(((await r.json().catch(() => null)) as { error?: string } | null)?.error ?? ""); return; }
      const rd = r.body.getReader(), dec = new TextDecoder(); let s = "";
      for (;;) {
        const { done, value } = await rd.read(); if (done) break;
        s += dec.decode(value, { stream: true });
        for (let i = s.indexOf("\n"); i >= 0; i = s.indexOf("\n")) {
          const m = JSON.parse(s.slice(0, i)) as { heard?: string; show?: string; from?: string; open?: number; at?: string; part?: string; sound?: string; error?: string; times?: { heard: number; thought: number } }; s = s.slice(i + 1);
          if (v.over || me.signal.aborted) return;
          if (m.heard) put({ me: true, text: m.heard });
          if (m.part && !shown) half += `${m.part} `;
          if (m.show) { half = ""; shown = true; put({ me: false, text: m.show, from: m.from, open: m.open, at: m.at }); }
          if (m.sound) sound(v, m.sound);
          if (m.error) wrong(m.error);
          if (m.times && test) { const last = log.current.length - 1; log.current = log.current.map((l, n) => (n === last ? { ...l, took: `Heard in ${(m.times!.heard / 1000).toFixed(1)} s, started answering in ${(m.times!.thought / 1000).toFixed(1)} s` } : l)); setLines(log.current); }
        }
      }
    } catch (e) { if ((e as Error).name !== "AbortError" && !v.over) setNote("The line dropped. Say it again."); }
    finally { if (half && !v.over) { const mine = { me: false, text: half.trim() }, last = log.current.findLastIndex((l) => l.me); log.current = me.signal.aborted && last === log.current.length - 1 && v.ask && v.ask !== me ? [...log.current.slice(0, last), mine, ...log.current.slice(last)] : [...log.current, mine]; setLines(log.current); }
      if (v.ask === me) { v.ask = null; if (!v.over && !v.src && !v.queue.length) setLook("listening"); } }
  };

  const call = async () => {
    if (test && !/^\d{8}$/.test(code.trim())) { setNote("Enter the 8-digit test code first."); return; }
    setLook("calling"); setNote(""); log.current = []; setLines([]);
    let mic: MediaStream;
    try { mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); } catch { setLook("idle"); setNote("Please allow the microphone, then call again."); return; }
    const ac = new AudioContext(), v: Live = { ac, mic, queue: [], src: null, ask: null, over: false }, how = { lang, kid, code: code.trim() };
    if (test) try { sessionStorage.setItem(CODE, how.code); } catch { /* storage off */ }
    live.current = v;
    try {
      await ac.resume(); const url = URL.createObjectURL(new Blob([FRAMES], { type: "text/javascript" })); await ac.audioWorklet.addModule(url); URL.revokeObjectURL(url);
    } catch { hangUp("This browser cannot make calls. Try the latest Chrome."); return; }
    if (v.over) return;
    const node = new AudioWorkletNode(ac, "ct-call"); ac.createMediaStreamSource(mic).connect(node);
    let floor = 0.006, pre: Float32Array[] = [], heard: Float32Array[] | null = null, loud = 0, quiet = 0, level = 0, idle = 0;
    node.port.onmessage = (e: MessageEvent<Float32Array>) => {
      if (v.over) return;
      const c = e.data, ms = (c.length / ac.sampleRate) * 1000; let p = 0; for (const x of c) p += x * x;
      const l = Math.sqrt(p / c.length), need = Math.max(floor * 3, v.src ? 0.03 : 0.012);
      level = level * 0.7 + l * 0.3; if (ball.current) ball.current.style.transform = `scale(${1 + Math.min(0.25, level * 3)})`;
      if (!heard) {
        if (l < need) floor = floor * 0.97 + l * 0.03;
        pre.push(c); if (pre.length > 14) pre.shift();
        loud = l > need ? loud + ms : Math.max(0, loud - ms * 0.5);
        idle = v.src || v.ask ? 0 : idle + ms; if (idle > 90_000) { hangUp("The call ended because nobody was speaking."); return; }
        if (loud > (v.src ? 240 : 130)) { heard = pre; pre = []; quiet = 0; idle = 0; hush(v); v.ask?.abort(); setLook("you"); }
      } else {
        heard.push(c); quiet = l > need * 0.7 ? 0 : quiet + ms;
        if (quiet > 750 || heard.length * ms > 25_000) { const audio = pack(heard, ac.sampleRate); heard = null; loud = 0; void turn(v, { audio }, how); }
      }
    };
    void turn(v, { hello: true }, how);
  };
  const send = (e: React.FormEvent) => { e.preventDefault(); const v = live.current, text = typed.trim(); if (!v || !text) return; hush(v); setTyped(""); void turn(v, { text }, { lang, kid, code: code.trim() }); };

  const pick = (yes: boolean) => `min-h-10 rounded-[8px] px-4 text-[14px] disabled:opacity-60 ${yes ? "bg-[#1b1b1d] text-white" : "bg-[#f1f2f4] text-[var(--ct-ink)]"}`;
  const tone = look === "speaking" ? "bg-[#c8102e] text-white" : look === "you" ? "bg-[#1b1b1d] text-white" : "bg-[#e6e8ec] text-[var(--ct-ink)]";
  return (
    <section className="ct-call mx-auto flex min-h-[calc(100dvh-140px)] w-full max-w-[560px] flex-col items-center justify-center text-center">
      {kids.length > 1 && <div className="mb-3 flex flex-wrap justify-center gap-2" role="group" aria-label="About">{kids.map((k) => <button key={k.id} type="button" disabled={on} aria-pressed={kid === k.id} onClick={() => setKid(k.id)} className={pick(kid === k.id)}>{k.name}</button>)}</div>}
      <div className="flex gap-2" role="group" aria-label="Language">{([["hi", "Hinglish"], ["en", "English"]] as const).map(([k, n]) => <button key={k} type="button" disabled={on} aria-pressed={lang === k} onClick={() => setLang(k)} className={pick(lang === k)}>{n}</button>)}</div>
      <span ref={ball} aria-hidden className={`my-7 flex h-32 w-32 items-center justify-center rounded-full motion-reduce:!transform-none ${tone}`}><ShellIcon name="phone" size={40} /></span>
      <p role="status" className="min-h-6 text-[15px]">{note || WORD[look]}</p>
      {test && !on && <input type="password" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 8))} inputMode="numeric" autoComplete="off" aria-label="Test code" placeholder="Test code" className="mt-3 h-12 w-48 rounded-[8px] bg-[#f1f2f4] text-center text-[17px]" />}
      <button type="button" onClick={() => (on ? hangUp("Call ended") : void call())} className={`mt-4 min-h-12 rounded-[8px] px-10 text-[16px] text-white ${on ? "bg-[#1b1b1d]" : "bg-[#c8102e]"}`}>{on ? "End call" : "Call"}</button>
      {lines.length > 0 && (
        <div className="mt-6 max-h-[36dvh] w-full space-y-2 overflow-y-auto text-left" aria-label="What was said">
          {lines.map((l, i) => <p key={i} className={`rounded-[8px] px-4 py-2.5 text-[15px] ${l.me ? "bg-[#f1f2f4]" : "border border-[var(--ct-line)] bg-white"}`}>{l.text}{l.from && <span className="mt-1 block text-[13px] text-[var(--ct-muted)]">{l.open ? <a href={`/dashboard/call/source?id=${l.open}&at=${encodeURIComponent(l.at ?? "")}`} target="_blank" rel="noopener" className="text-[var(--ct-ink)] underline underline-offset-2">{l.from}</a> : l.from}</span>}{l.took && <span className="mt-1 block text-[13px] text-[var(--ct-muted)]">{l.took}</span>}</p>)}
          <div ref={end} />
        </div>
      )}
      {on && <form onSubmit={send} className="mt-3 w-full"><input value={typed} onChange={(e) => setTyped(e.target.value)} maxLength={400} aria-label="Type instead" placeholder="Or type, then press Enter" className="h-12 w-full rounded-[8px] bg-[#f1f2f4] px-4 text-[16px]" /></form>}
    </section>
  );
}
