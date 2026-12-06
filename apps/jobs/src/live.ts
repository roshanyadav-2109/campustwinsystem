// Live: the open browsers of the suite, for "something changed" signals (migration 0835) instead of polling.
//  - wss://live.campustwin.org/ws, sign-in token as the second subprotocol (never in the address). The token is checked here
//    (signature against the sign-in service's public keys; an older-style token is asked of the sign-in service itself), the
//    page must be on a *.campustwin.org host, and the connection goes to the person's shard (a Live object; LIVE_SHARDS).
//  - The object keeps its sockets hibernating (no cost while quiet), tagged with the person's id; a socket may also open up to
//    64 topics ({"sub": [...]}, {"unsub": [...]}), e.g. the TALK thread on screen.
//  - The relay pushes signals: one for people goes to their sockets only; an open-topic one to the sockets that opened it.
//    A browser gets {"t": [topics]} and re-reads with its own sign-in. Every 30 s the relay's heartbeat push sends {"hb": 1}
//    to every socket: a browser that hears nothing for 90 s goes back to its ordinary polling until it does.
//  - "ping" is answered "pong" by Cloudflare itself, without waking the object.
import { DurableObject } from "cloudflare:workers";
import type { Env } from "./env.ts";
import { b64urlBytes, tokenClaims, topicOk, type LiveEvent } from "./logic.ts";

type Attachment = { uid: string; topics: string[] };
const MAX_TOPICS = 64;

export class Live extends DurableObject<Env> {
  private index: Map<string, Set<WebSocket>> | null = null;
  private relayAt = 0;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  private topics(): Map<string, Set<WebSocket>> {
    if (!this.index) {
      this.index = new Map();
      for (const ws of this.ctx.getWebSockets()) {
        for (const t of (ws.deserializeAttachment() as Attachment | null)?.topics ?? []) this.link(t, ws);
      }
    }
    return this.index;
  }
  private link(t: string, ws: WebSocket) {
    const m = this.index!;
    const s = m.get(t);
    if (s) s.add(ws); else m.set(t, new Set([ws]));
  }
  private unlink(ws: WebSocket, topics: string[]) {
    if (!this.index) return;
    for (const t of topics) { const s = this.index.get(t); if (s) { s.delete(ws); if (!s.size) this.index.delete(t); } }
  }

  async fetch(req: Request): Promise<Response> {
    const path = new URL(req.url).pathname;
    if (path === "/ws") {
      const uid = req.headers.get("x-live-user") ?? "";
      if (!/^[0-9a-f-]{36}$/.test(uid) || req.headers.get("upgrade")?.toLowerCase() !== "websocket") return new Response("Bad request", { status: 400 });
      const [client, server] = Object.values(new WebSocketPair());
      this.ctx.acceptWebSocket(server, [uid]);
      server.serializeAttachment({ uid, topics: [] } satisfies Attachment);
      if (Date.now() - this.relayAt < 45_000) server.send(JSON.stringify({ hb: 1 }));
      return new Response(null, { status: 101, webSocket: client, headers: { "sec-websocket-protocol": "eternity-live" } });
    }
    if (path === "/push" && req.method === "POST") {
      const { events, hb } = (await req.json()) as { events: LiveEvent[]; hb?: boolean };
      this.relayAt = Date.now();
      const out = new Map<WebSocket, Set<string>>();
      const add = (ws: WebSocket, t: string) => { const s = out.get(ws); if (s) s.add(t); else out.set(ws, new Set([t])); };
      for (const e of events ?? []) {
        if (Array.isArray(e.u)) { for (const u of e.u) for (const ws of this.ctx.getWebSockets(u)) add(ws, e.t); }
        else for (const ws of this.topics().get(e.t) ?? []) add(ws, e.t);
      }
      // signals only to the sockets concerned; the heartbeat (every 30 s) to all
      let sent = 0;
      for (const ws of hb ? this.ctx.getWebSockets() : out.keys()) {
        const ts = out.get(ws);
        try { ws.send(JSON.stringify(ts ? { t: [...ts], hb: 1 } : { hb: 1 })); if (ts) sent++; } catch { /* closing */ }
      }
      return Response.json({ sockets: this.ctx.getWebSockets().length, sent });
    }
    if (path === "/count") return Response.json({ sockets: this.ctx.getWebSockets().length, relayAt: this.relayAt });
    return new Response("Not found", { status: 404 });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message !== "string" || message.length > 8000) return;
    let m: { sub?: unknown; unsub?: unknown };
    try { m = JSON.parse(message); } catch { return; }
    const a = (ws.deserializeAttachment() as Attachment | null) ?? { uid: "", topics: [] };
    const idx = this.topics();
    const add = (Array.isArray(m.sub) ? m.sub : []).filter(topicOk);
    const drop = new Set((Array.isArray(m.unsub) ? m.unsub : []).filter(topicOk));
    const next = [...new Set([...a.topics.filter((t) => !drop.has(t)), ...add])].slice(0, MAX_TOPICS);
    this.unlink(ws, a.topics.filter((t) => !next.includes(t)));
    for (const t of next) if (!idx.get(t)?.has(ws)) this.link(t, ws);
    ws.serializeAttachment({ uid: a.uid, topics: next } satisfies Attachment);
  }

  async webSocketClose(ws: WebSocket, code: number): Promise<void> {
    this.unlink(ws, (ws.deserializeAttachment() as Attachment | null)?.topics ?? []);
    try { ws.close(code === 1005 || code === 1006 ? 1000 : code, "bye"); } catch { /* already closed */ }
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    this.unlink(ws, (ws.deserializeAttachment() as Attachment | null)?.topics ?? []);
  }
}

