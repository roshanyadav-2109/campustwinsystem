// Node test for the iCalendar writer (RFC 5545). Run: node scripts/test-0310-ics.mjs  (Node 22.6+ strips the types itself)
import assert from "node:assert/strict";
import { buildIcs, foldLine, escapeText } from "../apps/hr/src/lib/ics.ts";

// escaping (3.3.11)
assert.equal(escapeText("a,b;c\\d\ne"), "a\\,b\\;c\\\\d\\ne");
assert.equal(escapeText("x\u0000y"), "xy");

// folding: every physical line <= 75 octets, continuation starts with one space, unfolding gives back the text, no split inside UTF-8
const long = "SUMMARY:" + "नमस्ते ".repeat(40) + "end";
const folded = foldLine(long);
for (const [i, l] of folded.split("\r\n").entries()) {
  assert.ok(Buffer.byteLength(l) <= 75, `line ${i} is ${Buffer.byteLength(l)} octets`);
  if (i > 0) assert.ok(l.startsWith(" "));
}
assert.equal(folded.replace(/\r\n /g, ""), long);
assert.equal(foldLine("SHORT:x"), "SHORT:x");
const ascii = "X:" + "a".repeat(200);
assert.equal(foldLine(ascii).replace(/\r\n /g, ""), ascii);

// a calendar
const ics = buildIcs('Acme, HR; "leave"', [
  { uid: "leave-1@eternity-hr", stamp: "2026-12-01T05:00:00Z", allday: true, start: "2026-12-03", end: "2026-12-05", summary: "On leave", desc: "Half day, with a; note" },
  { uid: "shift-1@eternity-hr", stamp: null, allday: false, start: "2026-12-03T09:00:00", end: "2026-12-03T18:00:00", summary: "General shift" },
  { uid: "hol@eternity-hr", stamp: "2026-12-01T05:00:00Z", allday: true, start: "2026-12-25", end: "2026-12-26", summary: "Holiday: Christmas" },
], "2026-12-01T00:00:00Z");
assert.ok(ics.endsWith("END:VCALENDAR\r\n"));
assert.ok(!/[^\r]\n/.test(ics), "every line break is CRLF");
const lines = ics.split("\r\n").slice(0, -1);
assert.equal(lines[0], "BEGIN:VCALENDAR");
assert.ok(lines.includes("VERSION:2.0") && lines.some((l) => l.startsWith("PRODID:")));
for (const l of lines) assert.ok(Buffer.byteLength(l) <= 75, "line too long: " + l);
const flat = ics.replace(/\r\n /g, "");
assert.ok(flat.includes('X-WR-CALNAME:Acme\\, HR\\; "leave"'));
assert.ok(flat.includes("DTSTART;VALUE=DATE:20261203") && flat.includes("DTEND;VALUE=DATE:20261205"));
assert.ok(flat.includes("DTSTART;TZID=Asia/Kolkata:20261203T090000"));
assert.ok(flat.includes("DESCRIPTION:Half day\\, with a\\; note"));
assert.ok(flat.includes("BEGIN:VTIMEZONE\r\nTZID:Asia/Kolkata") && flat.includes("TZOFFSETTO:+0530"));
assert.ok(flat.includes("DTSTAMP:20261201T050000Z") && flat.includes("DTSTAMP:20261201T000000Z"));
// balanced components
const count = (s) => flat.split("\r\n").filter((l) => l === s).length;
for (const c of ["VEVENT", "VTIMEZONE", "STANDARD"]) assert.equal(count("BEGIN:" + c), count("END:" + c));
assert.equal(count("BEGIN:VEVENT"), 3);
// no timezone block when everything is all-day
assert.ok(!buildIcs("x", [{ uid: "a", allday: true, start: "2026-01-01", end: "2026-01-02", summary: "s" }], "2026-01-01T00:00:00Z").includes("VTIMEZONE"));
// an injected newline in a name cannot add a property
const evil = buildIcs("x", [{ uid: "a", allday: true, start: "2026-01-01", end: "2026-01-02", summary: "A\r\nATTENDEE:mailto:x@y.z" }], "2026-01-01T00:00:00Z");
assert.ok(!evil.split("\r\n").some((l) => l.startsWith("ATTENDEE")));
console.log("test-0310-ics OK");
