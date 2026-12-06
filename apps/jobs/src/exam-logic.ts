// The exam room's own logic (no Cloudflare imports, so test/run.mjs runs it under Node): checking a browser's call, the
// database's answer per call, gathering calls into batches, and the start places. src/exam.ts holds the Durable Objects.
export type RoomCall =
  | { op: "save"; a: number; q: number; v: unknown }
  | { op: "ping"; a: number; pos: number | null; vis: boolean; lat: number | null; lng: number | null; acc: number | null };
// with the student's verified claims (c) and request details (h)
export type RoomItem = RoomCall & { c: Record<string, unknown>; h: Record<string, string> };
export type RoomResult = { ok: true; data?: unknown } | { ok: false; code?: string; error: string } | { fallback: true };

export const BATCH_MAX = 50;          // the database function takes up to 50 (savepoints per transaction stay under 64)
export const BATCH_WAIT_MS = 15;      // how long the first call of a batch waits for others
export const DB_TIMEOUT_MS = 45_000;  // over the jobs lane's 30 s wait for a connection; the function itself gives up lock waits at 5 s
export const LEASE_MS = 20_000;       // a start place given back by itself (the website did not say it was done)
// lock wait, cancelled, serialization, deadlock: sent back to the direct way rather than shown as a refusal
const RETRY_DIRECT = new Set(["55P03", "57014", "40001", "40P01"]);

/** A browser's call, checked: only the fields the database function takes, of the right types. */
export function parseCall(body: unknown): RoomCall | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  const id = (x: unknown) => typeof x === "number" && Number.isSafeInteger(x) && x > 0;
  const num = (x: unknown) => x === null || x === undefined || (typeof x === "number" && Number.isFinite(x));
  if (!id(b.a)) return null;
  if (b.op === "save" && id(b.q)) return { op: "save", a: b.a as number, q: b.q as number, v: b.v === undefined ? null : b.v };
  if (b.op === "ping" && (b.pos === null || b.pos === undefined || Number.isSafeInteger(b.pos)) && typeof b.vis === "boolean" && num(b.lat) && num(b.lng) && num(b.acc)) {
    return { op: "ping", a: b.a as number, pos: (b.pos as number | undefined) ?? null, vis: b.vis, lat: (b.lat as number | undefined) ?? null, lng: (b.lng as number | undefined) ?? null, acc: (b.acc as number | undefined) ?? null };
  }
  return null;
}

/** One database answer as the page gets it. */
export function settleOne(r: unknown): RoomResult {
  if (!r || typeof r !== "object") return { fallback: true };
  const x = r as { ok?: unknown; data?: unknown; code?: unknown; error?: unknown };
  if (x.ok === true) return "data" in x ? { ok: true, data: x.data } : { ok: true };
  if (x.ok === false && typeof x.error === "string") {
    if (typeof x.code === "string" && RETRY_DIRECT.has(x.code)) return { fallback: true };
    return typeof x.code === "string" ? { ok: false, code: x.code, error: x.error } : { ok: false, error: x.error };
  }
  return { fallback: true };
}

/** Gathers calls and sends them in batches, one batch at a time; each caller gets its own item's answer. */
export class Batcher {
  private queue: { item: RoomItem; done: (r: RoomResult) => void }[] = [];
  private busy = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private send: (items: RoomItem[]) => Promise<unknown>;
  private max: number;
  private waitMs: number;
  constructor(send: (items: RoomItem[]) => Promise<unknown>, max = BATCH_MAX, waitMs = BATCH_WAIT_MS) { this.send = send; this.max = max; this.waitMs = waitMs; }

  add(item: RoomItem): Promise<RoomResult> {
    return new Promise((done) => {
      this.queue.push({ item, done });
      if (this.busy) return;                                   // sent right after the batch on its way
      if (this.queue.length >= this.max) void this.flush();
      else if (!this.timer) this.timer = setTimeout(() => { this.timer = null; void this.flush(); }, this.waitMs);
    });
  }

  private async flush(): Promise<void> {
    if (this.busy || !this.queue.length) return;
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    this.busy = true;
    const take = this.queue.splice(0, this.max);
    let res: unknown = null;
    try { res = await this.send(take.map((x) => x.item)); } catch (e) { console.error(`exam room: batch of ${take.length} not sent: ${(e as Error).message.slice(0, 200)}`); }
    const ok = Array.isArray(res) && res.length === take.length;
    take.forEach((x, i) => x.done(ok ? settleOne((res as unknown[])[i]) : { fallback: true }));
    this.busy = false;
    if (this.queue.length) void this.flush();                 // those that waited during the send go at once
  }

  get waiting(): number { return this.queue.length; }
}

/** Places for starting: up to `slots` at once, the rest wait in arrival order (up to their own wait). */
export class Gate {
  private held = new Map<string, ReturnType<typeof setTimeout>>();
  private line: { done: (t: string | null) => void; timer: ReturnType<typeof setTimeout> }[] = [];
  private slots: number;
  private leaseMs: number;
  constructor(slots: number, leaseMs = LEASE_MS) { this.slots = slots; this.leaseMs = leaseMs; }

  acquire(waitMs: number): Promise<string | null> {
    if (this.held.size < this.slots && !this.line.length) return Promise.resolve(this.grant());
    return new Promise((done) => {
      const w = { done, timer: setTimeout(() => { const i = this.line.indexOf(w); if (i >= 0) this.line.splice(i, 1); done(null); }, waitMs) };
      this.line.push(w);
    });
  }

  release(ticket: string): boolean {
    const h = this.held.get(ticket);
    if (!h) return false;
    clearTimeout(h); this.held.delete(ticket);
    while (this.held.size < this.slots && this.line.length) {
      const w = this.line.shift()!;
      clearTimeout(w.timer); w.done(this.grant());
    }
    return true;
  }

  private grant(): string {
    const t = crypto.randomUUID();
    this.held.set(t, setTimeout(() => this.release(t), this.leaseMs));
    return t;
  }

  get stats(): { held: number; waiting: number; slots: number } { return { held: this.held.size, waiting: this.line.length, slots: this.slots }; }
}

export function slotCount(v: string | undefined): number {
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 && n <= 64 ? n : 10;
}
