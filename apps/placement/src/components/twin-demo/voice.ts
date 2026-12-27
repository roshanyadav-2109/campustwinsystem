// Twin Agent's ears, voice and sounds in the demo, all from the browser itself: free, no key, nothing kept by us. Speech to text is
// the browser's own service (Chrome, Edge and Safari have one); where there is none, or the microphone is refused, people type.
// SAME FILE in CampusTwin and every Eternity app.
type Result = { isFinal: boolean; 0: { transcript: string } };
type Rec = {
  lang: string; interimResults: boolean; continuous: boolean; start(): void; abort(): void;
  onresult: ((e: { results: ArrayLike<Result> }) => void) | null; onerror: ((e: { error: string }) => void) | null; onend: (() => void) | null;
};
type Ctor = new () => Rec;

const MUTE = "twd-mute";
export const muted = () => { try { return localStorage.getItem(MUTE) === "1"; } catch { return false; } };
export function setMuted(on: boolean) { try { if (on) localStorage.setItem(MUTE, "1"); else localStorage.removeItem(MUTE); } catch { /* storage off */ } if (on) quiet(); }

const recogniser = () => { const w = window as unknown as { SpeechRecognition?: Ctor; webkitSpeechRecognition?: Ctor }; return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null; };

export type Heard = "said" | "silent" | "blocked" | "none";
/** Listens once, until the person pauses. Returns how to stop it. */
export function listen(on: { text: (t: string) => void; end: (how: Heard, text: string) => void }): () => void {
  const R = recogniser();
  if (!R) { const t = setTimeout(() => on.end("none", ""), 0); return () => clearTimeout(t); }
  let said = "", how: Heard | null = null, over = false;
  const r = new R();
  r.lang = "en-IN"; r.interimResults = true; r.continuous = false;
  r.onresult = (e) => { said = Array.from(e.results).map((x) => x[0].transcript).join(" ").trim(); if (!over) on.text(said); };
  r.onerror = (e) => { how = e.error === "not-allowed" ? "blocked" : e.error === "no-speech" || e.error === "aborted" ? "silent" : "none"; };
  r.onend = () => { if (!over) { over = true; on.end(said ? "said" : how ?? "silent", said); } };
  try { r.start(); } catch { over = true; const t = setTimeout(() => on.end("none", ""), 0); return () => clearTimeout(t); }
  return () => { over = true; try { r.abort(); } catch { /* already over */ } };
}

/** Says it aloud and waits until it is said, so that it never hears itself. */
export function speak(text: string): Promise<void> {
  if (muted() || typeof speechSynthesis === "undefined") return Promise.resolve();
  return new Promise((done) => {
    const u = new SpeechSynthesisUtterance(text), all = speechSynthesis.getVoices();
    const v = all.find((x) => x.lang === "en-IN") ?? all.find((x) => x.lang.startsWith("en"));
    if (v) u.voice = v;
    u.lang = v?.lang ?? "en-IN"; u.pitch = 1.45; u.rate = 1.06;
    const t = setTimeout(done, 1200 + text.length * 85); // some browsers never say that they ended
    const end = () => { clearTimeout(t); done(); };
    u.onend = end; u.onerror = end;
    speechSynthesis.cancel(); speechSynthesis.speak(u);
  });
}
export function quiet() { if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel(); }

let audio: AudioContext | null = null;
function tone(from: number, to: number, secs: number, vol: number, at = 0) {
  if (!audio) return;
  const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + at;
  o.type = "sine"; o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + secs);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + secs);
  o.connect(g).connect(audio.destination); o.start(t); o.stop(t + secs + 0.05);
}
/** land: a soft jelly bounce. wind: the fall through the clouds. ok: it understood. */
export function sound(kind: "land" | "wind" | "ok") {
  if (muted()) return;
  try {
    audio ??= new AudioContext();
    if (audio.state === "suspended") void audio.resume();
    if (kind === "land") { tone(150, 62, 0.3, 0.3); tone(240, 420, 0.16, 0.1, 0.2); return; }
    if (kind === "ok") { tone(520, 660, 0.12, 0.08); tone(780, 1040, 0.18, 0.08, 0.1); return; }
    const secs = 1.9, buf = audio.createBuffer(1, audio.sampleRate * secs, audio.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const s = audio.createBufferSource(), f = audio.createBiquadFilter(), g = audio.createGain(), t = audio.currentTime;
    s.buffer = buf; f.type = "bandpass"; f.Q.value = 0.7; f.frequency.setValueAtTime(260, t); f.frequency.exponentialRampToValueAtTime(1500, t + 1.2); f.frequency.exponentialRampToValueAtTime(300, t + secs);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.2, t + 1.1); g.gain.exponentialRampToValueAtTime(0.0001, t + secs);
    s.connect(f).connect(g).connect(audio.destination); s.start(t);
  } catch { /* no sound here */ }
}
