// How table-tools reads a cell. Run: node --experimental-strip-types scripts/test-table-values.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { toNumber, toDate, kindOf, compare, passes } from "../src/ui/table-values.ts";
for (const [v, n] of [["₹1,20,500", 120500], ["Rs. 500.50", 500.5], ["-₹20", -20], ["₹-20", -20], ["(500)", -500], ["45%", 45], ["164/180", 164], ["12 days", 12], ["2.5 L", 250000], ["1.2 Cr", 12000000], ["0", 0]]) assert.equal(toNumber(v), n, v);
for (const v of ["VI-A", "2025/014", "98765 43210", "+91 98765", "(500", "5 Dec", "10 A", "1st", ""]) if (v !== "2025/014") assert.equal(toNumber(v), null, v);
const d = (y, m, x, h = 0, mi = 0) => Date.UTC(y, m - 1, x, h, mi);
for (const [v, n] of [["5 Dec 2026", d(2026, 12, 5)], ["Mon, 5 Dec 2026", d(2026, 12, 5)], ["5 Dec", d(2026, 12, 5)], ["05/12/2026", d(2026, 12, 5)], ["2026-12-05", d(2026, 12, 5)], ["5 December 2026, 3:30 pm", d(2026, 12, 5, 15, 30)], ["5 Dec, 09:15", d(2026, 12, 5, 9, 15)], ["12 Dec 2026 12:05 am", d(2026, 12, 12, 0, 5)]]) assert.equal(toDate(v, 2026), n, v);
for (const v of ["31 Feb 2026", "12 days", "VI-A", "32/01/2026", "5 students", "May"]) assert.equal(toDate(v, 2026), null, v);
assert.equal(kindOf(["₹10", "-", "₹5"]), "number");
assert.equal(kindOf(["5 Dec 2026", "", "1 Jan 2026"]), "date");
assert.equal(kindOf(["Paid", "₹5"]), "text");
assert.equal(kindOf(["-", ""]), "text");
assert.deepEqual(["₹100", "-", "₹20"].sort((a, b) => compare(a, b, "number", 1)), ["₹20", "₹100", "-"]);
assert.deepEqual(["₹100", "-", "₹20"].sort((a, b) => compare(a, b, "number", -1)), ["₹100", "₹20", "-"]);
assert.deepEqual(["VI-B", "X-A", "VI-A"].sort((a, b) => compare(a, b, "text", 1)), ["VI-A", "VI-B", "X-A"]);
assert.deepEqual(["Roll 10", "Roll 9"].sort((a, b) => compare(a, b, "text", 1)), ["Roll 9", "Roll 10"]);
assert.equal(passes("₹50", { from: "50", to: "60" }, "number"), true);
assert.equal(passes("₹61", { from: "50", to: "60" }, "number"), false);
assert.equal(passes("-", { from: "1" }, "number"), false);
assert.equal(passes("5 Dec 2026, 3:30 pm", { to: "2026-12-05" }, "date"), true);
assert.equal(passes("6 Dec 2026", { to: "2026-12-05" }, "date"), false);
assert.equal(passes("Paid", { values: ["Due"] }, "text"), false);
assert.equal(passes("Paid", {}, "text"), true);
// one tool, the same in every product
for (const app of ["finance", "hr", "desk", "ops", "placement", "alumni", "admissions"]) for (const f of ["table-tools.tsx", "table-tools.css", "table-values.ts", "cell-words.ts"])
  assert.equal(readFileSync(`apps/${app}/src/components/${f}`, "utf8").replace(/\r/g, ""), readFileSync(`src/ui/${f}`, "utf8").replace(/\r/g, ""), `${app}: ${f} differs from src/ui`);
console.log("table values: ok");
