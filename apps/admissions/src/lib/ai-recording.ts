import "server-only";

// A call recording, opened for one summary and not kept. The address comes from the calling company, so only an ordinary public https address is opened.
const MAX = 12 * 1024 * 1024;
const TYPES: [RegExp, string][] = [[/mpeg|mp3/, "audio/mp3"], [/wav|wave/, "audio/wav"], [/ogg|opus/, "audio/ogg"], [/flac/, "audio/flac"], [/aac|mp4|m4a/, "audio/aac"]];
export function publicAddress(raw: string): URL | null {
  try {
    const u = new URL(raw), h = u.hostname.toLowerCase();
    if (u.protocol !== "https:" || u.username || u.password || (u.port && u.port !== "443")) return null;
    if (!h.includes(".") || /^[\d.]+$/.test(h) || h.includes(":") || /(^|\.)(localhost|local|internal|lan|home|test)$/.test(h)) return null;
    return u;
  } catch { return null; }
}
export async function openRecording(raw: string): Promise<{ mime: string; base64: string } | string> {
  let u = publicAddress(raw), res: Response | null = null;
  try {
    // every step of a redirect is checked again
    for (let i = 0; i < 4 && u; i++) {
      res = await fetch(u, { redirect: "manual", signal: AbortSignal.timeout(20_000) });
      const to = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
      if (!to) break;
      u = publicAddress(new URL(to, u).toString()); res = null;
    }
    if (!res?.ok || !res.body) return "The recording could not be opened.";
    if (Number(res.headers.get("content-length") ?? 0) > MAX) return "This recording is too long to sum up.";
    const type = (res.headers.get("content-type") ?? "").toLowerCase(), path = (u?.pathname ?? "").toLowerCase();
    const mime = TYPES.find(([r]) => r.test(type))?.[1] ?? (/^(application\/octet-stream|binary\/|$)/.test(type) ? TYPES.find(([r]) => r.test(path.split(".").pop() ?? ""))?.[1] : undefined);
    if (!mime) return "The recording could not be opened.";
    const parts: Uint8Array[] = []; let size = 0; const r = res.body.getReader();
    for (;;) { const { done, value } = await r.read(); if (done) break; size += value.length; if (size > MAX) { await r.cancel(); return "This recording is too long to sum up."; } parts.push(value); }
    if (size < 1000) return "The recording is empty.";
    return { mime, base64: Buffer.concat(parts).toString("base64") };
  } catch { return "The recording could not be opened."; }
}
