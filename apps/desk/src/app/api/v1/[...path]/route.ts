import { NextResponse, type NextRequest } from "next/server";

// Open API. One database call per request (desk.api_call, service role only): it checks the key, address, access and rate limit,
// does the work and writes the access-log line. This file only reads the request and writes the answer, so it stays light.
// No cookies or sessions: the key in the Authorization header is the only credential.
const MAX_BODY = 256 * 1024;
const hits = new Map<string, { n: number; t: number }>();
function tooMany(ip: string): boolean {
  const now = Date.now();
  const h = hits.get(ip);
  if (!h || now - h.t > 60000) {
    if (hits.size > 5000) hits.clear();
    hits.set(ip, { n: 1, t: now });
    return false;
  }
  return ++h.n > 1200;
}

const head = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
const fail = (status: number, code: string, message: string, extra: Record<string, string> = {}) =>
  NextResponse.json({ error: { code, message } }, { status, headers: { ...head, ...extra } });

async function handle(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }, method: "GET" | "POST" | "PATCH") {
  const { path } = await ctx.params;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return fail(503, "unavailable", "Try again later");
  const ip = req.headers.get("cf-connecting-ip") ?? (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim();
  if (tooMany(ip)) return fail(429, "rate_limited", "Too many requests", { "Retry-After": "30" });
  const auth = req.headers.get("authorization") ?? "";
  const token = /^Bearer\s+(\S+)$/i.exec(auth)?.[1] ?? null;
  if (path.length > 4 || path.some((p) => p.length > 40)) return fail(404, "not_found", "No such endpoint");

  let body: unknown = null;
  if (method !== "GET") {
    if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY) return fail(413, "too_large", "Body is larger than 256 KB");
    const text = await req.text();
    if (text.length > MAX_BODY) return fail(413, "too_large", "Body is larger than 256 KB");
    try { body = text ? JSON.parse(text) : null; } catch { return fail(400, "bad_json", "The body is not valid JSON"); }
  }
  const q: Record<string, string> = {};
  req.nextUrl.searchParams.forEach((v, k) => { if (!(k in q) && k.length < 40) q[k] = v.slice(0, 80); });

  let out: { status: number; body: unknown; limit?: number; remaining?: number; retry_after?: number; replay?: boolean };
  try {
    const call = (fn: string) => fetch(`${url}/rest/v1/rpc/${fn}`, {
      method: "POST",
      headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", "Content-Profile": "desk" },
      body: JSON.stringify({ p_token: token, p_ip: ip || null, p_method: method, p_path: path, p_q: q, p_body: body, p_idem: req.headers.get("idempotency-key") }),
    });
    // api_call_logged also writes the request log; a database that does not have it yet answers 404
    let r = await call("api_call_logged");
    if (r.status === 404) r = await call("api_call");
    if (!r.ok) return fail(503, "unavailable", "Try again later", { "Retry-After": "30" });
    out = await r.json();
  } catch {
    return fail(503, "unavailable", "Try again later", { "Retry-After": "30" });
  }
  const h: Record<string, string> = { ...head };
  if (out.limit != null) { h["X-RateLimit-Limit"] = String(out.limit); h["X-RateLimit-Remaining"] = String(out.remaining ?? 0); }
  if (out.retry_after) h["Retry-After"] = String(out.retry_after);
  if (out.replay) h["Idempotent-Replay"] = "true";
  return NextResponse.json(out.body, { status: out.status, headers: h });
}

export const GET = (r: NextRequest, c: { params: Promise<{ path: string[] }> }) => handle(r, c, "GET");
export const POST = (r: NextRequest, c: { params: Promise<{ path: string[] }> }) => handle(r, c, "POST");
export const PATCH = (r: NextRequest, c: { params: Promise<{ path: string[] }> }) => handle(r, c, "PATCH");
