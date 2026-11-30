// Helpers for generating 0282 from the LIVE function text, so other builders' changes are not lost.
import { readFileSync } from "node:fs";
const SP = process.env.GEN_SNAPSHOT || "C:/Users/singh/AppData/Local/Temp/claude/d10d04f3cae1e1fd/1de70393-e842-4184-8f62-12df683a77b8/scratchpad/fixer";
const blocks = (f) => readFileSync(f, "utf8").split(/^-- ##### /m).slice(1);
const all = [...blocks(`${SP}/live-defs-before.sql`), ...blocks(`${SP}/live-core-before.sql`)];
const CRLF = String.fromCharCode(13, 10);
const LF = String.fromCharCode(10);
export function live(sig) {
  const hits = all.filter((b) => b.startsWith(sig + "(") || b.startsWith("hr." + sig + "(") || b.startsWith("core." + sig + "("));
  if (hits.length !== 1) throw new Error(`live(${sig}): ${hits.length} matches`);
  const nl = hits[0].indexOf(LF);
  return hits[0].slice(nl + 1).split(CRLF).join(LF).trim().replace(/;\s*$/, "") + ";" + LF;
}
export function patch(sig, edits) {
  let t = live(sig);
  for (const [a, b] of edits) {
    const n = t.split(a).length - 1;
    if (n !== 1) throw new Error(`patch(${sig}): "${a.slice(0, 60)}" found ${n} times`);
    t = t.replace(a, () => b);
  }
  return t;
}
export function patchAll(sig, edits) {
  let t = live(sig);
  for (const [a, b, min] of edits) {
    const n = t.split(a).length - 1;
    if (n < (min || 1)) throw new Error(`patchAll(${sig}): "${a.slice(0, 60)}" found ${n} times`);
    t = t.split(a).join(b);
  }
  return t;
}
