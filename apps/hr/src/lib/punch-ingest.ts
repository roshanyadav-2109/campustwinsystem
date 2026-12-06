import "server-only";
import { serviceClient } from "@/lib/service";
import { MAX_BODY, MAX_ROWS, admsOptions, parseAdms, parseVendor, type Row } from "@/lib/punch-push";

// What the push endpoints share: a small per-address limit before any database work, then one database call
// (hr.device_ingest: finds the machine by secret or serial, rate limits again per machine, inserts set-based).
// The organisation always comes from the machine's own row; nothing in the request names it.
// Migration 0839 (docs/strategy/system-design-for-scale.md, HRMS at 9 am): a machine the database accepted in the last
// 5 minutes from the same address is "known" here. Its polls are answered without the database (so "seen" is written at most
// every 5 minutes; the machines page counts 15 as online), and its uploads go onto the queue eternity-punches: the machine
// gets its OK once the queue has them, and the jobs Worker stores them (punch_ingest_many: the same device_ingest, the same
// duplicate rule, so a retried message adds nothing). Anything else, or a queue that fails, goes to the database as before.

const hits = new Map<string, { n: number; t: number }>();
function limited(ip: string): boolean {
  const now = Date.now();
  const h = hits.get(ip);
  if (!h || now - h.t > 60000) {
    if (hits.size > 5000) hits.clear();
    hits.set(ip, { n: 1, t: now });
    return false;
  }
  return ++h.n > 600;
}

// Unknown serials and tokens: far fewer tries per address than real traffic, so the serial list cannot be guessed at.
const misses = new Map<string, { n: number; t: number }>();
function tooManyMisses(ip: string): boolean {
  const m = misses.get(ip);
  return !!m && Date.now() - m.t <= 60000 && m.n >= 30;
}
function noteMiss(ip: string) {
  const now = Date.now();
  const m = misses.get(ip);
  if (!m || now - m.t > 60000) { if (misses.size > 5000) misses.clear(); misses.set(ip, { n: 1, t: now }); } else m.n++;
}

const KNOWN_MS = 5 * 60_000;
const known = new Map<string, number>();
const knownKey = (serial: string | null, token: string | null, ip: string) => `${token ? `t:${token}` : `s:${(serial ?? "").toLowerCase()}`}|${ip}`;
const isKnown = (k: string) => (known.get(k) ?? 0) > Date.now();
function noteKnown(k: string, status: string) {
  if (status === "ok") { if (known.size > 20000) known.clear(); known.set(k, Date.now() + KNOWN_MS); }
  else known.delete(k);
}

type Upload = { sn: string | null; tok: string | null; rows: Row[]; ip: string };
type QueueLike = { sendBatch(m: { body: Upload; contentType: "json" }[]): Promise<unknown> };
async function punchQueue(): Promise<QueueLike | null> {
  try {
    const { getCloudflareContext } = await import("@opennextjs/cloudflare");
    return (getCloudflareContext().env as { PUNCHES?: QueueLike }).PUNCHES ?? null;
  } catch {
    return null; // local dev, or no Cloudflare context
  }
}
// Onto the queue, 500 rows to a message (well under a queue message's 128 KB); false = not queued (go to the database).
async function enqueue(u: Upload): Promise<boolean> {
  const q = await punchQueue();
  if (!q) return false;
  try {
    const parts: Upload[] = [];
    for (let i = 0; i < u.rows.length; i += 500) parts.push({ ...u, rows: u.rows.slice(i, i + 500) });
    await q.sendBatch(parts.map((body) => ({ body, contentType: "json" as const })));
    return true;
  } catch {
    return false;
  }
}

const text = (body: string, status = 200) => new Response(body, { status, headers: { "Content-Type": "text/plain", "Cache-Control": "no-store" } });
const ipOf = (r: Request) => r.headers.get("cf-connecting-ip") ?? (r.headers.get("x-forwarded-for") ?? "").split(",")[0].trim();

