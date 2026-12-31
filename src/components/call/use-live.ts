"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { box, HEAR, LANG, LOG, NOT_THROUGH, ringing, WRONG, type Call, type CallFor, type Ended, type Line, type Look, type Past, type Source } from "./use-call";

// The live call: the microphone and the voice go straight to one brain that hears and speaks by itself, like a person on the phone. It hears while it
// speaks, stops when spoken over and knows a pause from an end, so nothing of that is done here. No sound is kept; what was said stays in this
// browser tab only, and a short summary is saved for the caller alone.
type Live = { pc: RTCPeerConnection; mic: MediaStream; ac: AudioContext; voice: HTMLAudioElement; ring: () => void; id: string | null; up: boolean; over: boolean; muted: boolean; n: number; kid: number | null; still: number; /** being said now, not in the log yet */ half: string; timers: ReturnType<typeof setTimeout>[]; quietEnd?: ReturnType<typeof setTimeout>; awake: WakeLockSentinel | null };
const ask = (path: string, o: object) => fetch(path, { method: "POST", keepalive: true, headers: { "x-call": "1", "content-type": "application/json" }, body: JSON.stringify(o) });
const loudness = (a: AnalyserNode, b: Float32Array<ArrayBuffer>) => { a.getFloatTimeDomainData(b); let p = 0; for (const x of b) p += x * x; return Math.sqrt(p / b.length); };

