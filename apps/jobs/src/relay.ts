// The relay: one Durable Object ("main") whose alarm ticks every TICK_MS (5 s). Each tick
//  - claim: relay_claim takes due webhook and notification deliveries in the database (marked taken there first) and the ids
//    go onto the Queues; waiting transport alerts put one "drain" message on their queue (only when mail is set up);
//  - work: relay_work runs the in-database steps (notification fan-out, log deliveries, cross-product links). It can take up
//    to ~25 s, so it runs beside the ticks, never twice at once.
// The next alarm is set before anything else, so a failure never stops the relay. The minute cron of the Worker re-arms the
// alarm if it is ever lost. The database keeps the time of the last tick; its watchdog runs the old dispatchers after 3 silent
// minutes.
import { DurableObject } from "cloudflare:workers";
import { rpc } from "./db.ts";
import type { Env } from "./env.ts";
import { chunk, parseClaim } from "./logic.ts";

type Stats = {
  started: string; ticks: number; lastTick: string | null; lastClaimMs: number | null; lastWork: string | null; lastWorkMs: number | null;
  queued: { webhooks: number; notify: number; alerts: number }; dead: number; lastError: string | null; lastErrorAt: string | null;
};

export class Relay extends DurableObject<Env> {
  private claiming = false;
  private working = false;
  private lastAlertDrain = 0;
  private stats: Stats = {
    started: new Date().toISOString(), ticks: 0, lastTick: null, lastClaimMs: null, lastWork: null, lastWorkMs: null,
    queued: { webhooks: 0, notify: 0, alerts: 0 }, dead: 0, lastError: null, lastErrorAt: null,
  };

  private tickMs(): number {
    const n = Number(this.env.TICK_MS);
    return Number.isFinite(n) && n >= 1000 ? n : 5000;
  }

  async fetch(req: Request): Promise<Response> {
    const path = new URL(req.url).pathname;
    if (path === "/kick") {
      const at = await this.ctx.storage.getAlarm();
      if (at === null || at < Date.now() - 60_000) await this.ctx.storage.setAlarm(Date.now() + 100);
      return new Response("ok");
    }
    if (path === "/dead" && req.method === "POST") {
      const { n } = (await req.json()) as { n: number };
      this.stats.dead += Number(n) || 0;
      return new Response("ok");
    }
    if (path === "/status") {
      return Response.json({ ...this.stats, alarm: await this.ctx.storage.getAlarm(), tickMs: this.tickMs() });
    }
    return new Response("Not found", { status: 404 });
  }

  async alarm(): Promise<void> {
    await this.ctx.storage.setAlarm(Date.now() + this.tickMs());
    this.stats.ticks++;
    if (!this.working) {
      this.working = true;
      this.ctx.waitUntil(this.work().finally(() => { this.working = false; }));
    }
    if (!this.claiming) {
      this.claiming = true;
      try { await this.claim(); } finally { this.claiming = false; }
    }
  }

  private fail(where: string, e: unknown) {
    this.stats.lastError = `${where}: ${(e as Error)?.message ?? String(e)}`.slice(0, 500);
    this.stats.lastErrorAt = new Date().toISOString();
    console.error(this.stats.lastError);
  }

  private async claim(): Promise<void> {
    const t = Date.now();
    let c;
    try {
      c = parseClaim(await rpc(this.env, "relay_claim", { p_webhooks: 200, p_notify: 100 }));
    } catch (e) {
      // the relay functions not on the database yet (deployed before migration 0834): look once a minute, not every tick
      if (/relay_claim: HTTP 404/.test((e as Error)?.message ?? "")) await this.ctx.storage.setAlarm(Date.now() + 60_000);
      return this.fail("claim", e);
    }
    this.stats.lastTick = new Date().toISOString();
    this.stats.lastClaimMs = Date.now() - t;
    if (c.errors.length) this.fail("claim", c.errors.join(" | "));
    try {
      for (const part of chunk(c.webhooks, 100)) {
        await this.env.WEBHOOKS.sendBatch(part.map((body) => ({ body, contentType: "json" as const })));
      }
      this.stats.queued.webhooks += c.webhooks.length;
      for (const part of chunk(c.notify, 100)) {
        await this.env.NOTIFY.sendBatch(part.map((body) => ({ body, contentType: "json" as const })));
      }
      this.stats.queued.notify += c.notify.length;
      // Transport alerts have no "taken" mark: one drain at a time (queue concurrency 1), at most every 30 s, and only
      // when mail can be sent at all; otherwise they wait in the database, as they did.
      if (c.alerts > 0 && this.env.RESEND_API_KEY && Date.now() - this.lastAlertDrain > 30_000) {
        this.lastAlertDrain = Date.now();
        await this.env.ALERTS.send({ drain: true }, { contentType: "json" });
        this.stats.queued.alerts++;
      }
    } catch (e) {
      // what was taken but not queued goes back after 10 minutes (the database's rule for a try with no answer)
      this.fail("queue", e);
    }
  }

  private async work(): Promise<void> {
    const t = Date.now();
    try {
      const r = await rpc<{ errors?: string[] }>(this.env, "relay_work", {}, 45_000);
      this.stats.lastWork = new Date().toISOString();
      this.stats.lastWorkMs = Date.now() - t;
      if (r?.errors?.length) this.fail("work", r.errors.join(" | "));
    } catch (e) {
      this.fail("work", e);
    }
  }
}
