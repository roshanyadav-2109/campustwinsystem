// The parts of eternity-jobs that need no Cloudflare binding, so test/run.mjs runs them under plain Node.

// What relay_claim (migration 0834) hands out: ids and try numbers only.
export type WebhookItem = [stream: string, id: number, attempt: number];
export type NotifyItem = [id: number, attempt: number];
export type Claim = { webhooks: WebhookItem[]; notify: NotifyItem[]; alerts: number; errors: string[] };

// A webhook job as relay_webhook_jobs returns it (signed in the database a moment ago) and the answer for relay_webhook_settle.
export type WebhookJob = { s: string; id: number; attempt: number; url: string; body: string; headers: Record<string, string> };
export type WebhookResult = { s: string; id: number; attempt: number; status: number | null; error?: string; final?: boolean };

export function chunk<T>(a: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < a.length; i += n) out.push(a.slice(i, i + n));
  return out;
}

export function parseClaim(x: unknown): Claim {
  const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
  const arr = (v: unknown) => (Array.isArray(v) ? v : []);
  return {
    webhooks: arr(o.webhooks).filter((w): w is WebhookItem =>
      Array.isArray(w) && w.length === 3 && typeof w[0] === "string" && Number.isInteger(w[1]) && Number.isInteger(w[2])),
    notify: arr(o.notify).filter((w): w is NotifyItem => Array.isArray(w) && w.length === 2 && Number.isInteger(w[0]) && Number.isInteger(w[1])),
    alerts: Number.isFinite(o.alerts) ? Number(o.alerts) : 0,
    errors: arr(o.errors).map(String),
  };
}

const HOST_OK = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;
const BAD_HOST = /(^localhost$|\.(local|localhost|internal|localdomain|lan|home|corp|intranet|arpa)$)/;

// Where a webhook may go: http or https to a named public host; no address given as bare numbers, no user:password, no
// local names. (Placement's own stricter rule, https only, is applied in the database before the job is handed out.)
export function webhookTarget(raw: string): URL | null {
  let u: URL;
  try { u = new URL(raw); } catch { return null; }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  if (u.username || u.password) return null;
  const host = u.hostname.toLowerCase();
  if (!HOST_OK.test(host) || /^[0-9.]+$/.test(host) || BAD_HOST.test(host)) return null;
  return u;
}

type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

// One webhook try: exactly the body that was signed, the signed headers, 8 seconds, redirects not followed (a 3xx is a failed
// try, as before). The answer's status goes back to the database, which decides delivered / retry / dead.
export async function deliverWebhook(job: WebhookJob, fetcher: Fetcher = fetch): Promise<WebhookResult> {
  const base = { s: job.s, id: job.id, attempt: job.attempt };
  const u = webhookTarget(job.url);
  if (!u) return { ...base, status: null, error: "Address not allowed", final: true };
  try {
    const r = await fetcher(u.toString(), {
      method: "POST", headers: job.headers, body: job.body, redirect: "manual", signal: AbortSignal.timeout(8000),
    });
    try { await r.body?.cancel(); } catch { /* the answer's body is not needed */ }
    return { ...base, status: r.status };
  } catch (e) {
    const name = (e as Error)?.name;
    return { ...base, status: null, error: name === "TimeoutError" || name === "AbortError" ? "Timed out" : "No answer" };
  }
}

// Transport alerts (ported from the transport-alert Edge Function): the line a guardian reads.
export type AlertKind = "trip_started" | "approaching" | "arrived" | "delayed" | "trip_ended";
export function alertLine(kind: AlertKind, v: { child: string; stop: string; bus: string; minutes: number; eta: number; shift: string }): string {
  switch (kind) {
    case "approaching": return `${v.bus} is about ${Math.max(1, v.eta)} minute(s) from ${v.stop}. Please have ${v.child} ready.`;
    case "arrived": return v.shift === "morning" ? `${v.bus} has reached ${v.stop}.` : `${v.bus} has reached ${v.stop} for the afternoon drop.`;
    case "delayed": return `${v.bus} is running about ${v.minutes} minute(s) behind schedule for ${v.stop}.`;
    case "trip_started": return `${v.bus} has started its ${v.shift} run.`;
    case "trip_ended": return `${v.bus} has finished its ${v.shift} run.`;
  }
}

