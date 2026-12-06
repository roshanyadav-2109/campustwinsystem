// The relay: one Durable Object ("main") whose alarm ticks every LIVE_MS (1 s).
//  - every tick, live: live_take hands out the "something changed" signals (migration 0835) and they are pushed to the Live
//    objects holding the open browsers; every 30 s a heartbeat push tells those browsers live is working;
//  - every TICK_MS (5 s), claim: relay_claim takes due webhook and notification deliveries in the database (marked taken there
//    first) and the ids go onto the Queues; waiting transport alerts put one "drain" message on their queue (only when mail is
//    set up); and work: relay_work runs the in-database steps (notification fan-out, log deliveries, cross-product links), up
//    to ~25 s, beside the ticks, never twice at once; and files: the marks files due (migrations 0836-0838) are claimed and
//    queued for the files consumers, and the beat the Progress page checks before trusting them is written (src/files.ts).
// The next alarm is set before anything else, so a failure never stops the relay. The minute cron of the Worker re-arms the
// alarm if it is ever lost. The database keeps the time of the last claim; its watchdog runs the old dispatchers after 3 silent
// minutes. A function not on the database yet (deployed before its migration) is looked for once a minute.
import { DurableObject } from "cloudflare:workers";
import { rpc } from "./db.ts";
import type { Env } from "./env.ts";
import { chunk, parseClaim, shardCount, splitForShards, type LiveEvent } from "./logic.ts";
import { BEAT_KEY, OLD_PREFIX, beatBody, blockMessages, parseClaimed, type Pending } from "./files.ts";

type Stats = {
  started: string; ticks: number; lastTick: string | null; lastClaimMs: number | null; lastWork: string | null; lastWorkMs: number | null;
  queued: { webhooks: number; notify: number; alerts: number }; dead: number; lastError: string | null; lastErrorAt: string | null;
  live: { lastTake: string | null; signals: number; pushes: number; sockets: number | null };
  files: { lastRun: string | null; queued: number; written: number; deleted: number; unchanged: number; failed: number; lastBeat: string | null; pending: number };
};

export class Relay extends DurableObject<Env> {
  private claiming = false;
  private working = false;
  private lastAlertDrain = 0;
  private nextClaim = 0;
  private nextLive = 0;
  private lastBeat = 0;
  private filing = false;
  private nextFiles = 0;
  private lastFileBeat = 0;
  private lastPendingKey = "";
  private oldGone = false;
  private stats: Stats = {
    started: new Date().toISOString(), ticks: 0, lastTick: null, lastClaimMs: null, lastWork: null, lastWorkMs: null,
    queued: { webhooks: 0, notify: 0, alerts: 0 }, dead: 0, lastError: null, lastErrorAt: null,
    live: { lastTake: null, signals: 0, pushes: 0, sockets: null },
    files: { lastRun: null, queued: 0, written: 0, deleted: 0, unchanged: 0, failed: 0, lastBeat: null, pending: 0 },
  };

  private tickMs(): number {
    const n = Number(this.env.TICK_MS);
    return Number.isFinite(n) && n >= 1000 ? n : 5000;
  }
  private liveMs(): number {
    const n = Number(this.env.LIVE_MS);
    return Number.isFinite(n) && n >= 250 ? n : 1000;
  }
  private shards(): number {
    return shardCount(this.env.LIVE_SHARDS);
  }

  async fetch(req: Request): Promise<Response> {
    const path = new URL(req.url).pathname;
    if (path === "/kick") {
      const at = await this.ctx.storage.getAlarm();
      if (at === null || at < Date.now() - 60_000) await this.ctx.storage.setAlarm(Date.now() + 100);
      return new Response("ok");
    }
    if (path === "/files" && req.method === "POST") {
      await this.noteFiles((await req.json()) as { written: number; deleted: number; unchanged: number; failed: number });
      return new Response("ok");
    }
    if (path === "/dead" && req.method === "POST") {
      const { n } = (await req.json()) as { n: number };
      this.stats.dead += Number(n) || 0;
      return new Response("ok");
    }
    if (path === "/status") {
      return Response.json({ ...this.stats, alarm: await this.ctx.storage.getAlarm(), tickMs: this.tickMs(), liveMs: this.liveMs(), shards: this.shards() });
    }
    return new Response("Not found", { status: 404 });
  }

