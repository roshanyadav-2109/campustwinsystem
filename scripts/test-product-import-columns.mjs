// Offline test of the column matching of Eternity HR and Finance (node --experimental-strip-types scripts/test-product-import-columns.mjs):
// made-up files with many headings, in which every column ends up matched, kept or left out; and the old templates read as before.
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { register } from "node:module";

const hook = `import { existsSync } from "node:fs"; import { fileURLToPath } from "node:url";
export async function resolve(s, c, next) {
  const u = s.startsWith(".") ? new URL(s, c.parentURL) : null;
  if (u && !/\\.[a-z]+$/.test(u.pathname)) for (const x of [".ts", ".tsx"]) if (existsSync(fileURLToPath(u.href + x))) return next(u.href + x, c);
  return next(s, c);
}`;
register(`data:text/javascript,${encodeURIComponent(hook)}`);
const root = new URL("../apps/", import.meta.url);
const C = await import(new URL("hr/src/lib/columns.ts", root).href);
const { IMPORT_COLUMNS } = await import(new URL("hr/src/lib/people.ts", root).href);
const { PAYER_FIELDS, payerRow } = await import(new URL("finance/src/lib/payer-fields.ts", root).href);
const V = await import(new URL("finance/src/lib/vch-import.ts", root).href);
const { CSV_TEMPLATES, aliasesFor } = await import(new URL("finance/src/lib/csv.ts", root).href);

// the two products carry the same rules
const body = (p) => readFileSync(new URL(p, root), "utf8").replace(/\r\n/g, "\n").split("\n").filter((l) => !l.startsWith("//")).join("\n");
assert.equal(body("hr/src/lib/columns.ts"), body("finance/src/lib/columns.ts"));
assert.ok(existsSync(new URL("hr/src/components/import/column-match.tsx", root)));

const staff = IMPORT_COLUMNS.map((c) => ({ key: c.key, label: c.head, required: c.key === "code" || c.key === "full_name", aliases: c.alias }));

// 1. HR template: the same columns go to the same fields
{
  const sheet = C.readSheet([IMPORT_COLUMNS.map((c) => c.head), IMPORT_COLUMNS.map((c) => c.sample)]);
  // a column that is empty in the sample keeps its heading
  assert.equal(sheet.headings.length, IMPORT_COLUMNS.length);
  assert.deepEqual(C.autoMatch(staff, sheet.headings), IMPORT_COLUMNS.map((c) => c.key));
}

// 2. a staff file from another software: nothing is dropped
{
  const extra = Array.from({ length: 60 }, (_, i) => `Old field ${i + 1}`);
  const heads = ["Emp Code", "Name", ...extra, "Adhar No", "Login Password", "Remarks", "Remarks", ""];
  const row = ["E1", "Sample Asha", ...extra.map((_, i) => `v${i}`), "1234 5678 9012", "secret", "a", "b", "no heading"];
  const sheet = C.readSheet([[], heads, row, []]);
  assert.equal(sheet.headings.length, heads.length);
  assert.equal(sheet.headings.at(-2), "Remarks (2)");
  assert.equal(sheet.data[0].line, 3);
  const targets = C.autoMatch(staff, sheet.headings);
  assert.equal(targets[0], "code");
  assert.equal(targets[1], "full_name");
  assert.equal(targets[heads.indexOf("Login Password")], C.OUT);
  assert.equal(targets.filter((t) => t === C.EXTRA).length, 60 + 4);
  const [r] = C.splitRows(sheet, targets);
  assert.equal(r.extras.length, 64);
  assert.equal(r.extras.find((e) => e.heading === "Adhar No").value, "XXXX XXXX 9012");
  assert.ok(!JSON.stringify(r).includes("secret") && !JSON.stringify(r).includes("1234 5678"));
  // remembered matching wins, by heading
  const again = C.autoMatch(staff, sheet.headings, { oldfield1: "department", remarks: C.OUT });
  assert.equal(again[2], "department");
  assert.equal(again[heads.indexOf("Remarks")], C.OUT);
  assert.deepEqual(C.missingFields(staff, C.autoMatch(staff, ["Something"])).map((f) => f.key), ["code", "full_name"]);
  // what we received holds every column
  const csv = C.receivedCsv(sheet.headings, [{ raw: r.raw, note: "Why" }]);
  assert.equal(csv.split("\r\n")[0].split(",").length, heads.length + 1);
}

// 3. Finance students: the old paste reads as before; unknown columns and a bad email are kept
{
  const old = C.readSheet([["admission_no", "name", "class", "section", "category", "guardian", "phone", "email"], ["A1", "Asha", "5", "B", "General", "Ravi", "9000000000", "a@example.com"]]);
  assert.deepEqual(C.autoMatch(PAYER_FIELDS, old.headings), PAYER_FIELDS.map((f) => f.key));
  const sheet = C.readSheet([["Roll No", "Student Name", "Mobile", "Email", "Bus route"], ["A2", "Meena", "9000000001", "not an email", "R4"]]);
  const t = C.autoMatch(PAYER_FIELDS, sheet.headings);
  assert.deepEqual(t, ["admission_no", "name", "phone", "email", C.EXTRA]);
  const p = payerRow(C.splitRows(sheet, t)[0]);
  assert.equal(p.email, "");
  assert.deepEqual(p.extras, [{ heading: "Bus route", value: "R4" }, { heading: "Email", value: "not an email" }]);
}

