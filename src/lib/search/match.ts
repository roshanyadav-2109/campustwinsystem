// The top-bar search's own small matcher (no library): word order free, prefixes, singular and plural, and one or two
// typing mistakes in longer words. Pure, so it runs in the browser as the person types.

export const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
  .replace(/&/g, " and ").replace(/['’.]/g, "").replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();

const STOP = new Set(["a", "an", "the", "to", "of", "for", "my", "me", "i", "how", "do", "can", "please"]);
export function queryTokens(q: string): string[] {
  const all = norm(q).split(" ").filter(Boolean);
  const kept = all.filter((w) => !STOP.has(w));
  return kept.length ? kept : all;
}

const single = (w: string) => (w.length > 4 && /(ss|ch|sh|x)es$/.test(w) ? w.slice(0, -2) : w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w);

// Damerau-Levenshtein distance (a swap of two letters counts once), stopping early past `max`.
function distance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let before: number[] = [], prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      let d = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, before[j - 2] + 1);
      row.push(d);
      if (d < best) best = d;
    }
    if (best > max) return max + 1;
    before = prev; prev = row;
  }
  return prev[b.length];
}

/** How well one typed word matches one word of an entry: 1 the same, 0 not at all. */
export function wordScore(q: string, w: string): number {
  if (q === w) return 1;
  if (single(q) === single(w)) return 0.95;
  if (w.startsWith(q)) return q.length >= 3 ? 0.85 : 0.7;
  if (q.length < 4 || w.length < 3) return 0;
  const max = q.length >= 7 ? 2 : 1;
  const d = distance(q, w, max);
  if (d <= max) return d === 1 ? 0.6 : 0.45;
  if (q.length >= 5 && w.length > q.length && distance(q, w.slice(0, q.length), 1) <= 1) return 0.45;
  return 0;
}

export type Matchable = { title: string; words: string[] };

/** 0 = no match. A title match stands above a synonym, a synonym above a near miss. */
export function score(tokens: string[], e: Matchable): number {
  if (!tokens.length) return 0;
  const query = tokens.join(" ");
  let best = 0;
  const every: string[] = [];
  const phrases = [e.title, ...e.words];
  for (let p = 0; p < phrases.length; p++) {
    const words = queryTokens(phrases[p]);
    every.push(...words);
    let sum = 0, miss = false;
    for (const t of tokens) {
      let s = 0;
      for (const w of words) s = Math.max(s, wordScore(t, w));
      if (s === 0) { miss = true; break; }
      sum += s;
    }
    if (miss) continue;
    const text = words.join(" ");
    const s = (sum / tokens.length) * (p === 0 ? 100 : 82) + (text === query ? 40 : text.startsWith(query) ? 14 : 0)
      + Math.min(1, tokens.length / Math.max(1, words.length)) * 6;
    best = Math.max(best, s);
  }
  if (best) return best;
  // the words are spread over the title and its synonyms
  let sum = 0;
  for (const t of tokens) {
    let s = 0;
    for (const w of every) s = Math.max(s, wordScore(t, w));
    if (s === 0) return 0;
    sum += s;
  }
  return (sum / tokens.length) * 45;
}

/** Entries that match, best first; far weaker ones are left out when something matches well. */
export function rank<T extends Matchable>(q: string, list: T[]): T[] {
  const tokens = queryTokens(q);
  const hits = list.map((e) => ({ e, s: score(tokens, e) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s);
  const floor = (hits[0]?.s ?? 0) * 0.55;
  return hits.filter((x) => x.s >= floor).map((x) => x.e);
}

/** The title cut into plain and matched pieces, for bold letters. */
export function marks(title: string, q: string): { text: string; hit: boolean }[] {
  const tokens = queryTokens(q);
  if (!tokens.length) return [{ text: title, hit: false }];
  const out: { text: string; hit: boolean }[] = [];
  const add = (text: string, hit: boolean) => { if (!text) return; const last = out.at(-1); if (last && last.hit === hit) last.text += text; else out.push({ text, hit }); };
  for (const part of title.split(/([^\p{L}\p{M}\p{N}]+)/u)) {
    const w = part.toLowerCase();
    let n = 0;
    if (w) for (const t of tokens) {
      const at = w.startsWith(t) ? t.length : wordScore(t, w) >= 0.45 ? part.length : 0;
      n = Math.max(n, at);
    }
    // a match inside a word (an admission number, part of a name)
    if (!n && w) {
      const t = tokens.find((x) => x.length >= 3 && w.includes(x));
      if (t) { const i = w.indexOf(t); add(part.slice(0, i), false); add(part.slice(i, i + t.length), true); add(part.slice(i + t.length), false); continue; }
    }
    add(part.slice(0, n), true);
    add(part.slice(n), false);
  }
  return out;
}
