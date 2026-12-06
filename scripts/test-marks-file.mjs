// node --experimental-strip-types scripts/test-marks-file.mjs
// The Progress page's marks-file reader (src/lib/data/marks-file-logic.ts): finding a student's line in a block, and when a block
// may be trusted (fresh beat, built after the school's oldest pending change).
import assert from "node:assert/strict";
import { lineOf, trusted } from "../src/lib/data/marks-file-logic.ts";
let n = 0; const ok = (name, fn) => { fn(); n++; console.log("ok", name); };

ok("a student's line, first, middle, last; a prefix of another id is not a match", () => {
  const text = '16\t{"a":1}\n17\t{"a":2}\n170\t{"a":3}';
  assert.equal(lineOf(text, 16), '{"a":1}');
  assert.equal(lineOf(text, 17), '{"a":2}');
  assert.equal(lineOf(text, 170), '{"a":3}');
  assert.equal(lineOf(text, 1), null);
  assert.equal(lineOf(text, 18), null);
  assert.equal(lineOf("", 16), null);
});
ok("trust: fresh beat, built after the school's oldest pending change", () => {
  const now = Date.parse("2026-12-06T10:00:00Z");
  const beat = { at: "2026-12-06T09:59:00Z", oldest: { "11": "2026-12-06T09:58:00.000001+00:00" } };
  assert.equal(trusted(beat, "2026-12-06T09:58:30+00:00", 11, now), true, "built after the pending change");
  assert.equal(trusted(beat, "2026-12-06T09:57:00+00:00", 11, now), false, "built before it");
  assert.equal(trusted(beat, "2026-12-06T09:00:00+00:00", 12, now), true, "another school's pending change does not matter");
  assert.equal(trusted({ ...beat, at: "2026-12-06T09:56:00Z" }, "2026-12-06T09:59:30+00:00", 12, now), false, "beat 4 minutes old");
  assert.equal(trusted(null, "2026-12-06T09:59:30+00:00", 12, now), false, "no beat");
  assert.equal(trusted(beat, undefined, 12, now), false, "no build time");
  assert.equal(trusted(beat, "garbage", 12, now), false);
});
console.log(`${n} passed`);
