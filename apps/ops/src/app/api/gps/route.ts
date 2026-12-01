import { MAX_BODY, fixFromQuery, fixesFromJson, ingest, ipOf, limited, noteMiss, tokenFromJson, tokenOf, tooManyMisses, type Fix } from "@/lib/transport/gps";

// Bus GPS trackers post positions here (no sign-in: the tracker's own secret). See src/lib/transport/gps.ts.
export const dynamic = "force-dynamic";

const reply = (status: number, body: unknown) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

async function handle(r: Request): Promise<Response> {
  const ip = ipOf(r);
  if (limited(ip) || tooManyMisses(ip)) return reply(429, { error: "slow down" });
  const q = new URL(r.url).searchParams;
  let token = tokenOf(r, q);
  let body = "";
  if (r.method === "POST") {
    if (Number(r.headers.get("content-length") ?? 0) > MAX_BODY) return reply(413, { error: "too large" });
    body = await r.text();
    if (body.length > MAX_BODY) return reply(413, { error: "too large" });
    // Traccar Client 9+ sends its id inside the JSON body
    if (!token && body.trim().startsWith("{")) token = tokenFromJson(body);
    // older Traccar Client / OsmAnd builds may post the same fields as a form (id in the body)
    if (!token && (r.headers.get("content-type") ?? "").includes("application/x-www-form-urlencoded")) token = tokenOf(r, new URLSearchParams(body));
  }
  if (!token) { noteMiss(ip); return reply(401, { error: "unknown tracker" }); }

  let fixes: Fix[] = [];
  const one = fixFromQuery(q);
  if (one) fixes = [one];
  else if (r.method === "POST") {
    if (body.trim()) {
      const ct = r.headers.get("content-type") ?? "";
      if (ct.includes("application/x-www-form-urlencoded")) {
        const f = fixFromQuery(new URLSearchParams(body));
        fixes = f ? [f] : [];
      } else {
        const parsed = fixesFromJson(body);
        if (parsed === null) return reply(400, { error: "bad data" });
        fixes = parsed;
      }
    }
  }

  const res = await ingest(token, fixes, ip);
  switch (res.status) {
    case "ok": return reply(200, { ok: true, rows: res.rows ?? 0 });
    case "unknown": noteMiss(ip); return reply(401, { error: "unknown tracker" });
    case "rate": return reply(429, { error: "slow down" });
    case "bad": return reply(400, { error: "bad data" });
    default: return reply(503, { error: "try again" });
  }
}

export const POST = handle;
export const GET = handle;
