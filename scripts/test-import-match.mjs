// Offline test of the import matching (node --experimental-strip-types scripts/test-import-match.mjs): made-up files with 60 or
// more headings, in which every single column ends up matched, kept or left out by choice; and the empty sheets of the old
// import still read exactly as before.
import assert from "node:assert/strict";
import { register } from "node:module";
const hook = `import { existsSync } from "node:fs"; import { fileURLToPath } from "node:url";
export async function resolve(s, c, next) {
  const u = s.startsWith("@/") ? new URL(s.slice(2), ${JSON.stringify(new URL("../src/", import.meta.url).href)}) : s.startsWith(".") ? new URL(s, c.parentURL) : null;
  if (u && !/\\.[a-z]+$/.test(u.pathname)) for (const x of [".ts", ".tsx"]) if (existsSync(fileURLToPath(u.href + x))) return next(u.href + x, c);
  return next(u ? u.href : s, c);
}`;
register(`data:text/javascript,${encodeURIComponent(hook)}`);
const { SPECS, templateRows } = await import("@/app/dashboard/settings/import/specs");
const M = await import("@/app/dashboard/settings/import/match");
const { readImport, TEMPLATE_HEADERS } = await import("@/app/dashboard/students/manage/rules");
const spec = (k) => SPECS.find((s) => s.kind === k);
const sections = [{ id: 1, label: "VIII-A", className: "VIII", sectionName: "A", classLevel: 8 }];

// 1. the present template: the same columns, the same values, the same checked rows as before
{
  const t = templateRows(spec("students"));
  assert.deepEqual(t.headers, [...TEMPLATE_HEADERS]);
  const row = [...t.example]; row[4] = "VIII-A";
  const sheet = M.readSheet([t.headers, row]);
  const targets = M.autoMatch(spec("students"), sheet.headings, "generic");
  assert.deepEqual(targets, spec("students").columns.map((c) => c.key));
  const [r] = M.buildRows(spec("students"), sheet, targets).rows;
  const p = M.studentParts(spec("students"), r);
  assert.equal(p.hasMore, false);
  assert.equal(p.extras.length, 0);
  assert.deepEqual(readImport([[...TEMPLATE_HEADERS], p.base], sections), readImport([t.headers, row], sections));
  for (const s of SPECS) {
    const h = templateRows(s).headers;
    assert.deepEqual(M.autoMatch(s, h, "generic"), s.columns.map((c) => c.key), `${s.kind} template`);
  }
}

// 2. a file from another software with 60+ headings
const HEADINGS = ["Sr No", "Admission Number", "First Name", "Middle Name", "Last Name", "DOB", "Gender", "Class", "Section", "Roll Number",
  "Father Name", "Father Mobile", "Father Email", "Father Occupation", "Father Organisation", "Father Annual Income",
  "Mother Name", "Mother Mobile No", "Mother Email ID", "Mother Occupation", "Guardian Name", "Guardian Phone", "Student Mobile", "Student Email",
  "Date of Admission", "Admitted Class", "Previous School", "Mother Tongue", "Nationality", "Place of Birth", "Blood Group", "House",
  "Address", "City", "State", "Pin Code", "Permanent Address", "Permanent City", "Emergency Contact", "Emergency Phone",
  "APAAR ID", "PEN", "Aadhaar No", "Category", "Religion", "BPL", "Minority", "Medium", "Stream", "Height", "Weight",
  "Allergies", "Medical Notes", "RTE", "University Reg No", "Sub Caste", "Biometric Code", "Library Card", "Bus Pass No", "Sibling Info",
  "Bank Account No", "Portal Password", "Remarks", "Remarks", "", "Father Aadhaar No"];
