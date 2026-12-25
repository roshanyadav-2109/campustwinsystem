import { NextResponse, type NextRequest } from "next/server";

// CampusTwin open API (0512), read-only. One database call per request (public.ct_api_call, service role only): it checks the
// key, address, access and rate limit, reads only whitelisted fields of the key's own institution, and writes the access-log
// line. This file only reads the request and writes the answer, so it stays light. No cookies or sessions: the key in the
// Authorization header is the only credential.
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

async function handle(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }, method: string) {
  const { path } = await ctx.params;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return fail(503, "unavailable", "Try again later");
  const ip = req.headers.get("cf-connecting-ip") ?? (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim();
  if (tooMany(ip)) return fail(429, "rate_limited", "Too many requests", { "Retry-After": "30" });
  if (method !== "GET") return fail(405, "method_not_allowed", "This API is read-only");
  const token = /^Bearer\s+(\S+)$/i.exec(req.headers.get("authorization") ?? "")?.[1] ?? null;
  if (!token) return fail(401, "invalid_key", "Send the API key as: Authorization: Bearer ctk_...");
  if (path.length > 2 || path.some((p) => p.length > 40)) return fail(404, "not_found", "No such endpoint");
  const q: Record<string, string> = {};
  req.nextUrl.searchParams.forEach((v, k) => { if (!(k in q) && k.length < 40) q[k] = v.slice(0, 80); });

  let out: { status: number; body: unknown; limit?: number; remaining?: number; retry_after?: number };
  try {
    const call = (fn: string) => fetch(`${url}/rest/v1/rpc/${fn}`, {
      method: "POST",
      headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p_token: token, p_ip: ip || null, p_method: method, p_path: path, p_q: q }),
    });
    // ct_api_call_logged also writes the request log; a database that does not have it yet answers 404
    let r = await call("ct_api_call_logged");
    if (r.status === 404) r = await call("ct_api_call");
    if (!r.ok) return fail(503, "unavailable", "Try again later", { "Retry-After": "30" });
    out = await r.json();
  } catch {
    return fail(503, "unavailable", "Try again later", { "Retry-After": "30" });
  }
  const h: Record<string, string> = { ...head };
  if (out.limit != null) { h["X-RateLimit-Limit"] = String(out.limit); h["X-RateLimit-Remaining"] = String(out.remaining ?? 0); }
  if (out.retry_after) h["Retry-After"] = String(out.retry_after);
  return NextResponse.json(out.body, { status: out.status, headers: h });
}

type Ctx = { params: Promise<{ path: string[] }> };
export const GET = (r: NextRequest, c: Ctx) => handle(r, c, "GET");
export const POST = (r: NextRequest, c: Ctx) => handle(r, c, "POST");
export const PUT = (r: NextRequest, c: Ctx) => handle(r, c, "PUT");
export const PATCH = (r: NextRequest, c: Ctx) => handle(r, c, "PATCH");
export const DELETE = (r: NextRequest, c: Ctx) => handle(r, c, "DELETE");
