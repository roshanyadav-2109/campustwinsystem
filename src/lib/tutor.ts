// The tutor's study material (1176), plain functions only: how a word sounds, and cutting notes and lecture transcripts into pieces.
export type Piece = { place: string | null; body: string; sounds?: string[] };

const DEV = new Map((["Kकखचछ", "Gगघ", "Tटठतथ", "Dडढदध", "Nनणङञमंँ", "Pप", "Fफ", "Bबभ", "Rरऱ", "Lलळ", "Vव", "Sशषसजझ"]).flatMap((x) => [...x].slice(1).map((c) => [c, x[0]] as const)));
/** The consonants a word is heard by, the same for both alphabets: oxidation and ऑक्सीडेशन are both KSDSN. */
export function soundOf(word: string): string {
  let w = word.normalize("NFC").toLowerCase();
  if (/[\u0900-\u097f]/.test(w)) {
    w = w.normalize("NFD").replace(/\u093c/g, "");
    return [...w].map((c) => DEV.get(c) ?? "").join("");
  }
  w = w.replace(/[^a-z]/g, "").replace(/cc(?=[eiy])/g, "ks").replace(/(.)\1/g, "$1").replace(/qu/g, "kv").replace(/ngth/g, "nth").replace(/^kn/, "n").replace(/^ps/, "s").replace(/^x/, "s").replace(/cture/g, "kkr").replace(/ture/g, "kr").replace(/[ts]ion|cian/g, "Sn").replace(/tial|cial/g, "Sl").replace(/ph/g, "f")
    .replace(/sch/g, "sk").replace(/t?ch/g, "k").replace(/ck/g, "k").replace(/sh/g, "s").replace(/th/g, "t").replace(/gh(?=t|$)/g, "").replace(/dge/g, "s")
    .replace(/sc(?=[eiy])/g, "s").replace(/c(?=[eiy])/g, "s").replace(/g(?=[eiy])/g, "s").replace(/j/g, "s").replace(/x/g, "ks").replace(/[cq]/g, "k").replace(/z/g, "s").replace(/w(?![aeiouy])/g, "").replace(/w/g, "v").replace(/m/g, "n");
  return w.replace(/[aeiouyh]/g, "").toUpperCase();
}
const WORDS = /[a-z]{4,}|[\u0900-\u097f]{3,}/gi;
export const soundsIn = (text: string, most = 600): string[] => [...new Set((text.match(WORDS) ?? []).map(soundOf).filter((s) => s.length >= 3))].slice(0, most);
export const withSounds = (p: Piece[]): Piece[] => p.map((x) => ({ ...x, sounds: soundsIn(x.body) }));

const SIZE = 1300, tidy = (s: string) => s.replace(/[\u0000-\u0008\u000b-\u001f\ufffd]/g, " ").replace(/[ \t\u00a0]+/g, " ").trim();
export function cutNotes(text: string): Piece[] {
  const out: Piece[] = []; let now = "";
  const flush = () => { if (now.trim()) out.push({ place: null, body: now.trim() }); now = ""; };
  for (let p of text.replace(/\r/g, "").split(/\n\s*\n/).map(tidy).filter(Boolean)) {
    while (p.length > SIZE) {
      const at = Math.max(...["\n", ". ", "? ", "। "].map((x) => p.lastIndexOf(x, SIZE - 1)));
      const n = at > 300 ? at + 1 : SIZE; flush(); out.push({ place: null, body: p.slice(0, n).trim() }); p = p.slice(n).trim();
    }
    if (now.length + p.length > SIZE) flush();
    now = now ? `${now}\n${p}` : p;
  }
  flush();
  return out.slice(0, 3000);
}
/** A transcript with times (YouTube's, .srt, .vtt): about a minute and a half in each piece, named by the minute it starts. Without times it is notes. */
export function cutLecture(text: string): Piece[] {
  const time = /^\s*(?:(\d{1,2}):)?(\d{1,3}):(\d{2})(?:[.,]\d+)?(?:\s*-->.*)?\s*(.*)$/, said: { at: number; text: string }[] = [];
  for (const raw of text.replace(/\r/g, "").split("\n")) {
    const l = raw.replace(/<[^>]*>/g, "").trim(); if (!l || /^\d+$/.test(l) || /^WEBVTT/.test(l)) continue;
    const m = time.exec(l);
    if (m) said.push({ at: Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]), text: m[4] ?? "" });
    else if (said.length) said[said.length - 1].text += ` ${l}`;
    else return cutNotes(text);
  }
  if (said.length < 2) return cutNotes(text);
  const out: { at: number; body: string }[] = [];
  for (const s of said) {
    const t = tidy(s.text), last = out[out.length - 1]; if (!t) continue;
    if (last && s.at - last.at < 90 && last.body.length + t.length < SIZE) last.body += ` ${t}`; else out.push({ at: s.at, body: t.slice(0, 3900) });
  }
  const name = (n: number) => { const h = Math.floor(n / 3600), m = Math.floor((n % 3600) / 60), s = String(n % 60).padStart(2, "0"); return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`; };
  return out.slice(0, 3000).map((x) => ({ place: `At ${name(x.at)}`, body: x.body }));
}
/** The address that opens a source at the right place: the page of a PDF, the minute of a YouTube lecture. */
export function openAt(url: string, place: string): string {
  const page = /^Page (\d{1,4})$/.exec(place), at = /^At (?:(\d+):)?(\d+):(\d{2})$/.exec(place);
  if (page) return `${url}#page=${page[1]}`;
  if (at) try { const u = new URL(url); if (/(^|\.)(youtube\.com|youtu\.be)$/.test(u.hostname)) { u.searchParams.set("t", `${Number(at[1] ?? 0) * 3600 + Number(at[2]) * 60 + Number(at[3])}s`); return u.toString(); } } catch { /* as it is */ }
  return url;
}

