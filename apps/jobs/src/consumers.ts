// Queue consumers. Each reads its jobs from the database (by id and try number; a job whose try is no longer current is simply
// not returned, so a message delivered twice does nothing the second time), sends them from Cloudflare's network and reports
// every answer back. Failures before anything is sent retry the message; after sending, the answer is always reported or, if
// the database cannot be reached, left to its 10-minute rule.
import { sendDelivery, type Delivery } from "../../../src/core/notifications/providers.ts";
import { rest, rpc, settle } from "./db.ts";
import type { Env } from "./env.ts";
import { parseBlocks, parseJobs, writeBlocks, type BlockJob } from "./files.ts";
import { alertLine, deliverWebhook, esc, type AlertKind, type NotifyItem, type WebhookItem, type WebhookJob } from "./logic.ts";

export async function webhooks(batch: MessageBatch<WebhookItem>, env: Env): Promise<void> {
  let jobs: WebhookJob[];
  try {
    jobs = await rpc<WebhookJob[]>(env, "relay_webhook_jobs", { p_items: batch.messages.map((m) => m.body) });
  } catch (e) {
    console.error("webhook jobs:", (e as Error).message);
    batch.retryAll({ delaySeconds: 15 });
    return;
  }
  const results = await Promise.all(jobs.map((j) => deliverWebhook(j)));
  if (results.length) {
    try { await settle(env, "relay_webhook_settle", results); } catch (e) { console.error("webhook settle:", (e as Error).message); }
  }
  batch.ackAll();
}

type NotifyJob = Delivery & { attempt: number; school_id: number };

export async function notify(batch: MessageBatch<NotifyItem>, env: Env): Promise<void> {
  let jobs: NotifyJob[];
  try {
    jobs = await rpc<NotifyJob[]>(env, "relay_notify_jobs", { p_items: batch.messages.map((m) => m.body) });
  } catch (e) {
    console.error("notify jobs:", (e as Error).message);
    batch.retryAll({ delaySeconds: 15 });
    return;
  }
  const results = await Promise.all(jobs.map(async (d) => {
    const r = await sendDelivery(d);
    return r.ok ? { id: d.id, attempt: d.attempt, ok: true, ref: r.ref } : { id: d.id, attempt: d.attempt, ok: false, error: r.error };
  }));
  if (results.length) {
    try { await settle(env, "relay_notify_settle", results); } catch (e) { console.error("notify settle:", (e as Error).message); }
  }
  batch.ackAll();
}

// Transport alerts: the transport-alert Edge Function, moved here. The database decides what to say when the bus moves; this
// emails each pupil's guardians. An alert with no reachable guardian is marked "skipped" (a bus five minutes away is worthless
// an hour later); with no mail key nothing is touched, the alerts wait.
type Alert = {
  id: number; kind: AlertKind; payload: Record<string, unknown> | null; student_id: number | null; school_id: number | null;
  stop: { name: string } | null;
  trip: { shift: string; bus_assignment: { bus: { code: string } | null } | null } | null;
};
type Student = { id: number; full_name: string; guardian_student: { guardian: { full_name: string; email: string | null } | null }[] };

export async function alerts(batch: MessageBatch<unknown>, env: Env): Promise<void> {
  batch.ackAll();
  if (!env.RESEND_API_KEY) return;
  const pending = await rest<Alert[]>(env,
    "transport_alert?select=id,kind,payload,student_id,school_id,stop:route_stop_id(name),trip:trip_id(shift,bus_assignment:bus_assignment_id(bus:bus_id(code)))" +
    "&sent_at=is.null&order=created_at&limit=200", { schema: "ops" });
  if (!pending?.length) return;
  const ids = (xs: (number | null)[]) => [...new Set(xs.filter((x): x is number => x !== null))];
  const studentIds = ids(pending.map((a) => a.student_id));
  const schoolIds = ids(pending.map((a) => a.school_id));
  const students = new Map<number, Student>();
  if (studentIds.length) {
    for (const s of await rest<Student[]>(env, `student?select=id,full_name,guardian_student(guardian:guardian_id(full_name,email))&id=in.(${studentIds.join(",")})`)) {
      students.set(s.id, s);
    }
  }
  const schools = new Map<number, string>();
  if (schoolIds.length) {
    for (const s of await rest<{ id: number; name: string }[]>(env, `school?select=id,name&id=in.(${schoolIds.join(",")})`)) schools.set(s.id, s.name);
  }
  const done: Record<"email" | "skipped", number[]> = { email: [], skipped: [] };
  for (const a of pending) {
    const st = a.student_id !== null ? students.get(a.student_id) : undefined;
    if (!st) { done.skipped.push(a.id); continue; }
    const bus = a.trip?.bus_assignment?.bus?.code ?? "the school bus";
    const line = alertLine(a.kind, {
      child: st.full_name, stop: a.stop?.name ?? "the stop", bus,
      minutes: Number(a.payload?.delay_minutes ?? 0), eta: Math.round(Number(a.payload?.eta_seconds ?? 0) / 60),
      shift: a.trip?.shift === "afternoon" ? "afternoon" : "morning",
    });
    const school = (a.school_id !== null && schools.get(a.school_id)) || "Your school";
    let delivered = false;
    for (const gs of st.guardian_student ?? []) {
      const g = gs.guardian;
      if (!g?.email) continue;
      const html = `<p>Dear ${esc(g.full_name)},</p><p>${esc(line)}</p>` +
        `<p style="color:#666;font-size:13px">${esc(school)}: school transport. Times are estimates from the bus's current position.</p>`;
      const r = await fetch("https://api.resend.com/emails", {
        method: "POST", signal: AbortSignal.timeout(10_000),
        headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, "content-type": "application/json" },
        body: JSON.stringify({ from: env.MAIL_FROM || "CampusTwin <alerts@campustwin.org>", to: g.email, subject: `${bus}: ${st.full_name}`, html }),
      }).catch(() => null);
      if (r?.ok) delivered = true;
    }
    done[delivered ? "email" : "skipped"].push(a.id);
  }
  const stamp = new Date().toISOString();
  for (const channel of ["email", "skipped"] as const) {
    if (done[channel].length) {
      await rest(env, `transport_alert?id=in.(${done[channel].join(",")})`, { method: "PATCH", schema: "ops", body: { sent_at: stamp, channel } });
    }
  }
}