const value = { "Sr No": "1", "Admission Number": "A-1", "First Name": "Asha", "Middle Name": "K", "Last Name": "Rao", DOB: "01/02/2014", Gender: "F", Class: "VIII", Section: "A", "Roll Number": "3",
  "Father Name": "Ravi Rao", "Father Mobile": "9000000001", "Mother Name": "Sita Rao", "Mother Mobile No": "9000000002", "Guardian Name": "Om Rao", "Student Mobile": "9000000003", "Student Email": "asha@example.com",
  "Date of Admission": "05/04/2019", "Blood Group": "b+", "Pin Code": "302001", "Aadhaar No": "1234 5678 9012", Category: "OBC-A", "Portal Password": "hunter2", "Father Aadhaar No": "999988887777",
  "Permanent Address": "Old lane", Height: "tall" };
{
  assert.ok(HEADINGS.length >= 60);
  const sheet = M.readSheet([HEADINGS, HEADINGS.map((h) => value[h] ?? "x")]);
  assert.equal(sheet.headings.length, HEADINGS.length);
  assert.equal(new Set(sheet.headings).size, sheet.headings.length);
  const targets = M.autoMatch(spec("students"), sheet.headings, "generic");
  const n = M.countTargets(targets);
  assert.equal(n.matched + n.extra + n.out, HEADINGS.length);
  assert.equal(n.out, 1); // the password
  assert.ok(n.matched >= 50, `matched ${n.matched}`);
  const fields = targets.filter((t) => t !== "extra" && t !== "out");
  assert.equal(new Set(fields).size, fields.length);
  const at = (h) => targets[sheet.headings.indexOf(h)];
  assert.equal(at("Father Name"), "father.name");
  assert.equal(at("Guardian Phone"), "guardian.phone");
  assert.equal(at("Student Mobile"), "studentPhone");
  assert.equal(at("Aadhaar No"), "identity.aadhaar_last4");
  assert.equal(at("Sub Caste"), "extra");
  const [r] = M.buildRows(spec("students"), sheet, targets).rows;
  const p = M.studentParts(spec("students"), r);
  assert.equal(p.base[0], "Asha K Rao");
  assert.equal(p.base[4], "VIII-A");
  assert.deepEqual(readImport([[...TEMPLATE_HEADERS], p.base], sections).rows[0].errors, []);
  assert.deepEqual(p.more.parents.map((x) => [x.relation, x.phone]), [["Father", "9000000001"], ["Mother", "9000000002"], ["Guardian", "x"].map((v) => (v === "x" ? "" : v))]);
  assert.equal(p.more.identity.aadhaar_last4, "9012");
  assert.equal(p.more.profile.blood_group, "B+");
  assert.equal(p.more.profile.perm_same, false);
  assert.ok(!JSON.stringify([p, r.raw]).includes("5678"), "Aadhaar carried in full");
  assert.ok(!JSON.stringify([p, r.raw]).includes("99998888"), "a parent's Aadhaar carried in full");
  assert.ok(!JSON.stringify([p, r.raw]).includes("hunter2"), "a password carried");
  // every filled cell is somewhere: saved, kept, or the password that is left out
  const all = JSON.stringify([p.base, p.more, p.extras]);
  for (const h of sheet.headings) {
    const t = at(h);
    if (t === "out") continue;
    if (t === "extra") assert.ok(p.extras.some((e) => e.heading === h), `${h} not kept`);
    else assert.ok(r.v[t] !== undefined, `${h} lost`);
  }
  assert.ok(all.includes("tall") && p.extras.some((e) => e.heading === "Height"), "a value we cannot read is kept");
  assert.ok(p.extras.some((e) => e.heading === "Category" && e.restricted), "an unread category is kept for the office only");
  // by choice, and remembered
  const mine = M.autoMatch(spec("students"), sheet.headings, "generic", { srno: "out", subcaste: "out", biometriccode: "extra", fathername: "extra" });
  assert.equal(mine[0], "out");
  assert.equal(mine[sheet.headings.indexOf("Father Name")], "extra");
  const m = M.countTargets(mine);
  assert.equal(m.matched + m.extra + m.out, HEADINGS.length);
  assert.equal(m.out, 3);
}

// 3. the other person kinds and a kind that is not about a person, each with 60+ headings
for (const k of ["staff", "left_students", "past_classes", "student_other", "library"]) {
  const headings = [...templateRows(spec(k)).headers, ...Array.from({ length: 62 }, (_, i) => `Old column ${i + 1}`)];
  const sheet = M.readSheet([headings, headings.map((_, i) => `v${i}`)]);
  for (const source of ["generic", "fedena", "camu", "entab"]) {
    const targets = M.autoMatch(spec(k), sheet.headings, source);
    const n = M.countTargets(targets);
    assert.deepEqual([n.matched, n.extra, n.out], [spec(k).columns.length, 62, 0], `${k} ${source}`);
  }
  const b = M.buildRows(spec(k), sheet, M.autoMatch(spec(k), sheet.headings, "generic"));
  assert.equal(b.rows[0].extras.length, 62);
}

// 4. 5,000 students go in parts
{
  const sheet = M.readSheet([[...TEMPLATE_HEADERS, "Hobby"], ...Array.from({ length: 5000 }, (_, i) => [`S ${i}`, `A${i}`, "", "M", "VIII-A", "", "", "", "", "", "", "", "Chess"])]);
  const b = M.buildRows(spec("students"), sheet, M.autoMatch(spec("students"), sheet.headings, "generic"));
  const parts = M.inParts(b.rows, 200);
  assert.equal(parts.reduce((n, p) => n + p.length, 0), 5000);
  assert.ok(parts.every((p) => p.length <= 200 && JSON.stringify(p).length < 900_000));
}
// 5. "Std" and "Div" are the class and section
{
  const h = ["SR No.", "Student Name", "Std", "Div"];
  assert.deepEqual(M.autoMatch(spec("students"), h, "generic"), ["admissionNo", "fullName", "@class", "@section"]);
}
console.log("test-import-match OK");
