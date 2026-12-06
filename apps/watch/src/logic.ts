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
