// node --experimental-strip-types test/run.mjs
import assert from "node:assert/strict";
import { step, heartbeatResult, alertText, constantTimeEqual, FAILS_TO_ALERT } from "../src/logic.ts";
const checks = [{ name: "a", label: "A", public: true }, { name: "b", label: "B", public: true }];
const t = (m) => new Date(Date.UTC(2026, 11, 6, 10, m));
const r = (name, ok) => ({ name, ok, ms: 10, detail: ok ? "200" : "HTTP 502" });
let n = 0; const ok = (name, fn) => { fn(); n++; console.log("ok", name); };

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