export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

// ---------- Live (src/live.ts): signals to open browsers ----------

// A signal from live_take (migration 0835): a topic, and the people it concerns (null = whoever has the topic open).
export type LiveEvent = { t: string; u: string[] | null };

// Which Live object holds a person's connections: a stable hash of their id over the shard count.
export function shardOf(uid: string, shards: number): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < uid.length; i++) { h ^= uid.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h % Math.max(1, shards);
}

// One push per shard: a person's signal goes only to their shard; an open-topic signal goes to every shard.
export function splitForShards(events: LiveEvent[], shards: number): Map<number, LiveEvent[]> {
  const out = new Map<number, LiveEvent[]>();
  const add = (s: number, e: LiveEvent) => { const l = out.get(s); if (l) l.push(e); else out.set(s, [e]); };
  for (const e of events) {
    if (!e || typeof e.t !== "string") continue;
    if (Array.isArray(e.u)) {
      const by = new Map<number, string[]>();
      for (const u of e.u) { if (typeof u !== "string") continue; const s = shardOf(u, shards); const l = by.get(s); if (l) l.push(u); else by.set(s, [u]); }
      for (const [s, u] of by) add(s, { t: e.t, u });
    } else {
      for (let s = 0; s < shards; s++) add(s, { t: e.t, u: null });
    }
  }
  return out;
}

// Topics a browser may open (signals only say "changed"; the browser re-reads with its own sign-in).
const TOPIC = /^(notif|talk|chat:\d{1,18}|talk:\d{1,18}|talk:space:\d{1,18}|bus:\d{1,18}|exam:[A-Za-z0-9_-]{1,60}|desk:[A-Za-z0-9_-]{1,60})$/;
export function topicOk(t: unknown): t is string {
  return typeof t === "string" && TOPIC.test(t);
}

// Pages on the suite's own hosts only (any *.campustwin.org over https); a page elsewhere keeps polling.
export function originOk(origin: string | null, base: string): boolean {
  if (!origin) return false;
  let u: URL;
  try { u = new URL(origin); } catch { return false; }
  const h = u.hostname.toLowerCase();
  return u.protocol === "https:" && (h === base || h.endsWith("." + base));
}

// The browser sends its sign-in token as the second WebSocket subprotocol: new WebSocket(url, ["eternity-live", token]).
export function tokenFromProtocols(header: string | null): string | null {
  const parts = (header ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (!parts.includes("eternity-live")) return null;
  const t = parts.find((p) => p !== "eternity-live");
  return t && /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(t) && t.length < 8192 ? t : null;
}

export function b64urlBytes(s: string): Uint8Array {
  const b = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
  const out = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
  return out;
}

// The parts of a sign-in token that decide before any signature check: who, still valid, a signed-in person.
export function tokenClaims(token: string, nowMs: number): { header: { alg?: string; kid?: string }; sub: string } | null {
  try {
    const [h, p] = token.split(".");
    const header = JSON.parse(new TextDecoder().decode(b64urlBytes(h)));
    const claims = JSON.parse(new TextDecoder().decode(b64urlBytes(p)));
    if (typeof claims.sub !== "string" || !/^[0-9a-f-]{36}$/.test(claims.sub)) return null;
    if (claims.role !== "authenticated" || typeof claims.exp !== "number" || claims.exp * 1000 <= nowMs) return null;
    return { header, sub: claims.sub };
  } catch {
    return null;
  }
}

export function shardCount(v: string | undefined): number {
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 && n <= 256 ? n : 8;
}
