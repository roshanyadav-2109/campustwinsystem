// An institution's own web address for CampusTwin or Placement (migration 0901): erp.youruni.ac.in -> that university's
// CampusTwin, placements.youruni.ac.in -> its Placement. Office products stay on *.campustwin.org.
//
// Plain fetch and WebCrypto only (no Next.js), so the Worker entry (cf-worker.ts) and the app share it.
// Placement keeps a verbatim copy at apps/placement/src/lib/custom-hosts.ts (its build cannot import from here): change both.
//
//   - look-up: which institution a custom host belongs to (public.web_address_lookup), cached per Worker copy
//   - registry: the Worker entry records the answer on globalThis before Next.js runs, so slugFromHost() (sync) knows it
//   - sign-in hand-back: a one-time code; the session is sealed with the code, the database keeps only a hash of it
//   - Cloudflare for SaaS: register / check / remove the custom hostname and its Worker route
//   - main address: the institution chose its own address and it is live (links, "send visitors of ours to yours")

export const BASE_DOMAIN = process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org";
/** What the institution's IT points its CNAME at (a proxied record in our zone, also the fallback origin). */
export const CNAME_TARGET = `customers.${BASE_DOMAIN}`;
export type Product = "campustwin" | "placement";
export type HostInfo = { product: Product; status: "checking" | "live"; slug: string | null; org: string | null; university: boolean };
export const SLUG_COOKIE = "ct_slug";
// The database's public address and anon key (the same defaults as src/lib/supabase/config.ts): the Worker entry runs before
// the app has its environment, and these are browser-safe by design.
export const PUBLIC_SUPABASE = {
  url: process.env.NEXT_PUBLIC_SUPABASE_URL || "https://uiakimzaixtfcklqlwqz.campustwin.org",
  anon: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    || "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVpYWtpbXphaXh0ZmNrbHFsd3F6Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU0MzgwOTksImV4cCI6MjExMTAxNDA5OX0.Kl_0PomRuVoe-Wr31kQPNMATqdGF82kbZtEtAlUwumg",
};

/** Our own addresses (and local ones): never looked up. */
export function isOurHost(host: string | null | undefined): boolean {
  const h = (host ?? "").split(":")[0].toLowerCase();
  return !h || h === BASE_DOMAIN || h.endsWith("." + BASE_DOMAIN) || h === "localhost" || /^[0-9.]+$/.test(h) || h.endsWith(".workers.dev");
}

function cleanHost(host: string | null | undefined): string {
  return (host ?? "").split(":")[0].toLowerCase().replace(/\.$/, "");
}

// ------------------------------------------------------------------ registry (one per Worker copy, shared by entry and app)
type Reg = Map<string, HostInfo>;
function registry(): Reg {
  const g = globalThis as unknown as { __ctCustomHosts?: Reg };
  return (g.__ctCustomHosts ??= new Map());
}
export function rememberHost(host: string, info: HostInfo) { registry().set(cleanHost(host), info); }
/** What the Worker entry found for this host on this request (undefined: not a custom host, or not looked up). */
export function knownHost(host: string | null | undefined): HostInfo | undefined {
  return registry().get(cleanHost(host));
}

// ------------------------------------------------------------------ look-ups (anon key: public facts only)
type Cached<T> = { at: number; ttl: number; v: Promise<T> };
const lookups = new Map<string, Cached<HostInfo | null>>();
const mains = new Map<string, Cached<{ host: string; send: boolean } | null>>();
function cached<T>(map: Map<string, Cached<T>>, key: string, load: () => Promise<T>, ttl: (v: T) => number): Promise<T> {
  const hit = map.get(key);
  if (hit && Date.now() - hit.at < hit.ttl) return hit.v;
  const entry: Cached<T> = { at: Date.now(), ttl: 15_000, v: load() };
  entry.v.then((v) => { entry.ttl = ttl(v); }, () => { if (map.get(key) === entry) map.delete(key); });
  map.set(key, entry);
  if (map.size > 500) map.delete(map.keys().next().value as string);
  return entry.v;
}

