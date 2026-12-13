import { NextResponse, after, type NextRequest } from "next/server";
import { createHash } from "node:crypto";
import { intake, feeGate, feeRecord } from "@/lib/sales";
import { lookupAverageFee, feeLookupAvailable } from "@/lib/fee-lookup";

// The marketing site's "Request a demo" form (migration 1000): creates a lead in the company console.
// Protection: CORS for the marketing site only, a honeypot, Cloudflare Turnstile, the edge limit (src/core/edge-limits.ts),
// and the database's own limits (5 an hour per address, 3 a day per email) and DPDP consent rule.
const ORIGINS = new Set(["https://eternity.campustwin.org", "https://campustwin.org", "https://www.campustwin.org"]);
const cors = (origin: string | null): Record<string, string> =>
  origin && ORIGINS.has(origin)
    ? { "access-control-allow-origin": origin, "access-control-allow-methods": "POST, OPTIONS", "access-control-allow-headers": "content-type", "access-control-max-age": "86400", vary: "Origin" }
    : { vary: "Origin" };
const reply = (body: Record<string, unknown>, status: number, origin: string | null) =>
  NextResponse.json(body, { status, headers: { ...cors(origin), "cache-control": "no-store" } });

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: cors(req.headers.get("origin")) });
}

async function turnstileOk(token: string, ip: string): Promise<boolean> {
  const secret = process.env.TURNSTILE_SECRET;
  if (!secret || !token) return false; // no secret set = closed, never open
  try {
    const r = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ secret, response: token, remoteip: ip }), signal: AbortSignal.timeout(8000),
    });
    return ((await r.json()) as { success?: boolean }).success === true;
  } catch { return false; }
}

export async function POST(req: NextRequest) {
  const origin = req.headers.get("origin");
  if (!origin || !ORIGINS.has(origin)) return reply({ error: "Not allowed." }, 403, origin);
  let b: Record<string, unknown>;
  try { b = (await req.json()) as Record<string, unknown>; } catch { return reply({ error: "Bad request." }, 400, origin); }
  if (typeof b !== "object" || b === null) return reply({ error: "Bad request." }, 400, origin);
  const s = (k: string, n: number) => (typeof b[k] === "string" ? (b[k] as string).slice(0, n) : "");
  // honeypot: a bot fills it; answer as if it worked, store nothing
  if (s("_honey", 50)) return reply({ ok: true }, 200, origin);
  const ip = req.headers.get("cf-connecting-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  if (!(await turnstileOk(s("token", 2100), ip))) return reply({ error: "Could not confirm you are not a robot. Please reload and try again." }, 400, origin);
  const ipHash = createHash("sha256").update("lead-intake:" + ip).digest("hex").slice(0, 32);
  const r = await intake({
    name: s("name", 120), organisation: s("organisation", 160), email: s("email", 200), phone: s("phone", 40), products: s("products", 200),
    type: s("type", 12), students: s("students", 8), consent: b.consent === true, page: s("page", 200),
  }, ipHash);
  if (r.error || !r.id) return reply({ error: r.error ?? "Could not save." }, r.limited ? 429 : 400, origin);
  const id = r.id;
  // the one automatic fee lookup on a new request (the database allows it once per lead and within the hourly limit)
  if (feeLookupAvailable()) {
    after(async () => {
      const g = await feeGate(null, id);
      if (g.error || !g.institution) return;
      const sug = await lookupAverageFee(g.institution, g.type ?? "college", g.city ?? null, g.state ?? null);
      await feeRecord(null, id, { value: sug.value, detail: sug.detail, sources: sug.sources, confidence: sug.confidence, model: sug.model, error: sug.error, tokens_in: sug.tokens_in, tokens_out: sug.tokens_out });
    });
  }
  return reply({ ok: true }, 200, origin);
}
