// eternity-jobs: the relay and the queue consumers that replaced the database's every-minute dispatchers (migration 0834), and,
// as they are built, the other Durable Objects of docs/strategy/system-design-for-scale.md. No public address: eternity-watch
// reads /status through a service binding.
import { alerts, dead, notify, webhooks } from "./consumers.ts";
import type { Env } from "./env.ts";
import type { NotifyItem, WebhookItem } from "./logic.ts";
import { Relay } from "./relay.ts";

export { Relay };

const relay = (env: Env) => env.RELAY.get(env.RELAY.idFromName("main"));

export default {
  // Every minute: make sure the relay's alarm is set (it re-arms itself every tick; this covers a lost alarm).
  async scheduled(_c: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(relay(env).fetch("https://relay/kick"));
  },

  async fetch(req: Request, env: Env): Promise<Response> {
    const path = new URL(req.url).pathname;
    if (path === "/status") return relay(env).fetch("https://relay/status");
    return new Response("Not found", { status: 404 });
  },

  async queue(batch: MessageBatch<unknown>, env: Env): Promise<void> {
    switch (batch.queue) {
      case "eternity-webhooks": return webhooks(batch as MessageBatch<WebhookItem>, env);
      case "eternity-notify": return notify(batch as MessageBatch<NotifyItem>, env);
      case "eternity-transport-alerts": return alerts(batch, env);
      case "eternity-dead": return dead(batch, env);
      default: console.error(`no consumer for ${batch.queue}`); batch.retryAll({ delaySeconds: 60 });
    }
  },
} satisfies ExportedHandler<Env>;