async function call(serial: string | null, token: string | null, rows: Row[], ip: string): Promise<string> {
  const { data, error } = await serviceClient("hr").rpc("device_ingest" as never, { p_serial: serial, p_token: token, p_rows: rows, p_ip: ip || null } as never);
  if (error) return "error";
  const status = String((data as { status?: string } | null)?.status ?? "error");
  if (status === "unknown") noteMiss(ip);
  if (status === "ok" || status === "unknown") noteKnown(knownKey(serial, token, ip), status);
  return status;
}

const reply = (status: string, ok: () => Response): Response =>
  status === "ok" ? ok() : status === "unknown" ? text("Unknown device", 404) : status === "rate" ? text("Slow down", 429) : status === "bad" ? text("Bad data", 400) : text("Try again", 503);

async function bodyOf(r: Request): Promise<string | null> {
  const len = Number(r.headers.get("content-length") ?? 0);
  if (len > MAX_BODY) return null;
  const b = await r.text();
  return b.length > MAX_BODY ? null : b;
}

const serialOf = (r: Request) => new URL(r.url).searchParams.get("SN") ?? new URL(r.url).searchParams.get("sn");

// ---- ZKTeco ADMS (also eSSL, Identix and other ZK firmware)
export async function admsGet(r: Request, token: string | null, tick: boolean): Promise<Response> {
  if (limited(ipOf(r)) || tooManyMisses(ipOf(r))) return text("Slow down", 429);
  const sn = serialOf(r);
  if (!token && !sn) return text("Unknown device", 404);
  const handshake = new URL(r.url).searchParams.has("options");
  // a poll from a known machine: no database call (the handshake at start-up always goes to the database)
  if (tick && !handshake && isKnown(knownKey(sn, token, ipOf(r)))) return text("OK");
  const st = await call(sn, token, [], ipOf(r));
  return reply(st, () => text(handshake ? admsOptions(sn ?? "") : "OK"));
}

export async function admsPost(r: Request, token: string | null): Promise<Response> {
  if (limited(ipOf(r)) || tooManyMisses(ipOf(r))) return text("Slow down", 429);
  const sn = serialOf(r);
  if (!token && !sn) return text("Unknown device", 404);
  const table = (new URL(r.url).searchParams.get("table") ?? "").toUpperCase();
  const body = await bodyOf(r);
  if (body === null) return text("Too large", 413);
  if (table !== "ATTLOG") return text("OK");       // operation logs, photos, users: not needed
  const rows = parseAdms(body);
  if (isKnown(knownKey(sn, token, ipOf(r)))) {
    if (!rows.length) return text("OK:0");
    if (await enqueue({ sn, tok: token, rows: rows.slice(0, MAX_ROWS), ip: ipOf(r) })) return text("OK:" + rows.length);
  }
  const st = await call(sn, token, rows.slice(0, MAX_ROWS), ipOf(r));
  return reply(st, () => text("OK:" + rows.length));
}

// ---- token-path vendors: Hikvision, COSEC, BioStar relay, Realtime, Mantra, generic
export async function vendorPost(r: Request, token: string, vendor: string): Promise<Response> {
  if (limited(ipOf(r)) || tooManyMisses(ipOf(r))) return text("Slow down", 429);
  if (!/^[0-9a-f]{64}$/.test(token)) return text("Unknown device", 404);
  const body = await bodyOf(r);
  if (body === null) return text("Too large", 413);
  const rows = parseVendor(vendor, body, r.headers.get("content-type") ?? "");
  if (rows.length && rows.length <= MAX_ROWS && isKnown(knownKey(null, token, ipOf(r))) && (await enqueue({ sn: null, tok: token, rows, ip: ipOf(r) }))) {
    return Response.json({ ok: true, rows: rows.length }, { headers: { "Cache-Control": "no-store" } });
  }
  const st = await call(null, token, rows, ipOf(r));
  return reply(st, () => Response.json({ ok: true, rows: rows.length }, { headers: { "Cache-Control": "no-store" } }));
}
