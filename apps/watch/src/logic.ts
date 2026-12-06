// The watch's decisions, kept free of Cloudflare APIs so they can be tested alone (test/run.mjs).

export type Check = { name: string; label: string; public: boolean };
export type Result = { name: string; ok: boolean; ms: number; detail: string };
export type CheckState = { ok: boolean; fails: number; since: string; ms: number; detail: string; alerted: boolean };
export type State = { at: string; checks: Record<string, CheckState> };
export type Alert = { kind: "down" | "up"; name: string; label: string; detail: string; since: string };

// A check must fail this many minutes in a row before anyone is told: one slow minute is not an outage.
export const FAILS_TO_ALERT = 2;
// The server reports every minute; three minutes of silence means it, its tunnel or its timer is down.
export const HEARTBEAT_MAX_AGE_S = 180;

export function step(prev: State | null, results: Result[], checks: Check[], now: Date): { state: State; alerts: Alert[] } {
  const at = now.toISOString();
  const out: State = { at, checks: {} };
  const alerts: Alert[] = [];
  const label = (n: string) => checks.find((c) => c.name === n)?.label ?? n;
  for (const r of results) {
    const p = prev?.checks[r.name];
    const fails = r.ok ? 0 : (p && !p.ok ? p.fails : 0) + 1;
    const wasOk = p ? p.ok : true;
    const since = p && p.ok === r.ok ? p.since : at;
    let alerted = p?.alerted ?? false;
    if (!r.ok && fails >= FAILS_TO_ALERT && !alerted) {
      alerts.push({ kind: "down", name: r.name, label: label(r.name), detail: r.detail, since: p && !p.ok ? p.since : at });
      alerted = true;
    }
    if (r.ok && !wasOk && alerted) {
      alerts.push({ kind: "up", name: r.name, label: label(r.name), detail: r.detail, since: p!.since });
      alerted = false;
    }
    if (r.ok) alerted = false;
    out.checks[r.name] = { ok: r.ok, fails, since, ms: r.ms, detail: r.detail, alerted };
  }
  return { state: out, alerts };
}

// The server's own report (deploy/eternity-db/heartbeat.sh): how old it is and the problems it lists.
export type Heartbeat = { at: string; problems: string[]; facts?: Record<string, unknown> };
export function heartbeatResult(hb: Heartbeat | null, now: Date): Result {
  if (!hb) return { name: "server", ok: false, ms: 0, detail: "no report from the Hostinger server yet" };
  const age = Math.round((now.getTime() - Date.parse(hb.at)) / 1000);
  if (!(age <= HEARTBEAT_MAX_AGE_S)) return { name: "server", ok: false, ms: 0, detail: `no report from the Hostinger server for ${age} s` };
  if (hb.problems.length) return { name: "server", ok: false, ms: 0, detail: hb.problems.join("; ").slice(0, 900) };
  return { name: "server", ok: true, ms: 0, detail: `reported ${age} s ago, all well` };
}

// eternity-jobs (through the JOBS service binding): the relay must have taken work in the last 2 minutes (it does every 5 s)
// and its in-database work must be finishing; the live signals must be read (every second). Internal: never on the page.
export type JobsStatus = { lastTick: string | null; lastWork: string | null; lastError: string | null; lastErrorAt: string | null;
  live?: { lastTake: string | null; sockets: number | null };
  files?: { lastRun: string | null; lastBeat: string | null; written: number; pending: number } };