async function rpc<T>(supabaseUrl: string, anonKey: string, fn: string, body: unknown): Promise<T | null> {
  const r = await fetch(`${supabaseUrl}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error(`${fn} ${r.status}`);
  return (await r.json()) as T | null;
}

/** Which institution a custom host belongs to (live or being checked). Cached 60 s (an unknown host 20 s). */
export function lookupHost(host: string, supabaseUrl: string, anonKey: string, fresh = false): Promise<HostInfo | null> {
  const h = cleanHost(host);
  if (isOurHost(h)) return Promise.resolve(null);
  if (fresh) lookups.delete(h);
  return cached(lookups, h, () => rpc<HostInfo>(supabaseUrl, anonKey, "web_address_lookup", { p_host: h }), (v) => (v ? 60_000 : 20_000));
}

/** The institution's main address when it chose its own and it is live; null = ours. ref: CampusTwin slug / Placement org id.
 *  Cached 30 s per Worker copy, so switching back to ours reaches every copy within half a minute. */
export function mainAddress(product: Product, ref: string, supabaseUrl: string, anonKey: string): Promise<{ host: string; send: boolean } | null> {
  if (!ref) return Promise.resolve(null);
  return cached(mains, `${product}:${ref}`, () => rpc<{ host: string; send: boolean }>(supabaseUrl, anonKey, "web_address_main", { p_product: product, p_ref: ref }), () => 30_000);
}

// ------------------------------------------------------------------ the Worker entry
const NOT_SET_UP = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Not set up</title>
<body style="font:15px system-ui,sans-serif;color:#1f2937;display:grid;place-items:center;min-height:90vh;margin:0">
<div style="max-width:420px;padding:24px;text-align:center"><h1 style="font-size:20px">This address is not set up yet</h1>
<p>If it is your institution's address, its main admin can check it in Settings.</p></div></body>`;

const SKIP_SEND = /^\/(auth|api|files|set-password|_next|verify-2step|setup-2step|two-step|device)(\/|$)/;

/** The short page for a custom host that is not (or no longer) registered. */
export function notSetUp(): Response {
  return new Response(NOT_SET_UP, { status: 404, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}

/**
 * Before Next.js runs. On a custom host: the host must be registered, else a short "not set up" page; the answer is recorded
 * for slugFromHost(). Every custom host reaches CampusTwin's Worker first (one "*\/*" route on the zone: wrangler deploy
 * replaces a Worker's routes, so per-address routes would not survive a deploy); a Placement address is then handed to the
 * Placement Worker over a service binding, so the answer is that product's name. On our own CampusTwin address: page loads
 * go to the institution's own address when it asked for that ("send visitors of our address to yours").
 * Returns a response to send, another product's name to hand the request to, or null to carry on.
 * Any failure carries on: an address look-up must never take a product down.
 */
export async function customHostGate(req: Request, product: Product, supabaseUrl: string, anonKey: string): Promise<Response | Product | null> {
  try {
    const url = new URL(req.url);
    const host = cleanHost(url.hostname);
    if (isOurHost(host)) {
      if (product !== "campustwin" || req.method !== "GET" || SKIP_SEND.test(url.pathname) || req.headers.get("rsc")) return null;
      if (!(req.headers.get("accept") ?? "").includes("text/html")) return null;
      const sub = host.endsWith("." + BASE_DOMAIN) ? host.slice(0, -(BASE_DOMAIN.length + 1)) : "";
      const slug = sub.split(".").pop() ?? "";
      if (!slug || slug === "www" || slug === "console" || sub.includes(".")) return null;
      const m = await mainAddress("campustwin", slug, supabaseUrl, anonKey);
      return m?.send ? Response.redirect(`https://${m.host}${url.pathname}${url.search}`, 302) : null;
    }
    const info = await lookupHost(host, supabaseUrl, anonKey);
    if (!info) return notSetUp();
    if (info.product !== product) return info.product;
    rememberHost(host, info);
    return null;
  } catch (e) {
    console.error("[custom-host] gate", String(e).slice(0, 160));
    return null;
  }
}

/** On a custom CampusTwin host, the browser learns the institution's slug from a cookie (its code cannot look it up). */
export function withSlugCookie(req: Request, res: Response): Response {
  const info = knownHost(new URL(req.url).hostname);
  if (!info || info.product !== "campustwin" || !info.slug) return res;
  const have = /(?:^|;\s*)ct_slug=([^;]*)/.exec(req.headers.get("cookie") ?? "")?.[1];
  if (have === info.slug) return res;
  const out = new Response(res.body, res);
  out.headers.append("set-cookie", `${SLUG_COOKIE}=${info.slug}; Path=/; Secure; SameSite=Lax; Max-Age=31536000`);
  return out;
}

// ------------------------------------------------------------------ sign-in hand-back
const enc = new TextEncoder();
const b64u = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
async function sha(s: string): Promise<Uint8Array> { return new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(s))); }
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
async function keyOf(code: string) { return crypto.subtle.importKey("raw", (await sha("key:" + code)) as BufferSource, "AES-GCM", false, ["encrypt", "decrypt"]); }

export const CODE_RE = /^[A-Za-z0-9_-]{43}$/;
export type Handoff = { access_token: string; refresh_token: string; next: string };

/** A new code, the id the database keeps (a hash of it) and the session sealed with it. */
export async function sealHandoff(h: Handoff): Promise<{ code: string; id: string; sealed: string }> {
  const code = b64u(crypto.getRandomValues(new Uint8Array(32)));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await keyOf(code), enc.encode(JSON.stringify(h))));
  const all = new Uint8Array(iv.length + ct.length); all.set(iv); all.set(ct, iv.length);
  return { code, id: hex(await sha("id:" + code)), sealed: b64u(all) };
}
export async function handoffId(code: string): Promise<string> { return hex(await sha("id:" + code)); }
export async function openHandoff(sealed: string, code: string): Promise<Handoff | null> {
  try {
    const all = unb64u(sealed);
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: all.slice(0, 12) }, await keyOf(code), all.slice(12));
    const h = JSON.parse(new TextDecoder().decode(pt)) as Handoff;
    return typeof h.access_token === "string" && typeof h.refresh_token === "string" ? h : null;
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------ Cloudflare for SaaS (server only: needs CF_HOSTNAMES_TOKEN)
// Token: Zone > SSL and Certificates: Edit on campustwin.org only (Workers Routes: Edit too, only to remove routes made earlier).
// Routing needs nothing per address: the zone's "*\/*" route sends every custom host to CampusTwin's Worker (see the gate).
type CfEnv = { token?: string; zone?: string };
function cfEnv(): Required<CfEnv> | null {
  const token = process.env.CF_HOSTNAMES_TOKEN;
  const zone = process.env.CF_ZONE_ID || "050ebc71dec593c3b2c7f69399edf411";
  return token ? { token, zone } : null;
}
type CfRes<T> = { success: boolean; result: T; errors?: { code: number; message: string }[] };
async function cf<T>(e: Required<CfEnv>, method: string, path: string, body?: unknown): Promise<CfRes<T>> {
  const r = await fetch(`https://api.cloudflare.com/client/v4/zones/${e.zone}${path}`, {
    method, headers: { Authorization: `Bearer ${e.token}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined,
  });
  return (await r.json().catch(() => ({ success: false, result: null, errors: [{ code: r.status, message: "bad answer" }] }))) as CfRes<T>;
}
const cfErr = (r: CfRes<unknown>) => (r.errors ?? []).map((x) => `${x.code} ${x.message}`).join("; ").slice(0, 280) || "Cloudflare refused";
// 1404 / 1456: Cloudflare for SaaS is not switched on for the zone yet (owner: dashboard, see report)
const notEnabled = (r: CfRes<unknown>) => (r.errors ?? []).some((x) => x.code === 1404 || x.code === 1456);

type CfHost = { id: string; hostname: string; status: string; ssl?: { status?: string; validation_errors?: { message: string }[] }; verification_errors?: string[] };

/** Does the address's DNS point at us yet (a CNAME to CNAME_TARGET)? Asked over DNS-over-HTTPS. */
export async function dnsPointsToUs(host: string): Promise<boolean> {
  try {
    const r = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=CNAME`, { headers: { accept: "application/dns-json" } });
    const j = (await r.json()) as { Answer?: { type: number; data: string }[] };
    return (j.Answer ?? []).some((a) => a.type === 5 && a.data.toLowerCase().replace(/\.$/, "") === CNAME_TARGET);
  } catch {
    return false;
  }
}

export type CfOutcome = { status: "waiting" | "checking" | "live" | "failed"; cfId: string | null; routeId: string | null; error: string | null };

/**
 * Register the address with Cloudflare when it is not yet (a custom hostname, certificate by HTTP validation), then read where
 * it stands. Never throws.
 */
export async function cfRegisterAndCheck(row: { hostname: string; product: Product; cf_id: string | null; cf_route_id: string | null }): Promise<CfOutcome> {
  const pointing = await dnsPointsToUs(row.hostname);
  const e = cfEnv();
  let cfId = row.cf_id;
  const routeId = row.cf_route_id;
  const waiting = (error: string | null): CfOutcome => ({ status: pointing ? "checking" : "waiting", cfId, routeId, error });
  if (!e) return waiting("not_ready");
  try {
    if (!cfId) {
      const made = await cf<CfHost>(e, "POST", "/custom_hostnames", { hostname: row.hostname, ssl: { method: "http", type: "dv", settings: { min_tls_version: "1.2" } } });
      if (made.success) cfId = made.result.id;
      else {
        if (notEnabled(made)) return waiting("not_ready");
        const found = await cf<CfHost[]>(e, "GET", `/custom_hostnames?hostname=${encodeURIComponent(row.hostname)}`);
        const same = found.success ? found.result.find((x) => x.hostname === row.hostname) : undefined;
        if (!same) return { status: "failed", cfId: null, routeId, error: cfErr(made) };
        cfId = same.id;
      }
    }
    const got = await cf<CfHost>(e, "GET", `/custom_hostnames/${cfId}`);
    if (!got.success) return waiting(cfErr(got));
    const h = got.result;
    const ssl = h.ssl?.status ?? "";
    if (h.status === "active" && ssl === "active") return { status: "live", cfId, routeId, error: null };
    if (h.status === "blocked" || ssl === "validation_timed_out" || ssl === "expired") {
      return { status: "failed", cfId, routeId, error: (h.ssl?.validation_errors?.[0]?.message ?? h.verification_errors?.[0] ?? `${h.status} / ${ssl}`).slice(0, 280) };
    }
    return waiting(null);
  } catch (err) {
    return waiting(String(err).slice(0, 200));
  }
}

/** Remove a replaced or removed address from Cloudflare (both best effort). */
export async function cfRemove(cfId: string | null | undefined, routeId: string | null | undefined): Promise<boolean> {
  const e = cfEnv();
  if (!e) return !cfId && !routeId;
  let ok = true;
  try { if (routeId) ok = (await cf(e, "DELETE", `/workers/routes/${routeId}`)).success && ok; } catch { ok = false; }
  try { if (cfId) ok = (await cf(e, "DELETE", `/custom_hostnames/${cfId}`)).success && ok; } catch { ok = false; }
  return ok;
}
