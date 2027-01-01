"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { humanEar } from "./human";

// A live call with the helper: it listens, waits for a pause, answers aloud, and stops when the person speaks. A noise only makes it pause: what it was
// saying or thinking is dropped only once real words were heard, and it does not listen to its own voice coming out of the speaker. No sound is kept. What was said stays
// in this browser tab only, and is forgotten when the tab closes or someone else signs in; a short summary of each call is saved for the caller alone.
export type Line = { me: boolean; text: string; /** which call it was said in */ n?: number };
export type Past = { id: number; on: string; seconds: number; body: string };
/** The call that has just ended; body is null while its summary is being written. */
export type Ended = { seconds: number; body: string | null; saved: boolean };
export type Source = { from: string; href: string | null };
export const NOT_THROUGH = "Couldn't connect your call. Please try again.";
/** The ringing the caller hears until the other side picks up: two short rings, then a pause. Gives back how to stop it. */
export function ringing(ac: AudioContext, out: AudioNode): () => void {
  const g = ac.createGain(), tones = [400, 450].map((f) => { const o = ac.createOscillator(); o.frequency.value = f; o.connect(g); o.start(); return o; }); g.gain.value = 0; g.connect(out);
  const from = ac.currentTime + 0.05;
  for (let t = 0; t < 32; t += 3) for (const at of [from + t, from + t + 0.6]) { g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(0.05, at + 0.03); g.gain.setValueAtTime(0.05, at + 0.37); g.gain.linearRampToValueAtTime(0, at + 0.4); }
  return () => { try { g.gain.cancelScheduledValues(0); g.gain.setTargetAtTime(0, ac.currentTime, 0.02); tones.forEach((o) => o.stop(ac.currentTime + 0.15)); } catch { /* already stopped */ } };
}
export type Look = "idle" | "calling" | "listening" | "you" | "thinking" | "speaking";
export type CallFor = { me: string; kids: { id: number; name: string }[]; child: number | null };
export const WRONG: Record<string, string> = {
  busy: "Many people are calling now. Say it again in a moment.", balance: "You've used all your calls for now. Please tell your institution.", "not-ready": "Calls aren't ready here yet", "no-record": "We couldn't find your details. Please ask your office.",
  limit: "The test helper has used up its limit. It works again when the limit resets.", "signed-out": "Please sign in again.", off: "Voice call was switched off.", testing: "A test is running now. Call again after it ends.", "too-long": "That was too long. Say it in parts.",
};
export const HEAR = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
export const LANG = "ct-call-lang", LOG = "ct-call-log:";
export const box = (k: string, v?: string | null): string | null => { try { if (v === undefined) return sessionStorage.getItem(k); if (v === null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, v); } catch { /* storage off */ } return null; };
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

type Said = { sound: AudioBuffer; text: string; more?: boolean };
/** Cut off in the middle: what had been said and what had not. And how it was said, next to how this person usually speaks. */
type Cut = { said: string; left: string };
type Manner = { ms: number; loud: number; usualLoud: number; usualPace: number };
type Live = { ac: AudioContext; out: GainNode; mic: MediaStream; queue: Said[]; src: AudioBufferSourceNode | null; now: Said | null; /** of this answer, what the person has heard so far */ told: string[]; /** how this person usually sounds in this call */ usual: { loud: number; pace: number; n: number }; /** someone may be speaking: wait before saying more */ held: boolean; /** what it said last, to know its own voice */ spoke: string; still: number; nudged: boolean; /** it has picked up: the first sound came */ up: boolean; /** what they said that is not answered aloud yet: if they go on speaking, both parts are one question */ part: { pcm: Float32Array[]; from: number | null; ms: number; cut?: Cut } | null; /** an answer nobody heard: it is not written down */ skip: AbortController | null; /** the next bits of the same sentence, lined up */ ahead: { said: Said; src: AudioBufferSourceNode }[]; /** the frame where the lined-up sound ends */ till: number; /** seconds kept in hand, more after the line was slow */ spare: number; /** joins the bits of a sentence without a step between them */ join: { last: number; from: number; to: number }; /** stops the ringing */ ring: () => void; /** ends the call after a minute on mute */ quietEnd?: ReturnType<typeof setTimeout>; node: AudioWorkletNode | null; from: MediaStreamAudioSourceNode | null; ask: AbortController | null; over: boolean; muted: boolean; lang: string; n: number; /** being spoken, not yet in the log */ half: string; kid: number | null; awake: { release: () => Promise<void> } | null };

