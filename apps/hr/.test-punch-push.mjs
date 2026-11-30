// Sample payloads from the machines, through the parsers the route handlers use. Run: node --experimental-strip-types .test-punch-push.mjs
import assert from "node:assert/strict";
import { parseAdms, parseHikvision, parseVendor, normaliseStamp, admsOptions, firstJson } from "./src/lib/punch-push.ts";

// ZKTeco ADMS ATTLOG (tab separated: PIN, time, status, verify, workcode, ...)
const adms = "101\t2026-11-30 09:01:02\t0\t1\t0\t0\t0\n102\t2026-11-30 09:02:10\t1\t15\t0\n\nbad\tnot-a-date\n1003\t2026-02-30 09:00:00\t0\t1\n";
assert.deepEqual(parseAdms(adms), [{ u: "101", t: "2026-11-30 09:01:02" }, { u: "102", t: "2026-11-30 09:02:10" }]);
assert.match(admsOptions("SN123"), /^GET OPTION FROM: SN123\nATTLOGStamp=None/);

// Hikvision multipart event push (JSON part followed by picture bytes)
const boundary = "MIME_boundary";
const hik = `--${boundary}\r\nContent-Disposition: form-data; name="event_log"\r\nContent-Type: application/json\r\n\r\n` +
  JSON.stringify({ ipAddress: "10.0.0.5", dateTime: "2026-11-30T09:15:00+05:30", eventType: "AccessControllerEvent",
    AccessControllerEvent: { majorEventType: 5, subEventType: 75, employeeNoString: "205", name: "A B" } }) + `\r\n--${boundary}\r\nContent-Type: image/jpeg\r\n\r\n\xff\xd8{not json}\r\n--${boundary}--`;
assert.deepEqual(parseHikvision(hik), [{ u: "205", t: "2026-11-30T09:15:00+05:30" }]);
assert.deepEqual(parseHikvision(JSON.stringify({ eventType: "heartBeat" })), []);
assert.deepEqual(parseHikvision(JSON.stringify({ dateTime: "2026-11-30T09:15:00+05:30", AccessControllerEvent: { majorEventType: 5 } })), []);

// COSEC-style form and JSON, BioStar events/search shape, generic
assert.deepEqual(parseVendor("cosec", "userid=77&date=30%2F11%2F2026&time=09%3A30%3A00", "application/x-www-form-urlencoded"), [{ u: "77", t: "2026-11-30 09:30:00" }]);
assert.deepEqual(parseVendor("cosec", JSON.stringify({ userid: 78, date: "30112026", time: "093100" }), "application/json"), [{ u: "78", t: "2026-11-30 09:31:00" }]);
assert.deepEqual(parseVendor("biostar", JSON.stringify({ EventCollection: { rows: [{ datetime: "2026-11-30T04:00:00.00Z", user_id: { user_id: "9", name: "X" } }, { datetime: "2026-11-30T04:05:00.00Z", user_id: { user_id: "" } }] } }), "application/json"),
  [{ u: "9", t: "2026-11-30T04:00:00Z" }]);
assert.deepEqual(parseVendor("realtime", JSON.stringify([{ pin: "5", timestamp: "2026-11-30 10:00" }]), "application/json"), [{ u: "5", t: "2026-11-30 10:00:00" }]);
assert.deepEqual(parseVendor("generic", JSON.stringify({ punches: [{ user: "6", time: "2026-11-30 10:01:00" }] }), "application/json"), [{ u: "6", t: "2026-11-30 10:01:00" }]);
assert.deepEqual(parseVendor("generic", "garbage", "text/plain"), []);
assert.deepEqual(parseVendor("unknown-vendor", "{}", ""), []);

// stamps
assert.equal(normaliseStamp("2026-11-30T09:00:00+0530"), "2026-11-30T09:00:00+05:30");
assert.equal(normaliseStamp("2026-13-01 09:00:00"), null);
assert.equal(normaliseStamp("1999-01-01 09:00:00"), null);
assert.equal(firstJson("no json"), null);

// limit of rows
const many = Array.from({ length: 1500 }, (_, i) => `${i + 1}\t2026-11-30 09:00:00\t0`).join("\n");
assert.equal(parseAdms(many).length, 1000);
console.log("punch push parsers: all passed");