  async alarm(): Promise<void> {
    const now = Date.now();
    await this.ctx.storage.setAlarm(now + Math.min(this.liveMs(), this.tickMs()));
    this.stats.ticks++;
    const jobs: Promise<void>[] = [];
    if (now >= this.nextLive) {
      this.nextLive = now + this.liveMs();
      jobs.push(this.live());
    }
    if (now >= this.nextClaim && !this.claiming) {
      this.nextClaim = now + this.tickMs();
      if (!this.working) {
        this.working = true;
        this.ctx.waitUntil(this.work().finally(() => { this.working = false; }));
      }
      this.claiming = true;
      jobs.push(this.claim().finally(() => { this.claiming = false; }));
    }
    if (now >= this.nextFiles && !this.filing) {
      this.nextFiles = now + this.tickMs();
      this.filing = true;
      this.ctx.waitUntil(this.files().finally(() => { this.filing = false; }));
    }
    await Promise.allSettled(jobs);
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
      if (/relay_claim: HTTP 404/.test((e as Error)?.message ?? "")) this.nextClaim = Date.now() + 60_000;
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

  // Signals to the open browsers: one push per Live shard concerned; every 30 s a heartbeat to every shard.
  private async live(): Promise<void> {
    let events: LiveEvent[];
    try {
      events = await rpc<LiveEvent[]>(this.env, "live_take", { p_limit: 2000 }, 8000);
    } catch (e) {
      if (/live_take: HTTP 404/.test((e as Error)?.message ?? "")) this.nextLive = Date.now() + 60_000;
      return this.fail("live", e);
    }
    this.stats.live.lastTake = new Date().toISOString();
    this.stats.live.signals += events.length;
    const n = this.shards();
    const beat = Date.now() - this.lastBeat >= 30_000;
    const parts = splitForShards(events, n);
    if (!beat && !parts.size) return;
    if (beat) this.lastBeat = Date.now();
    let sockets = 0;
    const shards = beat ? Array.from({ length: n }, (_, i) => i) : [...parts.keys()];
    const results = await Promise.allSettled(shards.map(async (i) => {
      const stub = this.env.LIVE.get(this.env.LIVE.idFromName(`live-${i}`));
      const r = await stub.fetch("https://live/push", { method: "POST", body: JSON.stringify({ events: parts.get(i) ?? [], hb: beat }) });
      const d = (await r.json()) as { sockets: number };
      sockets += d.sockets ?? 0;
    }));
    this.stats.live.pushes += shards.length;
    if (beat) this.stats.live.sockets = sockets;
    const bad = results.find((r) => r.status === "rejected") as PromiseRejectedResult | undefined;
    if (bad) this.fail("live push", bad.reason);
  }

  // Marks files: claim the due students (marked taken in the database) and queue them as blocks of 16 (src/files.ts), 20
  // blocks to a message; the consumers (eternity-files) build, write and report them. Then the beat: when the pending list changed, while anything is
  // pending, or once a minute (an idle day costs one small write a minute).
  private async files(): Promise<void> {
    try {
      const claimed = parseClaimed(await rpc(this.env, "result_files_claim", { p_limit: 2000 }, 25_000));
      for (const part of chunk(blockMessages(claimed), 100)) {
        await this.env.FILES.sendBatch(part.map((blocks) => ({ body: { blocks }, contentType: "json" as const })));
      }
      if (!this.oldGone) await this.removeOld();
      this.stats.files.queued += claimed.length;
      this.stats.files.lastRun = new Date().toISOString();
      const due = Date.now() - this.lastFileBeat >= 60_000;
      if (!claimed.length && !due && this.lastPendingKey === "{}") return;
      const pending = await rpc<Pending>(this.env, "result_files_pending", {});
      const key = JSON.stringify(pending);
      this.stats.files.pending = Object.keys(pending).length;
      if (key !== this.lastPendingKey || due) {
        await this.env.RESULTS.put(BEAT_KEY, beatBody(new Date(), pending), { httpMetadata: { contentType: "application/json" } });
        this.lastPendingKey = key;
        this.lastFileBeat = Date.now();
        this.stats.files.lastBeat = new Date().toISOString();
      }
    } catch (e) {
      // the file functions not on the database yet: look once a minute (what was claimed but not queued goes back in 10 minutes)
      if (/result_files_\w+: HTTP 404/.test((e as Error)?.message ?? "")) this.nextFiles = Date.now() + 60_000;
      this.fail("files", e);
    }
  }

  // 0836's one-file-per-student objects (marks/v1/), removed 1,000 at a time until none is left.
  private async removeOld(): Promise<void> {
    const l = await this.env.RESULTS.list({ prefix: OLD_PREFIX, limit: 1000 });
    if (l.objects.length) await this.env.RESULTS.delete(l.objects.map((o) => o.key));
    if (!l.truncated) this.oldGone = true;
  }

  // A consumer's count, for the status.
  async noteFiles(r: { written: number; deleted: number; unchanged: number; failed: number }): Promise<void> {
    this.stats.files.written += r.written;
    this.stats.files.deleted += r.deleted;
    this.stats.files.unchanged += r.unchanged;
    this.stats.files.failed += r.failed;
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
