// Twin Agent's own ears (31 Dec 2026): the microphone through our own listener, the one of the voice call. Works in every browser, also where
// the browser has no speech to text (Brave), and understands Hinglish. Only a human voice counts. The sound is not kept.
import { humanEar } from "@/components/call/human";
import type { Heard } from "./voice";

const FRAMES = `registerProcessor("twd-ear",class extends AudioWorkletProcessor{constructor(){super();this.b=[];this.n=0}process(i){const c=i[0][0];if(c){this.b.push(c.slice());this.n+=c.length;if(this.n>=sampleRate*.03){const o=new Float32Array(this.n);let p=0;for(const x of this.b){o.set(x,p);p+=x.length}this.port.postMessage(o);this.b=[];this.n=0}}return true}})`;

/** 16 kHz, 16-bit, in base64 */
function pack(parts: Float32Array[], rate: number): string {
  const all = new Float32Array(parts.reduce((a, x) => a + x.length, 0)); let q = 0;
  for (const x of parts) { all.set(x, q); q += x.length; }
  const k = rate / 16000, n = Math.floor(all.length / k), o = new Int16Array(n);
  for (let i = 0; i < n; i++) { let sum = 0, c = 0; for (let j = Math.floor(i * k); j < Math.floor((i + 1) * k); j++) { sum += all[j]; c++; } o[i] = Math.max(-1, Math.min(1, c ? sum / c : 0)) * 32767; }
  const b = new Uint8Array(o.buffer); let t = "";
  for (let i = 0; i < b.length; i += 8192) t += String.fromCharCode(...b.subarray(i, i + 8192));
  return btoa(t);
}

/** Listens once, until the person pauses. Returns how to stop it. */
export function hearOnce(on: { text: (t: string) => void; end: (how: Heard, text: string) => void }): () => void {
  const gone = new AbortController(); let over = false, mic: MediaStream | null = null, ac: AudioContext | null = null, wait: ReturnType<typeof setTimeout> | undefined;
  const shut = () => { clearTimeout(wait); mic?.getTracks().forEach((t) => t.stop()); mic = null; void ac?.close().catch(() => {}); ac = null; };
  const end = (how: Heard, text = "") => { if (over) return; over = true; shut(); on.end(how, text); };
  void (async () => {
    try { mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); } catch (e) { end((e as Error)?.name === "NotAllowedError" ? "blocked" : "none"); return; }
    if (over) { shut(); return; }
    try {
      ac = new AudioContext(); const url = URL.createObjectURL(new Blob([FRAMES], { type: "text/javascript" }));
      void ac.resume().catch(() => {}); await ac.audioWorklet.addModule(url); URL.revokeObjectURL(url);
    } catch { end("none"); return; }
    if (over || !ac || !mic) { shut(); return; }
    const rate = ac.sampleRate, node = new AudioWorkletNode(ac, "twd-ear"), voice = humanEar(rate); ac.createMediaStreamSource(mic).connect(node);
    wait = setTimeout(() => end("silent"), 10_000); // nobody spoke
    let floor = 0.006, pre: Float32Array[] = [], said: Float32Array[] | null = null, loud = 0, human = 0, voiced = 0, quiet = 0; const last: number[] = [];
    node.port.onmessage = async (e: MessageEvent<Float32Array>) => {
      if (over || !ac) return;
      const c = e.data, ms = (c.length / rate) * 1000; let p = 0; for (const x of c) p += x * x;
      const l = Math.sqrt(p / c.length), need = Math.min(0.06, Math.max(floor * 3, 0.012)), v = voice(c);
      last.push(l); if (last.length > 90) last.shift(); if (last.length % 10 === 0) floor = Math.max(0.002, [...last].sort((a, b) => a - b)[Math.floor(last.length * 0.15)]);
      if (!said) {
        pre.push(c); if (pre.length > 14) pre.shift();
        loud = l > need ? loud + ms : Math.max(0, loud - ms * 0.5); human = loud ? (l > need && v ? human + ms : human) : 0;
        if (loud > 130 && human > 80) { said = pre; pre = []; quiet = 0; voiced = loud; clearTimeout(wait); }
        return;
      }
      said.push(c); if (l > need) { voiced += ms; if (v) human += ms; } quiet = l > need * 0.7 ? 0 : quiet + ms;
      if (quiet < 850 && said.length * ms < 15_000) return;
      if (voiced < 190 || human < 120) { said = null; loud = human = 0; wait = setTimeout(() => end("silent"), 8000); return; } // only a noise
      const audio = pack(said, rate); node.port.onmessage = null; shut(); on.text("…");
      const r = await fetch("/api/twin", { method: "POST", signal: gone.signal, headers: { "x-twin": "1", "content-type": "application/json" }, body: JSON.stringify({ audio }) }).catch(() => null);
      const a = (r?.ok ? await r.json().catch(() => null) : null) as { heard?: string } | null;
      if (over) return;
      if (!a) { end("none"); return; }
      const t = (a.heard ?? "").trim(); if (t) on.text(t); setTimeout(() => end(t ? "said" : "silent", t), t ? 450 : 0); // the words are seen before it starts
    };
  })();
  return () => { over = true; gone.abort(); shut(); };
}

/** The answer to "shall I?": yes only when nothing but a yes was said; a "no" anywhere wins; anything else goes back as what the person wants instead. */
export function yesNo(said: string): "yes" | "no" | "other" {
  const w = said.toLowerCase().normalize("NFC").replace(/[^\p{L}\p{M}\p{N}' ]/gu, " ").split(/\s+/).filter(Boolean);
  const NO = new Set("no nope nahi nahin nai na mat ruko ruk wait stop cancel don't dont not never नहीं नही ना मत रुको रुक रुकिए नो कैंसल कैंसिल स्टॉप वेट डोंट".split(" ")), YES = new Set("yes yeah yep yup haan han haa ha ji ok okay sure send it please go ahead do bhej bhejo bhejdo do de dijiye dijie kar karo kardo theek thik hai bilkul sahi confirm done right हाँ हां हा जी ओके ओकेय यस येस भेज भेजो भेजिए दो दे दीजिए दीजिये कर करो करिए ठीक है बिल्कुल बिलकुल सही श्योर कन्फर्म प्लीज डन".split(" ").map((x) => x.normalize("NFC")));
  const no = [...NO].map((x) => x.normalize("NFC"));
  if (w.some((x) => no.includes(x))) return w.length <= 2 ? "no" : "other";
  return w.length > 0 && w.length <= 7 && w.every((x) => YES.has(x)) ? "yes" : "other";
}
