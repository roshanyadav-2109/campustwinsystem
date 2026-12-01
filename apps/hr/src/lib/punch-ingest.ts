import "server-only";
import { serviceClient } from "@/lib/service";
import { MAX_BODY, MAX_ROWS, admsOptions, parseAdms, parseVendor, type Row } from "@/lib/punch-push";

// What the push endpoints share: a small per-address limit before any database work, then one database call
// (hr.device_ingest: finds the machine by secret or serial, rate limits again per machine, inserts set-based).
// The organisation always comes from the machine's own row; nothing in the request names it.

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

const text = (body: string, status = 200) => new Response(body, { status, headers: { "Content-Type": "text/plain", "Cache-Control": "no-store" } });
const ipOf = (r: Request) => r.headers.get("cf-connecting-ip") ?? (r.headers.get("x-forwarded-for") ?? "").split(",")[0].trim();

async function call(serial: string | null, token: string | null, rows: Row[], ip: string): Promise<string> {
  const { data, error } = await serviceClient("hr").rpc("device_ingest" as never, { p_serial: serial, p_token: token, p_rows: rows, p_ip: ip || null } as never);
  if (error) return "error";
  const status = String((data as { status?: string } | null)?.status ?? "error");
  if (status === "unknown") noteMiss(ip);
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
  const st = await call(sn, token, [], ipOf(r));
  const handshake = new URL(r.url).searchParams.has("options");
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
  const st = await call(null, token, rows, ipOf(r));
  return reply(st, () => Response.json({ ok: true, rows: rows.length }, { headers: { "Cache-Control": "no-store" } }));
}
