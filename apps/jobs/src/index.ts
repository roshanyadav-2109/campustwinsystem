// eternity-jobs: the relay and the queue consumers that replaced the database's every-minute dispatchers (migration 0834), the
// live signals to open browsers (0835, src/live.ts) and, as they are built, the other Durable Objects of
// docs/strategy/system-design-for-scale.md, and the exam room (0845, src/exam.ts). Public addresses: wss://live.campustwin.org/ws
// and https://live.campustwin.org/exam. eternity-watch reads /status and the website asks for exam start places through
// service bindings.
import { alerts, dead, files, notify, punches, webhooks, type Upload } from "./consumers.ts";
import type { BlockJob } from "./files.ts";
import type { Env } from "./env.ts";
import { ExamGate, ExamRoom, parseCall, type RoomItem } from "./exam.ts";
import { Live, personFromToken, verifiedClaims } from "./live.ts";
import { originOk, shardCount, shardOf, tokenClaims, tokenFromProtocols, type NotifyItem, type WebhookItem } from "./logic.ts";
import { Relay } from "./relay.ts";

export { ExamGate, ExamRoom, Live, Relay };

const relay = (env: Env) => env.RELAY.get(env.RELAY.idFromName("main"));
const gate = (env: Env) => env.EXAM_GATE.get(env.EXAM_GATE.idFromName("start"));

// The request details the database reads from a call (the school choice, and the audit log's IP, country and browser).
const SENT_ON = ["x-campustwin-school", "cf-connecting-ip", "cf-ipcountry", "user-agent"];

// A student's exam call through the room (src/exam.ts). Anything the room cannot settle answers {fallback: true}: the page then
// makes the call directly.
async function examCall(req: Request, env: Env): Promise<Response> {
  const origin = req.headers.get("origin");
  if (!originOk(origin, env.BASE_DOMAIN)) return new Response("Forbidden", { status: 403 });
  const cors = { "access-control-allow-origin": origin!, vary: "origin", "access-control-allow-methods": "POST",
    "access-control-allow-headers": "authorization, content-type, x-campustwin-school", "access-control-max-age": "7200" };
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405, headers: cors });
  const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: { ...cors, "cache-control": "no-store" } });
  const text = await req.text();
  if (text.length > 64_000) return reply({ ok: false, error: "The answer is too long" }, 400);
  let call: ReturnType<typeof parseCall> = null;
  try { call = parseCall(JSON.parse(text)); } catch { /* not JSON */ }
  if (!call) return reply({ ok: false, error: "Bad request" }, 400);
  const auth = req.headers.get("authorization") ?? "";
  const token = /^Bearer [A-Za-z0-9._-]+$/.test(auth) ? auth.slice(7) : null;
  // only tokens whose signature this Worker checks itself (ES256); an older-style one would cost a sign-in service call per
  // save, so it goes the direct way
  const c = token && tokenClaims(token, Date.now())?.header.alg === "ES256" ? await verifiedClaims(token, env).catch(() => null) : null;
  if (!c) { console.log("exam room: sign-in not checked here (missing, expired, older style or bad): sent the direct way"); return reply({ fallback: true }); }
  const h: Record<string, string> = {};
  for (const k of SENT_ON) { const v = req.headers.get(k); if (v) h[k] = v.slice(0, 300); }
  const shards = Number.isInteger(Number(env.EXAM_SHARDS)) && Number(env.EXAM_SHARDS) >= 1 && Number(env.EXAM_SHARDS) <= 7 ? Number(env.EXAM_SHARDS) : 6;
  const room = env.EXAM_ROOM.get(env.EXAM_ROOM.idFromName(`room-${call.a % shards}`));
  try {
    return reply(await room.run({ ...call, c, h } satisfies RoomItem));
  } catch (e) {
    console.error(`exam room: ${(e as Error).message.slice(0, 200)}`);
    return reply({ fallback: true });
  }
}

export default {
  // Every minute: make sure the relay's alarm is set (it re-arms itself every tick; this covers a lost alarm).
  async scheduled(_c: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(relay(env).fetch("https://relay/kick"));
  },

  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    // live.campustwin.org/ws: a browser of the suite opening its live connection
    if (url.pathname === "/ws" && url.hostname === `live.${env.BASE_DOMAIN}`) {
      if (req.headers.get("upgrade")?.toLowerCase() !== "websocket") return new Response("Expected a WebSocket", { status: 426 });
      if (!originOk(req.headers.get("origin"), env.BASE_DOMAIN)) return new Response("Forbidden", { status: 403 });
      const token = tokenFromProtocols(req.headers.get("sec-websocket-protocol"));
      const uid = token ? await personFromToken(token, env).catch(() => null) : null;
      if (!uid) return new Response("Sign in again", { status: 401 });
      const shard = env.LIVE.get(env.LIVE.idFromName(`live-${shardOf(uid, shardCount(env.LIVE_SHARDS))}`));
      return shard.fetch("https://live/ws", { headers: { upgrade: "websocket", "x-live-user": uid } });
    }
    // live.campustwin.org/exam: a student's busy exam call through the exam room (0845)
    if (url.pathname === "/exam" && url.hostname === `live.${env.BASE_DOMAIN}`) return examCall(req, env);
    // through the service binding only (no route reaches these)
    if (url.hostname !== `live.${env.BASE_DOMAIN}`) {
      if (url.pathname === "/status") return relay(env).fetch("https://relay/status");
      // the website, before starting a room exam: a place (or {busy: true} after up to 25 s); then the place back
      if (url.pathname === "/exam/gate/acquire" && req.method === "POST") {
        const ticket = await gate(env).acquire(Number(url.searchParams.get("wait") ?? 25_000));
        return Response.json(ticket ? { ticket } : { busy: true });
      }
      if (url.pathname === "/exam/gate/release" && req.method === "POST") {
        const { ticket } = (await req.json().catch(() => ({}))) as { ticket?: unknown };
        return Response.json({ released: typeof ticket === "string" ? await gate(env).release(ticket) : false });
      }
      if (url.pathname === "/exam/gate/stats") return Response.json(await gate(env).stats());
    }
    return new Response("Not found", { status: 404 });
  },

  async queue(batch: MessageBatch<unknown>, env: Env): Promise<void> {
    switch (batch.queue) {
      case "eternity-webhooks": return webhooks(batch as MessageBatch<WebhookItem>, env);
      case "eternity-notify": return notify(batch as MessageBatch<NotifyItem>, env);
      case "eternity-transport-alerts": return alerts(batch, env);
      case "eternity-files": return files(batch as MessageBatch<{ blocks: BlockJob[] }>, env);
      case "eternity-punches": return punches(batch as MessageBatch<Upload>, env);
      case "eternity-dead": return dead(batch, env);
      default: console.error(`no consumer for ${batch.queue}`); batch.retryAll({ delaySeconds: 60 });
    }
  },
} satisfies ExportedHandler<Env>;