const NOD = /^(?:h+m+|m+|haa?n+|haan ji|ok|okay|achh?a|yes|yeah|right|हाँ|हां|जी|हम्म|हूँ|हूं|अच्छा|ओके|ठीक है|सही)$/i, FILLER = "हम्म एक सेकंड अच्छा देखते हैं hmm one second okay let me see right";
/** Heard while the helper itself was speaking: are these the person's own words? Not its own voice coming back from the speaker, and not a small "hmm" or "achha". */
export function meant(heard: string, spoke: string, /** it has more to say, so a small "haan" only means go on */ going = true): boolean {
  const words = (t: string) => t.split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean), h = words(heard); if (!h.length) return false;
  if (going && h.length <= 3 && (NOD.test(h.join(" ")) || h.every((w) => NOD.test(w)))) return false;
  const mine = words(`${spoke} ${FILLER}`), known = new Set(mine.map((w) => w.toLowerCase())), sounds = new Set(mine.map(soundOf).filter((x) => x.length > 1));
  return h.filter((w) => known.has(w.toLowerCase()) || sounds.has(soundOf(w))).length / h.length < 0.7;
}

/** Reads the "say" text out of a JSON answer while it is still being written, and gives each finished sentence to speak. */
export function sayer(speak: (piece: string) => void) {
  let all = "", from = -1, i = 0, now = "", over = false, any = false;
  const give = (end: boolean) => {
    for (;;) {
      const m = /[|।]|[.?!](?=\s)/.exec(now), c = (any ? /^[^]{28,}?,(?=\s)/ : /^[^]{4,}?,(?=\s)/).exec(now); // a long sentence takes long to turn into sound: breathe at a comma
      const at = Math.min(m ? m.index : Infinity, c ? c[0].length - 1 : Infinity); if (at === Infinity) break;
      const p = now.slice(0, at + 1).replace(/[|।]/g, "").trim(); now = now.slice(at + 1); if (/[\p{L}\p{N}]/u.test(p)) { any = true; speak(p); }
    }
    if (end) { if (/[\p{L}\p{N}]/u.test(now)) speak(now.trim()); now = ""; }
  };
  return {
    add(bit: string) {
      all += bit; if (over) return;
      if (from < 0) { const m = /"say"\s*:\s*"/.exec(all); if (!m) return; from = i = m.index + m[0].length; }
      for (; i < all.length; i++) {
        const c = all[i];
        if (c === '"') { over = true; break; }
        if (c !== "\\") { now += c; continue; }
        const n = all[i + 1]; if (n === undefined || (n === "u" && all.length < i + 6)) break; // the rest has not come yet
        if (n === "u") { now += String.fromCharCode(parseInt(all.slice(i + 2, i + 6), 16) || 32); i += 5; } else { now += n === "n" || n === "t" || n === "r" ? " " : n; i++; }
      }
      give(over);
    },
    all: () => all,
  };
}