// 4. Finance lists and vouchers
{
  for (const kind of ["chart", "parties", "opening"]) {
    const fields = CSV_TEMPLATES[kind].head.map((k) => ({ key: k, label: k, aliases: aliasesFor(k) }));
    assert.deepEqual(C.autoMatch(fields, CSV_TEMPLATES[kind].head), CSV_TEMPLATES[kind].head);
  }
  const heads = ["type", "number", "date", "ledger", "debit", "credit", "narration", "Cost centre"];
  const map = V.autoMap(heads, "generic");
  assert.deepEqual(V.vchTargets(heads, map, []), [...heads.slice(0, 7), "extra"]);
  const r = V.applyRemembered(heads, map, { costcentre: "reference", narration: "out" });
  assert.deepEqual(V.vchTargets(heads, r.map, r.out), [...heads.slice(0, 6), "out", "reference"]);
}

// 5. parts stay small
assert.equal(C.inParts(Array.from({ length: 1200 }, (_, i) => i), 500).length, 3);
// 6. Alumni carries the same rules and screens; a value a field cannot hold is kept, and nothing is dropped
assert.equal(body("alumni/src/lib/columns.ts"), body("finance/src/lib/columns.ts"));
{
  const A = await import(new URL("alumni/src/lib/import.ts", root).href);
  const old = C.readSheet(A.parseSheet(A.TEMPLATE));
  const t = C.autoMatch(A.fieldsFor(false), old.headings);
  assert.ok(!t.includes(C.EXTRA) && !t.includes(C.OUT));
  const sheet = C.readSheet(A.parseSheet("Student Name,Year of passing,Email ID,id,House\nAsha,2018-19,none,77,Blue"));
  const m = C.autoMatch(A.fieldsFor(false), sheet.headings);
  assert.deepEqual(m, ["full_name", "batch_year", "email", C.EXTRA, C.EXTRA]);
  const [r] = C.splitRows(sheet, m).map(A.rowFor);
  assert.deepEqual(r.v, { full_name: "Asha" });
  assert.deepEqual(r.extras.map((e) => e.value), ["77", "Blue", "2018-19", "none"]);
  assert.equal(C.autoMatch(A.fieldsFor(true), sheet.headings)[3], "source_ref");
}

// 7. Placement students and questions
assert.equal(body("placement/src/lib/columns.ts"), body("finance/src/lib/columns.ts"));
{
  const P = await import(new URL("placement/src/lib/import.ts", root).href);
  const old = C.readSheet(P.parseSheet(P.TEMPLATE));
  assert.deepEqual(C.autoMatch(P.fieldsFor(false), old.headings), P.fieldsFor(false).map((f) => f.key));
  const sheet = C.readSheet(P.parseSheet("Reg No,Student Name,DOB,Gender,SSC %,Email,Hostel\n21,Asha,31/07/2004,F,91%,n.a.,Yes"));
  const [r] = C.splitRows(sheet, C.autoMatch(P.fieldsFor(false), sheet.headings)).map(P.rowFor);
  assert.deepEqual(r.v, { roll_number: "21", full_name: "Asha", dob: "2004-07-31", gender: "female", tenth_pct: "91" });
  assert.deepEqual(r.extras.map((e) => e.value), ["Yes", "n.a."]);
  const q = C.readSheet(P.parseSheet("topic,kind,question,option1,option2,answer,marks,difficulty,explanation,tolerance,Outcome\nSums,single,2+2,3,4,2,1,easy,,,CO1"));
  const [row] = C.splitRows(q, C.autoMatch(P.QUESTION_FIELDS, q.headings)).map(P.questionRow);
  assert.deepEqual(row.v.options, ["3", "4"]);
  assert.deepEqual(row.v.answer, [1]);
  assert.deepEqual(row.extras, [{ heading: "Outcome", value: "CO1" }]);
}

// 8. Operations: a value a field cannot hold is kept
assert.equal(body("ops/src/lib/columns.ts"), body("finance/src/lib/columns.ts"));
{
  const O = await import(new URL("ops/src/lib/sheet-rows.ts", root).href);
  const cols = [{ key: "name", head: "Item", required: true, sample: "" }, { key: "min_stock", head: "Minimum", ok: /^\d+$/, sample: "" }];
  const sheet = C.readSheet([["Item", "Minimum", "Supplier"], ["Paper", "ten reams", "QA Traders"]]);
  const [r] = C.splitRows(sheet, C.autoMatch(O.fieldsOf(cols), sheet.headings)).map((x) => O.sheetRow(cols, x));
  assert.deepEqual(r.v, { name: "Paper" });
  assert.deepEqual(r.extras.map((e) => e.value), ["QA Traders", "ten reams"]);
}

// 9. Desk: old requests and the certificate register
assert.equal(body("desk/src/lib/columns.ts"), body("finance/src/lib/columns.ts"));
{
  const D = await import(new URL("desk/src/lib/import-fields.ts", root).href);
  const t = C.readSheet([["Ticket ID", "Summary", "State", "Ward", "Password"], ["O-1", "QA", "closed", "Block B", "abc"]]);
  const tt = C.autoMatch(D.TICKET_FIELDS, t.headings);
  assert.deepEqual(tt, ["source_ref", "subject", "status", "extra", "out"]);
  assert.deepEqual(C.splitRows(t, tt)[0].extras, [{ heading: "Ward", value: "Block B" }]);
  const c = C.readSheet([["Admission No", "Certificate Type", "TC No", "Issue Date", "Ledger"], ["QA1", "transfer", "7", "2020-01-05", "4"]]);
  assert.deepEqual(C.autoMatch(D.CERT_FIELDS, c.headings), ["admission_no", "kind", "number", "issued_on", "extra"]);
}

console.log("product import columns: all good");
