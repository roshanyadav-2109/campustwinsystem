import "server-only";
import { serviceClient } from "@/lib/service";

// GPS trackers on buses (optional; the conductor's phone stays the default). A tracker sends its secret and one or
// more positions; one database call (public.ingest_bus_ping, service role only) finds the tracker by the secret's
// hash, rate limits it, and writes the positions into the bus's running trip, where the existing live engine
// (bus_live, stop arrivals, parent alerts) takes over. The campus always comes from the tracker's own row.
//
// Accepted formats:
//   JSON  POST /api/gps  Authorization: Bearer <secret>
//         {"lat":19.07,"lng":72.87,"t":"2026-12-01T07:10:00Z","speed":24,"heading":90,"acc":8,"batt":80}  or an array of those
//         (lon/longitude, latitude, time/timestamp (ISO or Unix seconds/ms), bearing/course, accuracy, battery are also read)
//   OsmAnd / Traccar Client  GET or POST /api/gps?id=<secret>&lat=..&lon=..&timestamp=..&speed=<knots>&bearing=..&accuracy=..&batt=..
//   Traccar Client 9+ JSON   POST /api/gps  {"location":{"timestamp":..,"coords":{"latitude":..,"longitude":..,"speed":<m/s>,..},"battery":{"level":0.8}},"device_id":"<secret>"}
//   Prefer the Bearer header: a secret in the address (?id=) can end up in logs (review L5); make a new secret if one leaks.

export const MAX_BODY = 64 * 1024;
export const MAX_FIXES = 120;

export type Fix = { lat: number; lng: number; t: string | null; speed: number | null; heading: number | null; acc: number | null; batt: number | null };

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v));
  return Number.isFinite(n) ? n : null;
};

function time(v: unknown): string | null {
  if (v === null || v === undefined || v === "") return null;
  const s = String(v).trim();
  if (/^\d{9,13}$/.test(s)) return s; // Unix seconds or milliseconds; the database converts
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function fixOf(o: Record<string, unknown>, knots = false): Fix | null {
  const lat = num(o.lat ?? o.latitude);
  const lng = num(o.lng ?? o.lon ?? o.longitude);
  if (lat === null || lng === null || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  const sp = num(o.speed);
  return {
    lat, lng,
    t: time(o.t ?? o.time ?? o.timestamp ?? o.fixtime),
    speed: sp === null ? null : knots ? Math.round(sp * 1.852 * 10) / 10 : sp,
    heading: num(o.heading ?? o.bearing ?? o.course),
    acc: num(o.acc ?? o.accuracy ?? o.hdop),
    batt: num(o.batt ?? o.battery),
  };
}

// Traccar Client 9+ (and other Transistorsoft-based apps) post {"location": {"timestamp", "coords": {latitude, longitude,
// speed (m/s), heading, accuracy}, "battery": {"level": 0..1}}, "device_id": "<id>"} (or "location" as an array).
function fixOfTraccar(o: Record<string, unknown>): Fix | null {
  const c = (o.coords ?? {}) as Record<string, unknown>;
  const b = (o.battery ?? {}) as Record<string, unknown>;
  const sp = num(c.speed);
  const lvl = num(b.level);
  const f = fixOf({ lat: c.latitude, lng: c.longitude, t: o.timestamp, heading: c.heading, acc: c.accuracy,
    batt: lvl === null ? null : lvl <= 1 ? Math.round(lvl * 100) : lvl });
  if (!f) return null;
  return { ...f, speed: sp === null || sp < 0 ? null : Math.round(sp * 3.6 * 10) / 10, heading: f.heading !== null && f.heading < 0 ? null : f.heading };
}

/** The tracker id sent inside a JSON body (Traccar Client 9+: device_id), when it is a tracker secret. */
export function tokenFromJson(body: string): string | null {
  try {
    const j = JSON.parse(body) as Record<string, unknown> | null;
    const t = String((j && typeof j === "object" && !Array.isArray(j) && (j.device_id ?? j.id ?? j.token)) ?? "").trim().toLowerCase();
    return /^[0-9a-f]{64}$/.test(t) ? t : null;
  } catch { return null; }
}

/** Fixes from a JSON body (object or array). Null when the body is not usable. */
export function fixesFromJson(body: string): Fix[] | null {
  let j: unknown;
  try { j = JSON.parse(body); } catch { return null; }
  if (j && typeof j === "object" && !Array.isArray(j) && "location" in j) {
    const loc = (j as { location: unknown }).location;
    const list = (Array.isArray(loc) ? loc : [loc]).slice(0, MAX_FIXES);
    return list.flatMap((x) => (x && typeof x === "object" ? [fixOfTraccar(x as Record<string, unknown>)].filter((f): f is Fix => !!f) : []));
  }
  const list = Array.isArray(j) ? j : j && typeof j === "object" && Array.isArray((j as { fixes?: unknown }).fixes) ? (j as { fixes: unknown[] }).fixes : [j];
  const out: Fix[] = [];
  for (const x of list.slice(0, MAX_FIXES)) {
    if (x && typeof x === "object") { const f = fixOf(x as Record<string, unknown>); if (f) out.push(f); }
  }
  return out;
}

/** One fix from OsmAnd-style query parameters (speed in knots). */
export function fixFromQuery(q: URLSearchParams): Fix | null {
  const o: Record<string, unknown> = {};
  q.forEach((v, k) => { o[k] = v; });
  return fixOf(o, true);
}

/** The tracker secret: Bearer header first, else ?id= / ?token= (OsmAnd sends it as the device id). */
export function tokenOf(r: Request, q: URLSearchParams): string | null {
  const h = r.headers.get("authorization") ?? "";
  const m = /^Bearer\s+([0-9a-f]{64})$/i.exec(h.trim());
  const t = (m?.[1] ?? q.get("token") ?? q.get("id") ?? "").trim().toLowerCase();
  return /^[0-9a-f]{64}$/.test(t) ? t : null;
}

// A small per-isolate first filter; the real per-address limit (240 a minute, 20 unknown secrets) is in the database.
const hits = new Map<string, { n: number; t: number }>();
const misses = new Map<string, { n: number; t: number }>();
function bump(m: Map<string, { n: number; t: number }>, ip: string): number {
  const now = Date.now();
  const h = m.get(ip);
  if (!h || now - h.t > 60_000) { if (m.size > 5000) m.clear(); m.set(ip, { n: 1, t: now }); return 1; }
  return ++h.n;
}
export const limited = (ip: string) => bump(hits, ip) > 240;
export const tooManyMisses = (ip: string) => { const m = misses.get(ip); return !!m && Date.now() - m.t <= 60_000 && m.n >= 20; };
export const noteMiss = (ip: string) => { bump(misses, ip); };
export const ipOf = (r: Request) => r.headers.get("cf-connecting-ip") ?? (r.headers.get("x-forwarded-for") ?? "").split(",")[0].trim();

export async function ingest(token: string, fixes: Fix[], ip: string): Promise<{ status: string; rows?: number }> {
  let db;
  try { db = serviceClient("public"); } catch { return { status: "error" }; }
  // 0423 (M7): opsg_gps_ingest keeps the per-address limit in the database (isolates do not share memory)
  const { data, error } = await db.rpc("opsg_gps_ingest" as never, { p_token: token, p_rows: fixes, p_ip: ip || null } as never);
  if (error) return { status: "error" };
  const d = (data ?? {}) as { status?: string; rows?: number };
  return { status: String(d.status ?? "error"), rows: d.rows };
}