// Messages that failed every retry. What they named is still marked taken in the database and goes back after 10 minutes;
// this counts them for the relay's status (eternity-watch reads it).
export async function dead(batch: MessageBatch<unknown>, env: Env): Promise<void> {
  console.error(`dead letters: ${batch.messages.length}`, JSON.stringify(batch.messages.slice(0, 5).map((m) => m.body)));
  await env.RELAY.get(env.RELAY.idFromName("main")).fetch("https://relay/dead", { method: "POST", body: JSON.stringify({ n: batch.messages.length }) });
  batch.ackAll();
}

// Marks files (migrations 0836-0838): one message = up to 20 blocks of 16 students, with the claimed students in each. The
// blocks are built in the database, written to R2 (or deleted when empty) and reported done; a due row is cleared only if no
// newer change came meanwhile. On an error the message is retried; what it named goes back to the relay after 10 minutes.
export async function files(batch: MessageBatch<{ blocks: BlockJob[] }>, env: Env): Promise<void> {
  for (const m of batch.messages) {
    const jobs = parseJobs(m.body?.blocks);
    // a message this version cannot read (another version's form, during a deploy) is retried, never dropped: what it named
    // stays taken in the database and goes back to the relay after 10 minutes in any case
    if (!jobs.length) { console.error("files: a message without blocks, retried"); m.retry({ delaySeconds: 60 }); continue; }
    try {
      const t0 = Date.now();
      const items = parseBlocks(await rpc(env, "result_blocks_build", { p_blocks: jobs.map((j) => j.b) }, 25_000));
      const t1 = Date.now();
      const r = await writeBlocks(items, jobs, env.RESULTS);
      const t2 = Date.now();
      // reported with a little retry: the blocks are written; a lost report means they are built again later (no harm)
      if (r.done.length) {
        for (let i = 0; ; i++) {
          try { await rpc(env, "result_blocks_done", { p_done: r.done }); break; }
          catch (e) { if (i >= 2) throw e; await new Promise((ok) => setTimeout(ok, 1000 * (i + 1))); }
        }
      }
      console.log(`files: ${jobs.length} blocks built in ${t1 - t0} ms, ${r.written} written ${r.deleted} deleted ${r.unchanged} unchanged in ${t2 - t1} ms, reported in ${Date.now() - t2} ms`);
      await env.RELAY.get(env.RELAY.idFromName("main")).fetch("https://relay/files", { method: "POST", body: JSON.stringify(r) }).catch(() => undefined);
      if (r.failed) { console.error(`files: ${r.failed} blocks not written: ${r.lastError}`); m.retry({ delaySeconds: 30 }); }
      else m.ack();
    } catch (e) {
      console.error(`files: ${(e as Error)?.message ?? e}`);
      m.retry({ delaySeconds: 30 });
    }
  }
}

// Attendance uploads from HRMS (migration 0839, apps/hr/src/lib/punch-ingest.ts): up to 50 at a time, stored by
// punch_ingest_many (each through hr.device_ingest: machine, address and rate checks, duplicates ignored). Only "ok" is
// final: the machine was already told OK, so anything else ("unknown": switched off or not allowed from that address since;
// "bad": device_ingest says so for any failure of its insert, a passing one included; "rate"; errors) is retried, and after
// 10 tries kept in eternity-punches-dead for a replay. Nothing a machine sent is thrown away.
export type Upload = { sn: string | null; tok: string | null; rows: { u: string; t: string }[]; ip: string };
export async function punches(batch: MessageBatch<Upload>, env: Env): Promise<void> {
  let answers: { status?: string }[];
  try {
    answers = await rpc<{ status?: string }[]>(env, "punch_ingest_many", { p_items: batch.messages.map((m) => m.body) }, 25_000);
  } catch (e) {
    console.error(`punches: ${(e as Error)?.message ?? e}`);
    batch.retryAll({ delaySeconds: 60 });
    return;
  }
  const count: Record<string, number> = {};
  batch.messages.forEach((m, i) => {
    const st = answers?.[i]?.status ?? "error";
    count[st] = (count[st] ?? 0) + 1;
    if (st === "ok") m.ack();
    else m.retry({ delaySeconds: st === "rate" ? 60 : 30 });
  });
  if (Object.keys(count).some((k) => k !== "ok")) console.log(`punches: ${JSON.stringify(count)}`);
}

