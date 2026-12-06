// Eternity watch: the outside view of Eternity Suite. Every minute (cron) it opens every product's sign-in page and the
// database API from Cloudflare's network, reads the Hostinger server's own report (heartbeat), keeps the state in KV and
// sends an alert when something has failed two minutes in a row, and again when it is back. status.campustwin.org shows
// the public part (up or down per product, never internals).
import { EmailMessage } from "cloudflare:email";
import { alertText, constantTimeEqual, heartbeatResult, step, type Alert, type Check, type Heartbeat, type Result, type State } from "./logic";

type KV = { get(k: string): Promise<string | null>; put(k: string, v: string, o?: { expirationTtl?: number }): Promise<void> };
type Mailer = { send(m: EmailMessage): Promise<void> };
export interface Env {
  STATE: KV;
  MAIL?: Mailer;          // send_email binding (Cloudflare Email Routing); alerts go out only once ALERT_TO is verified there
  ALERT_FROM?: string;
  ALERT_TO?: string;
  ALERT_WEBHOOK?: string; // optional: also POST alerts as JSON here
  API_URL: string;
  ANON_KEY: string;
  HEARTBEAT_TOKEN: string;
}

const SITES: { name: string; label: string; url: string }[] = [
  { name: "home", label: "campustwin.org", url: "https://campustwin.org/" },
  { name: "campustwin", label: "CampusTwin", url: "https://demo.campustwin.org/login" },
  { name: "hrms", label: "HRMS", url: "https://hrms.campustwin.org/login" },
  { name: "finance", label: "Finance", url: "https://finance.campustwin.org/login" },
  { name: "alumni", label: "Alumni", url: "https://alumni.campustwin.org/login" },
  { name: "desk", label: "Desk", url: "https://desk.campustwin.org/login" },
  { name: "ops", label: "Ops", url: "https://ops.campustwin.org/login" },
  { name: "placement", label: "Placement", url: "https://placement.campustwin.org/login" },
];
const CHECKS: Check[] = [
  ...SITES.map((s) => ({ name: s.name, label: s.label, public: true })),
  { name: "signin", label: "Sign-in service", public: true },
  { name: "data", label: "Database API", public: true },
  { name: "server", label: "Database server", public: true },
];

async function probe(name: string, url: string, init: RequestInit, want: (r: Response, body: string) => string | null): Promise<Result> {
  const t = Date.now();
  try {
    const r = await fetch(url, { ...init, signal: AbortSignal.timeout(10_000), redirect: "manual", cf: { cacheTtl: 0 } } as RequestInit);
    const body = await r.text();
    const ms = Date.now() - t;
    const bad = want(r, body);
    if (bad) return { name, ok: false, ms, detail: bad };
    if (ms > 8000) return { name, ok: false, ms, detail: `answered, but in ${ms} ms` };
    return { name, ok: true, ms, detail: `${r.status} in ${ms} ms` };
  } catch (e) {
    return { name, ok: false, ms: Date.now() - t, detail: `no answer: ${(e as Error).message}`.slice(0, 200) };
  }
}

async function runChecks(env: Env, now: Date): Promise<Result[]> {
  const key = { apikey: env.ANON_KEY, authorization: `Bearer ${env.ANON_KEY}` };
  const ua = { "user-agent": "eternity-watch" };
  const results = await Promise.all([
    ...SITES.map((s) => probe(s.name, s.url, { headers: ua }, (r, b) =>
      r.status !== 200 ? `HTTP ${r.status}` : b.length < 500 ? `page too short (${b.length} bytes)` : null)),
    probe("signin", `${env.API_URL}/auth/v1/health`, { headers: { ...ua, ...key } }, (r) => (r.status === 200 ? null : `HTTP ${r.status}`)),
    // One small read through the data API as an anonymous visitor (the sign-in pages make the same one): proves the gateway,
    // PostgREST, its connection pool and the database answer.
    probe("data", `${env.API_URL}/rest/v1/school?select=id&limit=1`, { headers: { ...ua, ...key } }, (r, b) =>
      r.status !== 200 ? `HTTP ${r.status}: ${b.slice(0, 120)}` : b.trim().startsWith("[") ? null : "not a list"),
  ]);
  const hb = await env.STATE.get("heartbeat");
  results.push(heartbeatResult(hb ? (JSON.parse(hb) as Heartbeat) : null, now));
  return results;
}