export function useLive({ me, kids, child }: CallFor): Call {
  const [kid, setKid] = useState(child ?? kids[0]?.id ?? null), [look, setLook] = useState<Look>("idle"), [note, setNote] = useState("");
  const [source, setSource] = useState<Source | null>(null), [since, setSince] = useState<number | null>(null), [muted, setMuted] = useState(false);
  const [ended, setEnded] = useState<Ended | null>(null), [past, setPast] = useState<Past[]>([]);
  const live = useRef<Live | null>(null), log = useRef<Line[]>([]), face = useRef<HTMLSpanElement>(null), on = look !== "idle", place = `${LOG}${me}:${kid ?? 0}`;
  useEffect(() => { const t = setTimeout(() => { try { for (const k of Object.keys(sessionStorage)) if (k.startsWith(LOG) && !k.startsWith(`${LOG}${me}:`)) sessionStorage.removeItem(k); } catch { /* storage off */ } }, 0); return () => clearTimeout(t); }, [me]);

  const after = useCallback(async (o: { child: number | null; list?: true; forget?: number; lang?: string; seconds?: number; log?: { me: boolean; text: string }[] }) => {
    const r = await ask("/api/call/end", o).catch(() => null), a = (r?.ok ? await r.json().catch(() => null) : null) as { body?: string; saved?: boolean; past?: Past[] } | null;
    if (a?.past) setPast(a.past); return a;
  }, []);
  const lookBack = () => void after({ child: kid, list: true });
  const forget = (id: number) => { setPast((p) => p.filter((x) => x.id !== id)); void after({ child: kid, forget: id }); };
  const setChild = (k: number) => { setKid(k); setPast([]); setEnded(null); void after({ child: k, list: true }); };

  const hangUp = useCallback((why = "") => {
    const v = live.current; live.current = null;
    if (v) {
      v.over = true; v.ring(); v.timers.forEach(clearTimeout); clearTimeout(v.quietEnd); v.mic.getTracks().forEach((t) => { t.onended = null; t.stop(); }); v.voice.srcObject = null; v.pc.close(); void v.awake?.release().catch(() => {}); void v.ac.close().catch(() => {});
      if (v.id) void ask("/api/call/live", { id: v.id, stop: true }).catch(() => {});
      const mine = [...log.current.filter((l) => l.n === v.n), ...(v.half.trim() ? [{ me: false, text: v.half.trim() }] : [])], seconds = Math.round((Date.now() - v.n) / 1000);
      if (v.up && mine.some((l) => l.me)) { // nothing was asked: nothing to sum up
        const now = { seconds, body: null, saved: false }; setEnded(now);
        void after({ child: v.kid, lang: box(LANG) === "en" ? "en" : "hi", seconds, log: mine.map((l) => ({ me: l.me, text: l.text.slice(0, 400) })) }).then((a) => setEnded((e) => (e === now ? { seconds, body: a?.body || "", saved: !!a?.saved } : e)));
      }
    }
    setLook("idle"); setSince(null); setMuted(false); setSource(null); setNote(why);
  }, [after]);
  useEffect(() => { const bye = () => { const v = live.current; if (v?.id) void ask("/api/call/live", { id: v.id, stop: true }).catch(() => {}); }; addEventListener("pagehide", bye); return () => { removeEventListener("pagehide", bye); hangUp(); }; }, [hangUp]);
  const mute = () => { const v = live.current; if (!v?.up) return; v.muted = !v.muted; v.mic.getTracks().forEach((t) => { t.enabled = !v.muted; }); setMuted(v.muted);
    clearTimeout(v.quietEnd); if (v.muted) v.quietEnd = setTimeout(() => { if (live.current === v) hangUp(); }, 60_000); };
  /** The microphone of another device (null: the phone chooses). A phone sends the sound of a call to the device whose microphone is used. */
  const again = useRef<(id: string | null) => Promise<boolean>>(async () => false);
  const listenOn = useCallback(async (id: string | null): Promise<boolean> => {
    const v = live.current; if (!v) return false;
    v.mic.getTracks().forEach((t) => { t.onended = null; t.stop(); });
    const get = (d: string | null) => navigator.mediaDevices.getUserMedia({ audio: { ...HEAR, ...(d ? { deviceId: { exact: d } } : {}) } });
    const mic = await get(id).catch(() => (id ? get(null).catch(() => null) : null));
    if (!mic) { hangUp("The microphone stopped. Call again."); return false; }
    const t = mic.getAudioTracks()[0]; if (v.over) { t.stop(); return false; }
    v.mic = mic; t.enabled = !v.muted; t.onended = () => void again.current(null); await v.pc.getSenders()[0]?.replaceTrack(t).catch(() => {});
    return !id || t.getSettings().deviceId === id;
  }, [hangUp]);
  useEffect(() => { again.current = listenOn; }, [listenOn]);

  const call = async () => {
    if (live.current) return;
    setLook("calling"); setEnded(null); setNote(""); setSource(null);
    try { const old = JSON.parse(box(place) ?? "[]") as Line[]; log.current = Array.isArray(old) ? old : []; } catch { log.current = []; }
    let mic: MediaStream;
    try { mic = await navigator.mediaDevices.getUserMedia({ audio: HEAR }); } catch { setLook("idle"); setNote("Please allow the microphone, then call again."); return; }
    const ac = new AudioContext(), pc = new RTCPeerConnection(), voice = new Audio(); voice.autoplay = true;
    const v: Live = { pc, mic, ac, voice, ring: ringing(ac, ac.destination), id: null, up: false, over: false, muted: false, n: 0, kid, still: Date.now(), half: "", timers: [], awake: null }; live.current = v;
    void ac.resume().catch(() => {}); void navigator.wakeLock?.request("screen").then((w) => { if (v.over) void w.release(); else v.awake = w; }).catch(() => {}); // the phone's screen stays on
    const track = mic.getAudioTracks()[0]; track.onended = () => void again.current(null); pc.addTrack(track, mic);
    const later = (f: () => void, ms: number) => { v.timers.push(setTimeout(() => { if (!v.over) f(); }, ms)); };
    later(() => { if (!v.up) hangUp(NOT_THROUGH); }, 30_000);
    const pickUp = () => { if (v.over || v.up) return; v.up = true; v.ring(); v.n = v.still = Date.now(); setSince(v.n); setLook("listening"); };
    const keep = (l: Line) => { log.current = [...log.current, { ...l, n: v.n }].slice(-80); box(place, JSON.stringify(log.current)); };

    // its voice: played as it comes, and measured, so the face moves with it
    pc.ontrack = (e) => {
      const s = e.streams[0] ?? new MediaStream([e.track]); voice.srcObject = s; void voice.play().catch(() => {});
      const an = ac.createAnalyser(), b = new Float32Array(an.fftSize); ac.createMediaStreamSource(s).connect(an); let last = 0, level = 0;
      const see = () => {
        if (v.over) return; const l = loudness(an, b), now = Date.now(); level = level * 0.7 + l * 0.3; if (face.current) face.current.style.transform = `scale(${1 + Math.min(0.14, level * 1.2)})`;
        if (l > 0.008) { last = v.still = now; pickUp(); setLook("speaking"); } else if (last && now - last > 700) { last = 0; setLook((x) => (x === "speaking" ? "listening" : x)); }
        if (v.up && now - v.still > 90_000) { hangUp("The call ended because nobody was speaking."); return; }
        v.timers[0] = setTimeout(see, 60);
      };
      v.timers.unshift(setTimeout(see, 60));
    };
    pc.onconnectionstatechange = () => { if (v.over) return; const lost = v.up ? "The line dropped. Call again." : NOT_THROUGH;
      if (pc.connectionState === "failed" || pc.connectionState === "closed") hangUp(lost); else if (pc.connectionState === "disconnected") later(() => { if (pc.connectionState !== "connected") hangUp(lost); }, 8000); };

    const heard = (text: string) => { // what was asked is looked up in the class's own material while it is already answering
      const before = log.current.slice(-4).map((l) => l.text).join(" ").slice(-1200); keep({ me: true, text }); box(LANG, /[\u0900-\u097f]/.test(text) ? "hi" : "en");
      if (text.length < 8) return;
      void ask("/api/call/live", { id: v.id, child: kid, said: text.slice(0, 400), before }).then(async (r) => { const a = (await r.json().catch(() => null)) as { testing?: boolean; from?: string; open?: number; at?: string } | null; if (v.over || !a) return;
        if (a.testing) hangUp(WRONG.testing); else setSource(a.from ? { from: a.from, href: a.open ? `/dashboard/call/source?id=${a.open}&at=${encodeURIComponent(a.at ?? "")}` : null } : null); }).catch(() => {});
    };
    const ch = pc.createDataChannel("oai-events");
    ch.onmessage = (e) => {
      if (v.over) return;
      const m = JSON.parse(String(e.data)) as { type: string; turn?: { role?: string; transcript?: string }; item?: { text?: string } }, text = m.turn?.transcript?.trim() ?? "";
      if (m.type === "session.started") { void ask("/api/call/live", { id: v.id, child: kid, hello: true }).catch(() => {}); later(pickUp, 5000); }
      else if (m.type === "input_transcript.added") { if (v.up) { v.still = Date.now(); setLook("you"); } }
      else if (m.type === "output_transcript.added") v.half += m.item?.text ?? "";
      else if (m.type === "turn.done" && text) { v.still = Date.now(); if (m.turn?.role === "user") { setLook((x) => (x === "you" ? "thinking" : x)); heard(text); } else { v.half = ""; keep({ me: false, text }); } }
    };
    try {
      await pc.setLocalDescription(await pc.createOffer());
      const r = await ask("/api/call/live", { sdp: pc.localDescription!.sdp, child: kid }), a = (await r.json().catch(() => null)) as { id?: string; sdp?: string; error?: string } | null;
      if (v.over) { if (a?.id) void ask("/api/call/live", { id: a.id, stop: true }).catch(() => {}); return; }
      if (!r.ok || !a?.sdp) { hangUp(WRONG[a?.error ?? ""] ?? NOT_THROUGH); return; }
      v.id = a.id ?? null; await pc.setRemoteDescription({ type: "answer", sdp: a.sdp });
    } catch { if (!v.over) hangUp(NOT_THROUGH); }
  };
  const straight = kids.length < 2;
  return { look, on, note, setNote, kid, setKid: setChild, kids, source, since, muted, mute, listenOn, call, hangUp, straight, face, ended, setEnded, past, lookBack, forget };
}