export function jobsResult(st: JobsStatus | null, now: Date): Result {
  if (!st) return { name: "jobs", ok: false, ms: 0, detail: "no answer from eternity-jobs" };
  const age = (v: string | null | undefined) => (v ? Math.round((now.getTime() - Date.parse(v)) / 1000) : null);
  const bad: string[] = [];
  const tick = age(st.lastTick), work = age(st.lastWork), live = age(st.live?.lastTake), files = age(st.files?.lastRun), beat = age(st.files?.lastBeat);
  if (tick === null || tick > 120) bad.push(tick === null ? "relay has not taken work yet" : `relay last took work ${tick} s ago`);
  if (work === null || work > 180) bad.push(work === null ? "relay work has not finished yet" : `relay work last finished ${work} s ago`);
  if (live === null || live > 120) bad.push(live === null ? "live signals not read yet" : `live signals last read ${live} s ago`);
  // marks files (0836): a stale beat makes the Progress page read the database (safe, but the files then do nothing)
  if (files === null || files > 180) bad.push(files === null ? "marks files not run yet" : `marks files last run ${files} s ago`);
  if (beat === null || beat > 180) bad.push(beat === null ? "marks beat not written yet" : `marks beat written ${beat} s ago`);
  if (bad.length) return { name: "jobs", ok: false, ms: 0, detail: `${bad.join("; ")}${st.lastError ? ` (last error ${st.lastErrorAt}: ${st.lastError})` : ""}`.slice(0, 900) };
  return { name: "jobs", ok: true, ms: 0, detail: `relay ${tick} s, work ${work} s, live ${live} s, files ${files} s ago; ${st.live?.sockets ?? 0} browsers connected; ${st.files?.written ?? 0} marks files written since start, ${st.files?.pending ?? 0} schools waiting` };
}

export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export function alertText(alerts: Alert[]): { subject: string; body: string } {
  const down = alerts.filter((a) => a.kind === "down");
  const up = alerts.filter((a) => a.kind === "up");
  const subject = down.length
    ? `Eternity DOWN: ${down.map((a) => a.label).join(", ")}`
    : `Eternity back up: ${up.map((a) => a.label).join(", ")}`;
  const lines = [
    ...down.map((a) => `DOWN  ${a.label} (since ${a.since}): ${a.detail}`),
    ...up.map((a) => `UP    ${a.label} (was down since ${a.since})`),
    "",
    "Status: https://status.campustwin.org",
  ];
  return { subject, body: lines.join("\n") };
}

// History for the status page: per check and per day (India time), how many minutes were checked and how many were down
// ("down" = a minute counted as an outage: the second failed minute in a row onwards, plus the first one it started with).
// 90 days kept. Incidents: each outage with its start and end, newest first, 50 kept.
export type Day = { n: number; down: number };
export type History = { days: Record<string, Record<string, Day>>; incidents: Incident[] };
export type Incident = { name: string; label: string; start: string; end: string | null; detail: string };
export const HISTORY_DAYS = 90;

export function istDay(d: Date): string {
  return new Date(d.getTime() + 330 * 60_000).toISOString().slice(0, 10);
}

export function record(h: History | null, state: State, alerts: Alert[], checks: Check[], now: Date): History {
  const out: History = h ? { days: { ...h.days }, incidents: [...h.incidents] } : { days: {}, incidents: [] };
  const day = istDay(now);
  for (const c of checks) {
    const s = state.checks[c.name];
    if (!s) continue;
    const perCheck = { ...(out.days[c.name] ?? {}) };
    const d = { ...(perCheck[day] ?? { n: 0, down: 0 }) };
    d.n += 1;
    if (!s.ok && s.fails === FAILS_TO_ALERT) d.down += FAILS_TO_ALERT; // the outage began a minute ago: count both
    else if (!s.ok && s.fails > FAILS_TO_ALERT) d.down += 1;
    perCheck[day] = d;
    const keep = Object.keys(perCheck).sort().slice(-HISTORY_DAYS);
    out.days[c.name] = Object.fromEntries(keep.map((k) => [k, perCheck[k]]));
  }
  for (const a of alerts) {
    if (a.kind === "down") out.incidents.unshift({ name: a.name, label: a.label, start: a.since, end: null, detail: a.detail });
    else {
      const open = out.incidents.find((i) => i.name === a.name && i.end === null);
      if (open) open.end = now.toISOString();
    }
  }
  out.incidents = out.incidents.slice(0, 50);
  return out;
}

// A day's colour: no data, all up, a short outage (under 30 minutes), or a long one.
export function dayLevel(d: Day | undefined): "none" | "up" | "minor" | "major" {
  if (!d || d.n === 0) return "none";
  if (d.down === 0) return "up";
  return d.down < 30 ? "minor" : "major";
}

export function uptime(days: Record<string, Day> | undefined): number | null {
  if (!days) return null;
  let n = 0, down = 0;
  for (const d of Object.values(days)) { n += d.n; down += Math.min(d.down, d.n); }
  return n ? ((n - down) / n) * 100 : null;
}
