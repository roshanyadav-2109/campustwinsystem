// The exam room (migration 0845; docs/strategy/system-design-for-scale.md, the exam on Durable Objects). For an exam whose
// teacher switched the room on (test_paper.room), the students' busy calls come here instead of each going to the database:
//  - POST https://live.campustwin.org/exam {op: "save", a, q, v} or {op: "ping", a, pos, vis, lat, lng, acc}, with the
//    student's own sign-in (Authorization). The sign-in's signature is checked here (as for the live connection); the call
//    goes to one of EXAM_SHARDS ExamRoom objects by its attempt (so one attempt's calls stay in order in one place).
//  - An ExamRoom gathers the calls that arrive within BATCH_WAIT_MS (up to BATCH_MAX) and sends them as ONE database call,
//    public.exam_room_run on the jobs lane: each item runs the same database function as before, as that student (verified
//    claims, school header, IP, country, browser), and answers on its own. One batch at a time per object, so the 6 objects
//    never hold more than 6 of the jobs lane's 8 connections.
//  - The page shows "saved" only when the database has committed it. Anything the room cannot settle (the database not
//    reachable, a timeout, a lock wait, a sign-in it cannot check) answers {fallback: true} and the page makes the call
//    directly, the way every exam worked before the room.
//  - The start of the exam (ExamGate, one object): the website asks for a place before it starts a room exam
//    (POST /exam/gate/acquire through the service binding), so a whole hall pressing Start at once is let in EXAM_START_SLOTS
//    at a time instead of all at once; a place is given back after the start (or by itself after LEASE_MS).
import { DurableObject } from "cloudflare:workers";
import { rpc } from "./db.ts";
import type { Env } from "./env.ts";
import { Batcher, DB_TIMEOUT_MS, Gate, slotCount, type RoomItem, type RoomResult } from "./exam-logic.ts";

export { parseCall, type RoomCall, type RoomItem, type RoomResult } from "./exam-logic.ts";

export class ExamRoom extends DurableObject<Env> {
  // one log line per database call: how many students' calls it carried and how long it took (counts the room's traffic)
  private batcher = new Batcher(async (items) => {
    const t = Date.now();
    const r = await rpc<unknown>(this.env, "exam_room_run", { p_items: items }, DB_TIMEOUT_MS);
    console.log(`exam room: ${items.length} call(s) in one database call, ${Date.now() - t} ms`);
    return r;
  });
  async run(item: RoomItem): Promise<RoomResult> { return this.batcher.add(item); }
  async stats(): Promise<{ waiting: number }> { return { waiting: this.batcher.waiting }; }
}

export class ExamGate extends DurableObject<Env> {
  private gate: Gate;
  constructor(ctx: DurableObjectState, env: Env) { super(ctx, env); this.gate = new Gate(slotCount(env.EXAM_START_SLOTS)); }
  async acquire(waitMs: number): Promise<string | null> { return this.gate.acquire(Math.min(Math.max(waitMs, 0), 25_000)); }
  async release(ticket: string): Promise<boolean> { return this.gate.release(ticket); }
  async stats(): Promise<{ held: number; waiting: number; slots: number }> { return this.gate.stats; }
}