/** The call itself, without any look: the corner card (computer) and the full screen (phone) are drawn from it. */
export function useCall({ me, kids, child }: CallFor) {
  const [kid, setKid] = useState(child ?? kids[0]?.id ?? null), [look, setLook] = useState<Look>("idle"), [note, setNote] = useState("");
  const [source, setSource] = useState<Source | null>(null), [since, setSince] = useState<number | null>(null), [muted, setMuted] = useState(false);
  const [ended, setEnded] = useState<Ended | null>(null), [past, setPast] = useState<Past[]>([]);
  const live = useRef<Live | null>(null), log = useRef<Line[]>([]), face = useRef<HTMLSpanElement>(null);
  const on = look !== "idle", place = `${LOG}${me}:${kid ?? 0}`;
  useEffect(() => { const t = setTimeout(() => {
    try { for (const k of Object.keys(sessionStorage)) if (k.startsWith(LOG) && !k.startsWith(`${LOG}${me}:`)) sessionStorage.removeItem(k); } catch { /* storage off */ }
  }, 0); return () => clearTimeout(t); }, [me]);

  const keep = (v: Live, lines: Line[]) => { log.current = lines.slice(-80).map((l) => (l.n ? l : { ...l, n: v.n })); if (!v.over) box(place, JSON.stringify(log.current)); };
  /** stops the sound; back: what was not heard yet waits to go on */
  const halt = (v: Live, back = false) => { const on = [v.now, ...v.ahead.map((a) => a.said)].filter((x): x is Said => !!x); for (const s of [v.src, ...v.ahead.map((a) => a.src)]) if (s) { s.onended = null; try { s.stop(); } catch { /* not started */ } } v.src = v.now = null; v.ahead = []; if (back) v.queue.unshift(...on.map((x, i) => (i ? x : { ...x, more: false }))); };
  /** softer while someone may be speaking, full again when it was only a noise */
  const soft = (v: Live, on: boolean) => { try { v.out.gain.setTargetAtTime(on ? 0.22 : 1, v.ac.currentTime, 0.04); } catch { /* the call is over */ } };
  const hush = (v: Live) => { v.queue = []; halt(v); soft(v, false); v.held = false; v.told = []; };
  /** it was only a noise: go on where it stopped */
  const goOn = (v: Live) => { if (v.over) return; v.held = false; soft(v, false); if (v.src) setLook("speaking"); else if (v.queue.length) play(v); else setLook(v.ask ? "thinking" : "listening"); };
  const after = async (o: { child: number | null; list?: true; forget?: number; lang?: string; seconds?: number; log?: Line[] }) => {
    const r = await fetch("/api/call/end", { method: "POST", keepalive: true, headers: { "x-call": "1", "content-type": "application/json" }, body: JSON.stringify(o) }).catch(() => null);
    const a = (r?.ok ? await r.json().catch(() => null) : null) as { body?: string; saved?: boolean; past?: Past[] } | null;
    if (a?.past) setPast(a.past); return a;
  };
  const lookBack = () => void after({ child: kid, list: true });
  const forget = (id: number) => { setPast((p) => p.filter((x) => x.id !== id)); void after({ child: kid, forget: id }); };
  const sum = useRef(after); useEffect(() => { sum.current = after; });
  const hangUp = useCallback((why = "") => {
    const v = live.current; live.current = null;
    if (v) { v.over = true; v.ring(); clearTimeout(v.quietEnd); v.ask?.abort(); hush(v); v.mic.getTracks().forEach((t) => t.stop()); void v.awake?.release().catch(() => {}); void v.ac.close().catch(() => {});
      const mine = [...log.current.filter((l) => l.n === v.n), ...(v.half.trim() ? [{ me: false, text: v.half.trim() }] : [])], seconds = Math.round((Date.now() - v.n) / 1000);
      if (v.n && mine.some((l) => l.me)) { // nothing was asked: nothing to sum up
        const now = { seconds, body: null, saved: false }; setEnded(now);
        void sum.current({ child: v.kid, lang: v.lang, seconds, log: mine.map((l) => ({ me: l.me, text: l.text.slice(0, 400) })) }).then((a) => setEnded((e) => (e === now ? { seconds, body: a?.body || "", saved: !!a?.saved } : e)));
      } }
    setLook("idle"); setSince(null); setMuted(false); setSource(null); setNote(why);
  }, []);
  useEffect(() => () => hangUp(), [hangUp]);
  const setChild = (k: number) => { setKid(k); setPast([]); setEnded(null); void after({ child: k, list: true }); };
  const mute = () => { const v = live.current; if (!v) return; v.muted = !v.muted; v.mic.getTracks().forEach((t) => { t.enabled = !v.muted; }); setMuted(v.muted);
    clearTimeout(v.quietEnd); if (v.muted) v.quietEnd = setTimeout(() => { if (live.current === v) hangUp(); }, 60_000); };
  /** The microphone of another device (null: the phone chooses). A phone sends the sound of a call to the device whose microphone is used. */
  const listenOn = useCallback(async (id: string | null): Promise<boolean> => {
    const v = live.current; if (!v?.node) return false;
    v.mic.getTracks().forEach((t) => { t.onended = null; t.stop(); }); v.from?.disconnect();
    const get = (d: string | null) => navigator.mediaDevices.getUserMedia({ audio: { ...HEAR, ...(d ? { deviceId: { exact: d } } : {}) } });
    const mic = await get(id).catch(() => (id ? get(null).catch(() => null) : null));
    if (!mic) { hangUp("The microphone stopped. Call again."); return false; }
    if (v.over || !v.node) { mic.getTracks().forEach((t) => t.stop()); return false; }
    v.mic = mic; mic.getTracks().forEach((t) => { t.enabled = !v.muted; t.onended = () => void listenOn(null); }); v.from = v.ac.createMediaStreamSource(mic); v.from.connect(v.node); void v.ac.resume().catch(() => {});
    return !id || mic.getAudioTracks()[0]?.getSettings().deviceId === id;
  }, [hangUp]);

  const node = (v: Live, s: Said, frame: number) => { const src = v.ac.createBufferSource(); src.buffer = s.sound; src.connect(v.out); src.start(frame / v.ac.sampleRate); v.till = frame + s.sound.length; return src; };
  const soon = (v: Live, wait: number) => Math.ceil((v.ac.currentTime + wait) * v.ac.sampleRate);
  /** everything of this sentence that is here is lined up at once: a busy phone or a slow line does not make a gap in it */
  const lineUp = (v: Live) => { while (v.src && v.queue[0]?.more) { const said = v.queue.shift()!; if (v.till < v.ac.currentTime * v.ac.sampleRate) { v.spare = Math.min(0.8, v.spare + 0.2); v.till = soon(v, v.spare); } v.ahead.push({ said, src: node(v, said, v.till) }); } };
  const begin = (v: Live, s: Said, src: AudioBufferSourceNode) => {
    v.src = src; v.now = s; if (s.text) v.part = null; if (s.text && v.told.at(-1) !== s.text) v.told.push(s.text); lineUp(v);
    src.onended = () => { v.src = null; v.now = null; v.still = Date.now(); const a = v.ahead.shift(); if (a) begin(v, a.said, a.src); else setTimeout(() => play(v), v.queue[0]?.more ? 0 : 170); };
  };
  const play = (v: Live) => {
    if (v.over || v.src || v.held) return;
    const next = v.queue.shift();
    if (!next) { if (!v.ask) setLook("listening"); return; }
    if (next.more) v.spare = Math.min(0.8, v.spare + 0.2); // the line was slower than the voice: keep more in hand from now on
    begin(v, next, node(v, next, soon(v, v.spare)));
    setLook("speaking");
  };
  const sound = (v: Live, b64: string, text: string, more?: boolean) => {
    const r = atob(b64), n = r.length >> 1; if (!n) return;
    const x = new Float32Array(n + 1), k = 24000 / v.ac.sampleRate; if (!more) v.join = { last: 0, from: 0, to: 0 };
    x[0] = v.join.last; for (let i = 0; i < n; i++) { let y = r.charCodeAt(2 * i) | (r.charCodeAt(2 * i + 1) << 8); if (y > 32767) y -= 65536; x[i + 1] = y / 32768; }
    // made at the sound card's own rate and carried on from the bit before, so two bits meet without a click
    const { from, to } = v.join, end = Math.floor((from + n - 1) / k), len = end - to + 1; if (len < 1) return;
    const a = v.ac.createBuffer(1, len, v.ac.sampleRate), f = a.getChannelData(0);
    for (let i = 0; i < len; i++) { const q = (to + i) * k - from + 1, w = Math.floor(q), z = q - w; f[i] = x[w] * (1 - z) + (x[w + 1] ?? x[w]) * z; }
    v.join = { last: x[n], from: from + n, to: end + 1 };
    v.queue.push({ sound: a, text, more }); play(v); lineUp(v);
  };
  /** the call connects: from now on time runs and it listens */
  const pickUp = (v: Live) => { if (v.over || v.up) return; v.up = true; v.ring(); v.n = Date.now(); setSince(v.n); };
  const post = (what: object, v: { lang: string }, child: number | null, signal: AbortSignal, upTo?: number) => fetch("/api/call", { method: "POST", signal, headers: { "x-call": "1", "content-type": "application/json" },
    body: JSON.stringify({ ...what, lang: v.lang, child, log: log.current.slice(0, upTo).slice(-16).map((l) => ({ me: l.me, text: l.text })) }) });
  const turn = async (v: Live, what: { hello?: true; nudge?: true; audio?: string; /** the sound holds the part before the pause too */ again?: boolean; /** began while the helper was speaking */ over?: boolean; cut?: Cut; manner?: Manner }, how: { kid: number | null; /** the greeting, asked for while the microphone was being opened */ first?: { answer: Promise<Response>; stop: AbortController } }) => {
    const me = what.hello && how.first ? how.first.stop : new AbortController();
    const mine = () => { if (v.ask && v.ask !== me) v.ask.abort(); hush(v); v.ask = me; }; // real words: this is the one to answer now
    if (!what.audio) mine(); if (!what.hello) { if (!v.queue.length) setLook("thinking"); setNote(""); }
    let half = "", shown = false, piece = ""; // spoken so far: kept if the person speaks over it, so the helper remembers where it was
    const wrong = (e: string) => { if (!v.up) { hangUp(WRONG[e] ?? NOT_THROUGH); return; } if (v.ask !== me) goOn(v); if (v.ask && v.ask !== me) return; if (["signed-out", "off", "not-ready", "balance", "no-record", "limit"].includes(e)) hangUp(WRONG[e]); else setNote(WRONG[e] ?? "That did not work. Say it again."); };
    try {
      const r = await (what.hello && how.first ? how.first.answer : post({ ...what, ...(what.over ? { spoke: v.spoke.slice(-500) } : {}) }, v, how.kid, me.signal, what.again ? v.part?.from ?? undefined : undefined));
      if (!r.ok || !r.body) { wrong(((await r.json().catch(() => null)) as { error?: string } | null)?.error ?? ""); return; }
      const rd = r.body.getReader(), dec = new TextDecoder(); let s = "";
      for (;;) {
        const { done, value } = await rd.read(); if (done) break;
        s += dec.decode(value, { stream: true });
        for (let i = s.indexOf("\n"); i >= 0; i = s.indexOf("\n")) {
          const m = JSON.parse(s.slice(0, i)) as { heard?: string; /** heard in: hi or en */ lang?: string; show?: string; from?: string; open?: number; at?: string; part?: string; sound?: string; /** goes straight on from the sound before */ more?: boolean; nothing?: boolean; error?: string }; s = s.slice(i + 1);
          if (v.over || me.signal.aborted) return;
          if (m.nothing) { if (v.part?.from === null) v.part = null; goOn(v); return; }
          if (m.heard && what.manner) { const u = v.usual, k = 1 / Math.min(6, ++u.n); u.loud += (what.manner.loud - u.loud) * k; u.pace += (m.heard.length / Math.max(0.3, what.manner.ms / 1000) - u.pace) * k; }
          if (m.heard && what.again && v.part && v.part.from !== null) { v.skip = v.ask; log.current = log.current.slice(0, v.part.from); }
          if (m.heard && v.part) v.part.from = log.current.length;
          if (m.heard) { mine(); v.nudged = false; setLook("thinking"); }
          if (m.lang) { v.lang = m.lang; box(LANG, m.lang); }
          if (m.heard) keep(v, [...log.current, { me: true, text: m.heard }]);
          if (m.part) piece = m.part; if (m.part) v.spoke = `${v.spoke} ${m.part}`.slice(-600);
          if (m.part && !shown) { half += `${m.part} `; v.half = half; }
          if (m.show) { half = v.half = ""; shown = true; keep(v, [...log.current, { me: false, text: m.show }]); if (!what.hello) { setSource(m.from ? { from: m.from, href: m.open ? `/dashboard/call/source?id=${m.open}&at=${encodeURIComponent(m.at ?? "")}` : null } : null); } }
          if (m.sound) { pickUp(v); sound(v, m.sound, piece, m.more); }
          if (m.error) wrong(m.error);
        }
      }
      if (!v.up && !v.over) wrong(""); // it said nothing: not connected
    } catch (e) { if ((e as Error).name !== "AbortError" && !v.over) { if (!v.up) { hangUp(NOT_THROUGH); return; } goOn(v); setNote("The line dropped. Say it again."); } }
    finally { if (v.ask === me) v.half = ""; if (half && !v.over && v.skip !== me) { const mine = { me: false, text: half.trim() }, last = log.current.findLastIndex((l) => l.me); keep(v, me.signal.aborted && last === log.current.length - 1 && v.ask && v.ask !== me ? [...log.current.slice(0, last), mine, ...log.current.slice(last)] : [...log.current, mine]); }
      if (v.ask === me) { v.ask = null; if (!v.over && !v.src && !v.queue.length && !v.held) setLook("listening"); } }
  };

  const call = async () => {
    setLook("calling"); setEnded(null); setNote(""); setSource(null);
    try { const old = JSON.parse(box(place) ?? "[]") as Line[]; log.current = Array.isArray(old) ? old : []; } catch { log.current = []; }
    // like a phone ringing: the greeting is made ready while the microphone opens, and the call connects with its first sound
    const stop = new AbortController(), lang = box(LANG) === "en" ? "en" : "hi", first = { stop, answer: post({ hello: true }, { lang }, kid, stop.signal) }; first.answer.catch(() => {});
    let mic: MediaStream;
    try { mic = await navigator.mediaDevices.getUserMedia({ audio: HEAR }); } catch { stop.abort(); setLook("idle"); setNote("Allow the microphone and call again"); return; }
    const ac = new AudioContext(), out = ac.createGain(); out.connect(ac.destination);
    const v: Live = { ac, out, mic, queue: [], src: null, now: null, told: [], usual: { loud: 0, pace: 0, n: 0 }, held: false, spoke: "", still: 0, nudged: false, up: false, part: null, skip: null, ahead: [], till: 0, spare: 0.06, join: { last: 0, from: 0, to: 0 }, ring: ringing(ac, out), node: null, from: null, ask: null, over: false, muted: false, lang, n: 0, half: "", kid, awake: null }, how = { kid, first };
    live.current = v;
    try {
      await ac.resume(); const url = URL.createObjectURL(new Blob([FRAMES], { type: "text/javascript" })); await ac.audioWorklet.addModule(url); URL.revokeObjectURL(url);
    } catch { stop.abort(); hangUp("This browser can't make calls. Try the latest Chrome."); return; }
    if (v.over) { stop.abort(); return; }
    setTimeout(() => { if (!v.up && !v.over) { stop.abort(); hangUp(NOT_THROUGH); } }, 30_000); void navigator.wakeLock?.request("screen").then((w) => { if (v.over) void w.release(); else v.awake = w; }).catch(() => {}); // the phone's screen stays on
    const node = (v.node = new AudioWorkletNode(ac, "ct-call")); v.from = ac.createMediaStreamSource(mic); v.from.connect(node);
    mic.getTracks().forEach((t) => { t.onended = () => void listenOn(null); });
    let floor = 0.006, pre: Float32Array[] = [], heard: Float32Array[] | null = null, loud = 0, quiet = 0, level = 0, idle = 0, voiced = 0, human = 0, over = false, sum = 0, cut: Cut | undefined; const last: number[] = [], isVoice = humanEar(ac.sampleRate);
    node.port.onmessage = (e: MessageEvent<Float32Array>) => {
      if (v.over || !v.up) return;
      const c = e.data, ms = (c.length / ac.sampleRate) * 1000; let p = 0; for (const x of c) p += x * x;
      const l = Math.sqrt(p / c.length), need = Math.min(0.06, Math.max(floor * 3, v.src ? 0.035 : 0.012));
      last.push(l); if (last.length > 90) last.shift(); if (last.length % 10 === 0) floor = Math.max(0.002, [...last].sort((a, b) => a - b)[Math.floor(last.length * 0.15)]); // the room itself
      const voice = isVoice(c);
      level = level * 0.7 + l * 0.3; if (face.current) face.current.style.transform = `scale(${1 + Math.min(0.14, level * 2)})`;
      if (!heard) {
        pre.push(c); if (pre.length > 14) pre.shift();
        loud = l > need ? loud + ms : Math.max(0, loud - ms * 0.5); human = loud ? (l > need && voice ? human + ms : human) : 0;
        idle = v.src || v.ask || v.queue.length ? 0 : idle + ms; if (idle > 12_000 && !v.nudged && !v.muted) { v.nudged = true; void turn(v, { nudge: true }, how); return; } if (idle > 90_000) { hangUp("The call ended because nobody was speaking."); return; }
        if (loud > (v.src ? 270 : 130) && human > (v.src ? 150 : 80)) { // loud enough, long enough, and a human voice
          over = !!v.src || Date.now() - v.still < 600; heard = pre; pre = []; quiet = 0; idle = 0; voiced = loud; sum = l * loud; v.held = true;
          cut = v.src || v.queue.length ? { said: v.told.join(" ").slice(-400), left: [...new Set(v.queue.map((q) => q.text))].filter((t) => !v.told.includes(t)).join(" ").slice(0, 400) } : undefined;
          soft(v, true); setLook("you"); // lower its voice first: a cough or a fan must not break its sentence
        }
      } else {
        heard.push(c); if (l > need) { voiced += ms; if (voice) human += ms; sum += l * ms; } if (v.src && voiced > 560 && human > 300) halt(v, true); quiet = l > need * 0.7 ? 0 : quiet + ms;
        if (quiet > 650 || heard.length * ms > 25_000) { const ok = voiced > 190 && human > 120, again = ok && !!v.part && (v.part.pcm.length + heard.length) * ms < 25_000, all = again ? [...v.part!.pcm, ...heard] : heard, audio = ok ? pack(all, ac.sampleRate) : ""; if (ok) v.part = { pcm: all, from: again ? v.part!.from : null, ms: voiced + (again ? v.part!.ms : 0), cut: again ? v.part!.cut : cut }; heard = null; loud = 0; human = 0; if (audio) void turn(v, { audio, again, over, cut: v.part!.cut, manner: { ms: Math.round(v.part!.ms), loud: sum / voiced, usualLoud: v.usual.n > 1 ? v.usual.loud : 0, usualPace: v.usual.n > 1 ? v.usual.pace : 0 } }, how); else goOn(v); }
      }
    };
    void turn(v, { hello: true }, how);
  };
  /** nothing to ask first: pressing the phone starts the call at once */
  const straight = kids.length < 2;
  return { look, on, note, setNote, kid, setKid: setChild, kids, source, since, muted, mute, listenOn, call, hangUp, straight, face, ended, setEnded, past, lookBack, forget };
}
export type Call = ReturnType<typeof useCall>;
