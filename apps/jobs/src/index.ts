// eternity-jobs: the relay and the queue consumers that replaced the database's every-minute dispatchers (migration 0834), the
// live signals to open browsers (0835, src/live.ts) and, as they are built, the other Durable Objects of
// docs/strategy/system-design-for-scale.md. Public address: only wss://live.campustwin.org/ws. eternity-watch reads /status
// through a service binding.
import { alerts, dead, files, notify, punches, webhooks, type Upload } from "./consumers.ts";
import type { BlockJob } from "./files.ts";
import type { Env } from "./env.ts";
import { Live, personFromToken } from "./live.ts";
import { originOk, shardCount, shardOf, tokenFromProtocols, type NotifyItem, type WebhookItem } from "./logic.ts";
import { Relay } from "./relay.ts";

export { Live, Relay };

const relay = (env: Env) => env.RELAY.get(env.RELAY.idFromName("main"));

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
    // through the service binding only (no route reaches these)
    if (url.hostname !== `live.${env.BASE_DOMAIN}`) {
      if (url.pathname === "/status") return relay(env).fetch("https://relay/status");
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
