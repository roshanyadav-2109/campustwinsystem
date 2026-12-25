// Rate limits at the edge (docs/strategy/system-design-for-scale.md §7: sign-in, OTP, signup, set-password, public forms,
// /api/v1, /api/gps, /iclock). Every product Worker's entry (cf-worker.ts) asks here before Next.js runs, using Cloudflare's
// rate-limit bindings (wrangler.jsonc "ratelimits", the same four in every product, so a person's count is shared across the
// suite). Counts are per Cloudflare location and approximate; the limits are set for a whole school behind one address
// (sign-in: 1,200 posts a minute, about 600 people signing in with a second step, e.g. a campus at an exam's start; guessing
// passwords is stopped by the per-account lockouts in the database, not here).
// Anything unknown, or a limiter that fails, lets the request through: a limiter must never take a product down.
export type Limiter = { limit(o: { key: string }): Promise<{ success: boolean }> };
export type LimitEnv = { RL_SIGNIN?: Limiter; RL_FORMS?: Limiter; RL_API?: Limiter; RL_DEVICE?: Limiter };
export type Rule = { binding: keyof LimitEnv; key: string };

// The pages whose form signs someone in or proves who they are (server actions POST to the page's own address).
const SIGNIN = /^\/(login|signup|set-password|pin|two-step|fingerprint|verify-2step|setup-2step|forgot-password|reset-password)(\/|$)/;
// The session cookie of the sign-in service (sb-<ref>-auth-token, possibly split into .0, .1).
const SESSION = /(^|;\s*)sb-[a-z0-9]+-auth-token(\.\d+)?=/;

async function digest(s: string): Promise<string> {
  const b = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
  return Array.from(b.slice(0, 12), (x) => x.toString(16).padStart(2, "0")).join("");
}

// Which limit a request counts against, and under what key; null = none.
export async function ruleFor(req: Request): Promise<Rule | null> {
  const url = new URL(req.url);
  const p = url.pathname;
  const ip = req.headers.get("cf-connecting-ip") ?? "";
  // public API: per key (only a digest of it is used), or per address when there is none
  if (p.startsWith("/api/v1/")) {
    const auth = req.headers.get("authorization");
    return { binding: "RL_API", key: auth ? `api:${await digest(auth)}` : `api-ip:${ip}` };
  }
  // devices: GPS trackers per tracker (or address), attendance machines per serial number, punch links per address
  if (p === "/api/gps" || p.startsWith("/api/gps/")) {
    // per tracker, by its secret (only a digest is used) from the address or the Authorization header. A tracker that sends it
    // only inside the body (Traccar Client 9+) is not counted here: many may share one carrier address, and the database
    // already limits each tracker (migration 0423).
    const bearer = /^Bearer\s+(\S+)$/i.exec(req.headers.get("authorization")?.trim() ?? "")?.[1];
    const id = url.searchParams.get("token") ?? url.searchParams.get("id") ?? bearer ?? "";
    return id ? { binding: "RL_DEVICE", key: `gps:${await digest(id.toLowerCase())}` } : null;
  }
  if (p.startsWith("/iclock/")) {
    const sn = url.searchParams.get("SN") ?? url.searchParams.get("sn") ?? "";
    return { binding: "RL_DEVICE", key: sn ? `iclock:${sn.slice(0, 80)}` : `iclock-ip:${ip}` };
  }
  if (p.startsWith("/api/punch/")) return { binding: "RL_DEVICE", key: `punch:${ip}` };
  // public job applications (an ordinary POST, not a server action)
  if (req.method === "POST" && /^\/careers\/[^/]+\/apply$/.test(p)) return { binding: "RL_FORMS", key: `forms:${ip}` };
  // the marketing site's "Request a demo" form, posted straight to the console host (src/app/api/lead-intake)
  if (req.method === "POST" && p === "/api/lead-intake") return { binding: "RL_FORMS", key: `forms:${ip}` };
  // Eternity Admissions lead feeds (apps/admissions/src/app/api/leads): per address, like a public form
  if (req.method === "POST" && p === "/api/leads") return { binding: "RL_FORMS", key: `forms:${ip}` };
  // forms (Next.js server actions): sign-in pages per address; other forms per address only when signed out (public forms)
  if (req.method === "POST" && req.headers.has("next-action")) {
    if (SIGNIN.test(p)) return { binding: "RL_SIGNIN", key: `signin:${ip}` };
    if (!SESSION.test(req.headers.get("cookie") ?? "")) return { binding: "RL_FORMS", key: `forms:${ip}` };
  }
  return null;
}

// A 429 answer when the request is over its limit, else null (go on).
export async function limited(req: Request, env: LimitEnv): Promise<Response | null> {
  try {
    const rule = await ruleFor(req);
    const lim = rule ? env[rule.binding] : undefined;
    if (!rule || !lim) return null;
    const { success } = await lim.limit({ key: rule.key });
    if (success) return null;
    return new Response("Too many requests. Please wait a minute and try again.", {
      status: 429, headers: { "retry-after": "60", "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
    });
  } catch {
    return null;
  }
}