// ---------- the sign-in token ----------

type Jwk = JsonWebKey & { kid?: string; alg?: string };
let jwks: { at: number; keys: Jwk[] } | null = null;

async function publicKeys(env: Env, fresh = false): Promise<Jwk[]> {
  if (fresh || !jwks || Date.now() - jwks.at > 600_000) {
    const r = await fetch(`${env.AUTH_URL}/.well-known/jwks.json`, { signal: AbortSignal.timeout(5000) });
    if (!r.ok) throw new Error(`jwks: HTTP ${r.status}`);
    jwks = { at: Date.now(), keys: ((await r.json()) as { keys: Jwk[] }).keys ?? [] };
  }
  return jwks.keys;
}

// The signed-in person's id, or null.
export async function personFromToken(token: string, env: Env): Promise<string | null> {
  const c = await verifiedClaims(token, env);
  return c ? (c.sub as string) : null;
}

/** The sign-in's whole payload, once its signature is checked (null: not a valid, unexpired signed-in person's token).
 *  The exam room passes it to the database as the data API would (migration 0845). */
export async function verifiedClaims(token: string, env: Env): Promise<Record<string, unknown> | null> {
  const c = tokenClaims(token, Date.now());
  if (!c) return null;
  const [h, p, s] = token.split(".");
  const payload = () => JSON.parse(new TextDecoder().decode(b64urlBytes(p))) as Record<string, unknown>;
  if (c.header.alg === "ES256") {
    let key = (await publicKeys(env)).find((k) => k.kid === c.header.kid && k.kty === "EC");
    if (!key) key = (await publicKeys(env, true)).find((k) => k.kid === c.header.kid && k.kty === "EC");
    if (!key) return null;
    const ck = await crypto.subtle.importKey("jwk", { kty: "EC", crv: key.crv, x: key.x, y: key.y }, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    const ok = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, ck, b64urlBytes(s), new TextEncoder().encode(`${h}.${p}`));
    return ok ? payload() : null;
  }
  // an older token (signed with the shared secret this Worker does not hold): the sign-in service answers for it
  const r = await fetch(`${env.AUTH_URL}/user`, { headers: { apikey: env.ANON_KEY, authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(5000) });
  if (!r.ok) return null;
  const u = (await r.json()) as { id?: string };
  return u.id === c.sub ? payload() : null;
}