async function sendAlerts(env: Env, alerts: Alert[]): Promise<void> {
  if (!alerts.length) return;
  const { subject, body } = alertText(alerts);
  console.log(`ALERT ${subject}\n${body}`);
  const jobs: Promise<unknown>[] = [];
  if (env.MAIL && env.ALERT_TO && env.ALERT_FROM) {
    const raw = [
      `From: Eternity watch <${env.ALERT_FROM}>`,
      `To: ${env.ALERT_TO}`,
      `Subject: ${subject}`,
      `Message-ID: <${crypto.randomUUID()}@${env.ALERT_FROM.split("@")[1]}>`,
      `Date: ${new Date().toUTCString()}`,
      "MIME-Version: 1.0",
      "Content-Type: text/plain; charset=utf-8",
      "",
      body,
    ].join("\r\n");
    jobs.push(env.MAIL.send(new EmailMessage(env.ALERT_FROM, env.ALERT_TO, raw)).catch((e) => console.log(`alert email failed: ${e}`)));
  }
  if (env.ALERT_WEBHOOK) {
    jobs.push(fetch(env.ALERT_WEBHOOK, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ subject, body, alerts }) })
      .catch((e) => console.log(`alert webhook failed: ${e}`)));
  }
  await Promise.all(jobs);
}

async function tick(env: Env): Promise<void> {
  const now = new Date();
  const prevRaw = await env.STATE.get("state");
  const prev = prevRaw ? (JSON.parse(prevRaw) as State) : null;
  const results = await runChecks(env, now);
  const { state, alerts } = step(prev, results, CHECKS, now);
  await env.STATE.put("state", JSON.stringify(state));
  await sendAlerts(env, alerts);
}

function publicStatus(state: State | null) {
  return CHECKS.filter((c) => c.public).map((c) => {
    const s = state?.checks[c.name];
    // Public view: up, slow or down, and since when. Details (errors, server facts) stay private.
    return { name: c.name, label: c.label, up: s ? s.ok || s.fails < 2 : null, since: s?.since ?? null, ms: s?.ms ?? null };
  });
}

function page(state: State | null): string {
  const rows = publicStatus(state);
  const allUp = rows.every((r) => r.up);
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
  const li = rows.map((r) => `<li><span class="dot ${r.up === null ? "unk" : r.up ? "up" : "down"}"></span>${esc(r.label)}` +
    `<span class="st">${r.up === null ? "not checked yet" : r.up ? "Operational" : "Down since " + esc(new Date(r.since!).toUTCString())}</span></li>`).join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>CampusTwin status</title><meta http-equiv="refresh" content="60"><style>
body{font:16px/1.5 system-ui,-apple-system,Segoe UI,sans-serif;max-width:640px;margin:48px auto;padding:0 20px;color:#111}
h1{font-size:22px;margin:0 0 4px}.sum{padding:14px 16px;border-radius:10px;margin:20px 0;font-weight:600}
.ok{background:#e8f7ee;color:#0b6b35}.bad{background:#fdecec;color:#9b1c1c}ul{list-style:none;padding:0;margin:0}
li{display:flex;align-items:center;gap:10px;padding:12px 0;border-bottom:1px solid #eee}.st{margin-left:auto;color:#555;font-size:14px}
.dot{width:10px;height:10px;border-radius:50%}.up{background:#16a34a}.down{background:#dc2626}.unk{background:#9ca3af}
small{color:#777}</style></head><body><h1>CampusTwin status</h1><small>Checked every minute from Cloudflare's network.
Last check: ${state ? esc(new Date(state.at).toUTCString()) : "none yet"}</small>
<div class="sum ${allUp ? "ok" : "bad"}">${allUp ? "All systems operational" : "Some systems are having problems"}</div><ul>${li}</ul></body></html>`;
}

export default {
  async scheduled(_c: unknown, env: Env, ctx: { waitUntil(p: Promise<unknown>): void }) {
    ctx.waitUntil(tick(env));
  },
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === "/heartbeat" && req.method === "POST") {
      const got = (req.headers.get("authorization") ?? "").replace(/^Bearer /, "");
      if (!env.HEARTBEAT_TOKEN || !constantTimeEqual(got, env.HEARTBEAT_TOKEN)) return new Response("no", { status: 401 });
      let hb: Heartbeat;
      try { hb = (await req.json()) as Heartbeat; } catch { return new Response("bad json", { status: 400 }); }
      if (!Array.isArray(hb.problems)) return new Response("bad report", { status: 400 });
      // The time is ours, not the server's: a server with a wrong clock cannot look fresh.
      hb.at = new Date().toISOString();
      await env.STATE.put("heartbeat", JSON.stringify(hb));
      return new Response("ok");
    }
    const raw = await env.STATE.get("state");
    const state = raw ? (JSON.parse(raw) as State) : null;
    if (url.pathname === "/status.json") {
      return Response.json({ at: state?.at ?? null, checks: publicStatus(state) }, { headers: { "cache-control": "no-store", "access-control-allow-origin": "*" } });
    }
    if (url.pathname === "/" ) return new Response(page(state), { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
    return new Response("Not found", { status: 404 });
  },
};
