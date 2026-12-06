// node --experimental-strip-types test/run.mjs
import assert from "node:assert/strict";
import { step, heartbeatResult, jobsResult, alertText, constantTimeEqual, FAILS_TO_ALERT } from "../src/logic.ts";
const checks = [{ name: "a", label: "A", public: true }, { name: "b", label: "B", public: true }];
const t = (m) => new Date(Date.UTC(2026, 11, 6, 10, m));
const r = (name, ok) => ({ name, ok, ms: 10, detail: ok ? "200" : "HTTP 502" });
let n = 0; const ok = (name, fn) => { fn(); n++; console.log("ok", name); };

ok("jobs: relay, work and live all fresh", () => {
  const now = t(10), ago = (sec) => new Date(now.getTime() - sec * 1000).toISOString();
  const good = { lastTick: ago(5), lastWork: ago(6), lastError: null, lastErrorAt: null, live: { lastTake: ago(1), sockets: 3 },
    files: { lastRun: ago(4), lastBeat: ago(30), written: 12, pending: 0 } };
  assert.equal(jobsResult(good, now).ok, true);
  assert.equal(jobsResult(null, now).ok, false);
  assert.equal(jobsResult({ ...good, lastTick: null }, now).ok, false, "relay never took work");
  assert.equal(jobsResult({ ...good, lastWork: ago(400) }, now).ok, false, "work not finishing");
  assert.equal(jobsResult({ ...good, live: { lastTake: ago(300), sockets: 0 } }, now).ok, false, "live not read");
  assert.equal(jobsResult({ ...good, files: { ...good.files, lastRun: ago(400) } }, now).ok, false, "marks files not running");
  assert.equal(jobsResult({ ...good, files: { ...good.files, lastBeat: null } }, now).ok, false, "marks beat never written");
  assert.equal(jobsResult({ ...good, files: undefined }, now).ok, false, "an old jobs Worker without files");
  assert.match(jobsResult(good, now).detail, /12 marks files written/);
  assert.match(jobsResult({ ...good, lastTick: null, lastError: "claim: HTTP 404", lastErrorAt: ago(2) }, now).detail, /HTTP 404/);
});

ok("first run, all up: no alert", () => {
  const { alerts } = step(null, [r("a", true), r("b", true)], checks, t(0));
  assert.equal(alerts.length, 0);
});
ok("one failed minute: no alert yet", () => {
  const s1 = step(null, [r("a", true)], checks, t(0)).state;
  const { alerts, state } = step(s1, [r("a", false)], checks, t(1));
  assert.equal(alerts.length, 0); assert.equal(state.checks.a.fails, 1);
});
ok(`${FAILS_TO_ALERT} failed minutes: one DOWN alert, not repeated`, () => {
  let s = step(null, [r("a", true)], checks, t(0)).state;
  s = step(s, [r("a", false)], checks, t(1)).state;
  const two = step(s, [r("a", false)], checks, t(2));
  assert.equal(two.alerts.length, 1); assert.equal(two.alerts[0].kind, "down");
  assert.equal(two.alerts[0].since, t(1).toISOString(), "down since the first failed minute");
  const three = step(two.state, [r("a", false)], checks, t(3));
  assert.equal(three.alerts.length, 0, "no repeat while still down");
  const back = step(three.state, [r("a", true)], checks, t(4));
  assert.equal(back.alerts.length, 1); assert.equal(back.alerts[0].kind, "up");
  assert.equal(back.alerts[0].since, t(1).toISOString());
  assert.equal(step(back.state, [r("a", true)], checks, t(5)).alerts.length, 0);
});
ok("a single blip that recovers: no UP alert either", () => {
  let s = step(null, [r("a", true)], checks, t(0)).state;
  s = step(s, [r("a", false)], checks, t(1)).state;
  assert.equal(step(s, [r("a", true)], checks, t(2)).alerts.length, 0);
});
ok("failing from the very first run alerts on the second", () => {
  const s = step(null, [r("a", false)], checks, t(0));
  assert.equal(s.alerts.length, 0);
  assert.equal(step(s.state, [r("a", false)], checks, t(1)).alerts.length, 1);
});
ok("heartbeat: missing, stale, problems, fresh", () => {
  assert.equal(heartbeatResult(null, t(10)).ok, false);
  assert.equal(heartbeatResult({ at: t(6).toISOString(), problems: [] }, t(10)).ok, false, "4 minutes old");
  assert.equal(heartbeatResult({ at: t(9).toISOString(), problems: ["disk 95% full"] }, t(10)).detail, "disk 95% full");
  assert.equal(heartbeatResult({ at: t(9).toISOString(), problems: [] }, t(10)).ok, true);
  assert.equal(heartbeatResult({ at: "garbage", problems: [] }, t(10)).ok, false, "unreadable time is not fresh");
});
ok("alert text", () => {
  const { subject, body } = alertText([{ kind: "down", name: "a", label: "A", detail: "HTTP 502", since: "x" }]);
  assert.match(subject, /DOWN: A/); assert.match(body, /HTTP 502/);
});
ok("token compare", () => {
  assert.equal(constantTimeEqual("abc", "abc"), true);
  assert.equal(constantTimeEqual("abc", "abd"), false);
  assert.equal(constantTimeEqual("abc", "ab"), false);
});
console.log(`${n} tests passed`);
import { record, dayLevel, uptime, istDay } from "../src/logic.ts";
{
  const chk = [{ name: "a", label: "A", public: true }];
  let st = null, h = null;
  const run = (m, isOk) => { const res = step(st, [r("a", isOk)], chk, t(m)); st = res.state; h = record(h, st, res.alerts, chk, t(m)); return res; };
  run(0, true); run(1, false); run(2, false); run(3, false); run(4, true); run(5, true);
  const d = h.days.a[istDay(t(0))];
  assert.equal(d.n, 6); assert.equal(d.down, 3, "three outage minutes: 1, 2 and 3");
  assert.equal(h.incidents.length, 1); assert.equal(h.incidents[0].start, t(1).toISOString()); assert.equal(h.incidents[0].end, t(4).toISOString());
  assert.equal(dayLevel(d), "minor"); assert.equal(dayLevel(undefined), "none"); assert.equal(dayLevel({ n: 10, down: 0 }), "up"); assert.equal(dayLevel({ n: 100, down: 45 }), "major");
  assert.equal(uptime(h.days.a).toFixed(1), "50.0");
  // a single failed minute is not an outage
  st = null; h = null; run(0, true); run(1, false); run(2, true);
  assert.equal(h.days.a[istDay(t(0))].down, 0); assert.equal(h.incidents.length, 0);
  // 90 days kept
  let hh = null; let s2 = { at: "", checks: { a: { ok: true, fails: 0, since: "", ms: 1, detail: "", alerted: false } } };
  for (let i = 0; i < 100; i++) hh = record(hh, s2, [], chk, new Date(Date.UTC(2026, 0, 1) + i * 86400000));
  assert.equal(Object.keys(hh.days.a).length, 90);
  console.log("ok history: outage minutes, incidents, colours, uptime, 90 days");
}
{
  const { renderPage } = await import("../src/page.ts");
  const chk = [{ name: "home", label: "campustwin.org", public: true }, { name: "data", label: "Database API", public: true }];
  const now = t(10);
  const st = { at: now.toISOString(), checks: { home: { ok: true, fails: 0, since: "", ms: 1, detail: "secret detail", alerted: false },
    data: { ok: false, fails: 3, since: t(7).toISOString(), ms: 1, detail: "HTTP 502 internal", alerted: true } } };
  const html = renderPage(st, { days: {}, incidents: [{ name: "data", label: "Database API", start: t(7).toISOString(), end: null, detail: "HTTP 502 internal" }] }, chk, now);
  assert.match(html, /Partial outage: Database API/); assert.match(html, /Investigating/);
  assert.equal(/secret detail|HTTP 502 internal/.test(html), false, "no internals on the public page");
  const html2 = renderPage(st, { days: {}, incidents: [{ name: "jobs", label: "Jobs relay and live signals", start: t(7).toISOString(), end: null, detail: "x" }] }, [...chk, { name: "jobs", label: "Jobs relay and live signals", public: false }], now);
  assert.equal(/Jobs relay/.test(html2), false, "an internal check's incident is not on the page");
  assert.equal((html.match(/class="bar /g) || []).length, 180, "90 bars per service");
  console.log("ok page: banner, incident, no internals, 90 bars each");
}
