// End-to-end check of Eternity HR phase 1 against the live database, through the
// same PostgREST path the app uses (real sign-in, row security, RPC argument
// shapes). Makes one fictional organisation and two logins, and removes them.
// Run from the repo root: node scripts/e2e-hr-people.mjs
// Reads connection details from apps/hr/.env.local (never printed).
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(new URL("../apps/hr/package.json", import.meta.url));
const { createClient } = require("@supabase/supabase-js");

const env = Object.fromEntries(
  readFileSync(new URL("../apps/hr/.env.local", import.meta.url), "utf8")
    .split(/\r?\n/).filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim().replace(/^"|"$/g, "")]),
);
const URL_ = env.NEXT_PUBLIC_SUPABASE_URL, ANON = env.NEXT_PUBLIC_SUPABASE_ANON_KEY, SERVICE = env.SUPABASE_SERVICE_ROLE_KEY;
const opts = { auth: { autoRefreshToken: false, persistSession: false } };
const svcCore = createClient(URL_, SERVICE, { ...opts, db: { schema: "core" } });
const svcHr = createClient(URL_, SERVICE, { ...opts, db: { schema: "hr" } });
const svcAuth = createClient(URL_, SERVICE, opts).auth.admin;

let failures = 0;
const ok = (cond, msg) => { if (cond) console.log("  ok  ", msg); else { failures++; console.log("  FAIL", msg); } };
const stamp = Date.now().toString(36);
const password = "Tt-" + crypto.randomUUID();
let org, adminUser, empUser;

async function login(email) {
  const c = createClient(URL_, ANON, { ...opts, db: { schema: "hr" } });
  const { error } = await c.auth.signInWithPassword({ email, password });
  if (error) throw new Error("sign-in failed: " + error.message);
  return c;
}

try {
  // ---------------------------------------------------------------- set-up
  const mk = async (tag) => {
    const { data, error } = await svcAuth.createUser({ email: `hr-e2e-${tag}-${stamp}@example.com`, password, email_confirm: true });
    if (error) throw error;
    return data.user;
  };
  adminUser = await mk("admin");
  empUser = await mk("emp");
  const o = await svcCore.from("organisation").insert({ name: "Sample — HR people e2e " + stamp, kind: "school" }).select("id").single();
  if (o.error) throw o.error;
  org = o.data.id;
  await svcCore.from("subscription").insert({ org_id: org, product_code: "hr", status: "active" });
  await svcCore.from("membership").insert({ org_id: org, user_id: adminUser.id, role: "owner" });
  await svcHr.from("role_grant").insert({ org_id: org, user_id: adminUser.id, role: "hr_head" });
  const loc = await svcHr.from("location").insert({ org_id: org, name: "Main campus", state: "Karnataka" }).select("id").single();
  if (loc.error) throw loc.error;

  const admin = await login(adminUser.email);
  const emp = await login(empUser.email);

  // ---------------------------------------------------------------- employee master
  console.log("employee master");
  const dept = await admin.from("department").insert({ org_id: org, name: "Science" }).select("id").single();
  const e1 = await admin.from("employee").insert({
    org_id: org, code: "E-001", full_name: "Asha Rao", email: empUser.email, department_id: dept.data.id, location_id: loc.data.id,
    staff_category: "teaching", post_type: "aided", employment_type: "probation", date_of_joining: "2024-06-01", probation_end: "2025-06-01",
  }).select("id").single();
  ok(!e1.error, "HR adds an employee with the new fields");
  const empId = e1.data.id;
  const mine = await emp.from("employee").select("id, full_name").eq("org_id", org);
  ok(mine.data?.length === 1 && mine.data[0].id === empId, "the employee sees only their own record");

  const sp = await admin.rpc("save_personal", { p_employee: empId, p_data: { phone: "9876543210", blood_group: "O+", address_current: "12 Park Road", pincode: "560001" } });
  ok(!sp.error, "save_personal with a jsonb body");
  const st = await admin.rpc("save_statutory", { p_employee: empId, p_data: { uan: "100200300400", aadhaar_last4: "4321", pan: "ABCDE1234F", bank_account: "123456789012", ifsc: "SBIN0001234", bank_name: "SBI" } });
  ok(!st.error, "save_statutory with PAN and bank");
  const priv = await admin.from("employee_private").select("pan_masked, bank_account_masked, uan").eq("employee_id", empId).single();
  ok(priv.data?.pan_masked === "XXXXXX234F" && priv.data?.bank_account_masked === "XXXXXX9012", "PAN and account come back masked");
  const sec = await admin.from("employee_secret").select("*");
  ok(!!sec.error || !sec.data?.length, "ciphertext table is closed to the app");
  const rv = await admin.rpc("reveal_statutory", { p_employee: empId });
  ok(rv.data?.[0]?.o_pan === "ABCDE1234F", "HR reveals PAN (logged)");
  const empPriv = await emp.from("employee_private").select("pan_masked").eq("employee_id", empId).single();
  ok(empPriv.data?.pan_masked === "XXXXXX234F", "the employee reads their own masked details");
  const empSave = await emp.rpc("save_statutory", { p_employee: empId, p_data: { uan: "999999999999" } });
  ok(!!empSave.error, "the employee cannot change statutory details directly");
  const empPersonal = await emp.rpc("save_personal", { p_employee: empId, p_data: { phone: "9000000001", emergency_name: "Spouse" } });
  ok(!empPersonal.error, "the employee updates their own contact details");

  // change request and approval
  const rq = await emp.rpc("request_private_change", { p_org: org, p_data: { pan: "ZZZZZ9999Z", bank_account: "555566667777", ifsc: "ICIC0000002" } });
  ok(!rq.error && rq.data, "the employee asks to change PAN and bank");
  const queue = await admin.from("private_change_request").select("id, employee_id, employee:employee!inner(full_name, code)").eq("org_id", org).eq("status", "pending");
  ok(queue.data?.length === 1 && queue.data[0].employee?.code === "E-001", "HR sees the waiting request with the employee's name");
  const dec = await admin.rpc("decide_private_change", { p_request: rq.data, p_approve: true, p_note: "Checked" });
  ok(!dec.error, "HR approves it");
  const rv2 = await emp.rpc("reveal_statutory", { p_employee: empId });
  ok(rv2.data?.[0]?.o_pan === "ZZZZZ9999Z", "the new PAN is in force");

  // service book
  console.log("service book");
  const desig = await admin.from("designation").insert([{ org_id: org, name: "Lecturer" }, { org_id: org, name: "Senior Lecturer" }]).select("id, name");
  const senior = desig.data.find((d) => d.name === "Senior Lecturer").id;
  const ev = await admin.rpc("add_service_event", { p_employee: empId, p_kind: "promoted", p_effective: "2025-07-01", p_title: "Promoted", p_designation: senior, p_order_ref: "ORD/12" });
  ok(!ev.error, "promotion recorded");
  const conf = await admin.rpc("add_service_event", { p_employee: empId, p_kind: "confirmed", p_effective: "2025-06-01" });
  ok(!conf.error, "confirmation recorded");
  const upd = await admin.from("service_event").update({ note: "x" }).eq("employee_id", empId);
  ok(!!upd.error || upd.count === 0 || (await admin.from("service_event").select("note").eq("employee_id", empId).eq("note", "x")).data?.length === 0, "service book entries cannot be edited");
  const book = await emp.from("service_event").select("kind").eq("employee_id", empId);
  ok(book.data?.length === 3, "the employee reads their own service book (joined, promoted, confirmed)");
  const after = await admin.from("employee").select("designation_id, confirmation_date, employment_type").eq("id", empId).single();
  ok(after.data?.designation_id === senior && after.data?.confirmation_date === "2025-06-01" && after.data?.employment_type === "permanent", "promotion and confirmation changed the record");

  // letters
  console.log("letters");
  const seed = await admin.rpc("seed_letter_templates", { p_org: org });
  ok(seed.data === 5, "standard letters added");
  const tpls = await admin.from("letter_template").select("id, kind").eq("org_id", org);
  const appt = tpls.data.find((t) => t.kind === "appointment").id;
  const sal = tpls.data.find((t) => t.kind === "salary_certificate").id;
  const l1 = await admin.rpc("issue_letter", { p_employee: empId, p_template: appt, p_extras: {}, p_issued_on: "2025-08-05" });
  const l2 = await admin.rpc("issue_letter", { p_employee: empId, p_template: sal, p_extras: { salary_statement: "Gross pay is 50000 a month.", purpose: "a bank loan" } });
  ok(!l1.error && !l2.error, "two letters issued");
  const letters = await emp.from("letter").select("number, body").eq("employee_id", empId).order("id");
  ok(letters.data?.length === 2 && letters.data[0].body.includes("Asha Rao") && !letters.data[0].body.includes("{{") && letters.data[1].body.includes("a bank loan"), "letters render with merge fields, and the employee sees their own");

  // documents
  console.log("documents");
  const d1 = await emp.from("document").insert({ org_id: org, employee_id: empId, kind: "education", title: "MSc", storage_key: `hr/${org}/${empId}/e2e-1.pdf` });
  ok(!d1.error, "the employee records their own document");
  const d2 = await emp.from("document").insert({ org_id: org, employee_id: empId, kind: "other", storage_key: `hr/elsewhere/e2e-2.pdf` });
  ok(!!d2.error, "a storage key outside the person's folder is refused");

  // ---------------------------------------------------------------- import: 500 rows in chunks of 100
  console.log("import");
  const rows = [];
  for (let i = 1; i <= 500; i++) {
    const r = { _row: i + 1, code: `I-${String(i).padStart(3, "0")}`, full_name: `Import Person ${i}`, department: i % 2 ? "Commerce" : "science", designation: "Clerk",
      date_of_joining: "2023-04-01", staff_category: i % 3 ? "non-teaching" : "Teaching", employment_type: "permanent", location: "main campus" };
    if (i > 1) r.manager_code = `I-${String(Math.ceil(i / 10)).padStart(3, "0")}`.replace(/^I-0*$/, "I-001");
    if (i % 5 === 0) { r.pan = "ABCDE1234F"; r.bank_account = "11122233" + String(i).padStart(4, "0"); r.ifsc = "HDFC0000001"; r.uan = "1" + String(i).padStart(11, "0"); }
    rows.push(r);
  }
  // 12 bad rows (none of them is anyone's manager)
  rows[60].pan = "BAD"; rows[100].date_of_joining = "2025-02-30"; rows[140].gender = "robot"; rows[180].location = "Moon base";
  rows[220].aadhaar_last4 = "123456789012"; rows[260].email = "not-an-email"; rows[300].full_name = ""; rows[340].code = "E-001";
  rows[380].manager_code = "NOPE"; rows[420].esi_ip = "12"; rows[460].blood_group = "Z+"; rows[490].ifsc = "xx";
  const bad = new Set([60, 100, 140, 180, 220, 260, 300, 340, 380, 420, 460, 490].map((k) => rows[k]._row));
  const codes = rows.map((r) => r.code);
  let checkErr = [];
  for (let i = 0; i < rows.length; i += 100) {
    const c = await admin.rpc("import_check", { p_org: org, p_rows: rows.slice(i, i + 100), p_codes: codes });
    if (c.error) throw new Error("import_check: " + c.error.message);
    checkErr.push(...c.data.errors);
  }
  const flagged = new Set(checkErr.map((e) => e.row));
  ok([...bad].every((n) => flagged.has(n)) && flagged.size === bad.size, `check flags exactly the ${bad.size} bad rows (${flagged.size} flagged)`);
  ok(checkErr.every((e) => e.row && e.message), "every error names its row and says what to fix");
  const none = await admin.from("employee").select("id", { count: "exact", head: true }).eq("org_id", org).like("code", "I-%");
  ok(none.count === 0, "checking saved nothing");

  const good = rows.filter((r) => !flagged.has(r._row));
  const job = await admin.rpc("import_start", { p_org: org, p_file: "staff.xlsx", p_total: good.length });
  let imported = 0, failed = 0, slowest = 0;
  // managers first, as the screen sorts them
  const byCode = new Map(good.map((r) => [r.code, r]));
  const depth = (r) => { let d = 0, c = r; while (c?.manager_code && byCode.has(c.manager_code) && d < 50) { c = byCode.get(c.manager_code); d++; } return d; };
  good.sort((a, b) => depth(a) - depth(b));
  for (let i = 0; i < good.length; i += 100) {
    const t0 = Date.now();
    const res = await admin.rpc("import_chunk", { p_job: job.data, p_rows: good.slice(i, i + 100) });
    slowest = Math.max(slowest, Date.now() - t0);
    if (res.error) throw new Error("import_chunk: " + res.error.message);
    imported += res.data.imported; failed += res.data.failed;
  }
  ok(imported === good.length && failed === 0, `${imported} good rows imported in ${Math.ceil(good.length / 100)} chunks, ${failed} failed`);
  console.log(`        slowest chunk of 100 rows: ${slowest} ms`);
  const cnt = await admin.from("employee").select("id", { count: "exact", head: true }).eq("org_id", org).like("code", "I-%");
  ok(cnt.count === good.length, "only the good rows are saved");
  const comm = await admin.from("department").select("id", { count: "exact", head: true }).eq("org_id", org).ilike("name", "commerce");
  const sci = await admin.from("department").select("id", { count: "exact", head: true }).eq("org_id", org).ilike("name", "science");
  ok(comm.count === 1 && sci.count === 1, "departments are matched ignoring case and created once");
  const withMgr = await admin.from("employee").select("id", { count: "exact", head: true }).eq("org_id", org).like("code", "I-%").not("manager_id", "is", null);
  ok(withMgr.count > 400, `reporting managers linked (${withMgr.count})`);
  const jobRow = await admin.from("import_job").select("imported, failed, status, errors").eq("id", job.data).single();
  ok(jobRow.data?.status === "done" && jobRow.data.imported === good.length, "the import job record is complete");
  const i5 = await admin.from("employee").select("id").eq("org_id", org).eq("code", "I-005").single();
  const rv3 = await admin.rpc("reveal_statutory", { p_employee: i5.data.id });
  ok(rv3.data?.[0]?.o_pan === "ABCDE1234F" && rv3.data?.[0]?.o_account?.startsWith("11122233"), "imported PAN and bank are encrypted and can be opened");

  // list view helpers
  const view = await admin.from("saved_view").insert({ org_id: org, name: "Teaching", query: "cat=teaching" });
  ok(!view.error, "saved view");
  const filt = await admin.from("employee").select("id", { count: "exact", head: true }).eq("org_id", org).eq("staff_category", "teaching").eq("location_id", loc.data.id);
  ok((filt.count ?? 0) > 100, "list filters by category and location");

  // the access log has the sensitive reads
  const log = await admin.from("access_event").select("kind, entity").eq("org_id", org).in("kind", ["reveal", "change"]);
  ok((log.data?.length ?? 0) >= 4, `reveals and statutory changes are in the access log (${log.data?.length})`);
} catch (e) {
  failures++;
  console.log("  ERROR", e.message);
} finally {
  // ---------------------------------------------------------------- clean-up
  if (org) {
    const r = await svcCore.from("organisation").delete().eq("id", org);
    console.log(r.error ? "  clean-up of the organisation failed: " + r.error.message : "  organisation removed");
  }
  for (const u of [adminUser, empUser]) if (u) await svcAuth.deleteUser(u.id);
  console.log(failures ? `\n${failures} FAILED` : "\nALL PASSED");
  process.exit(failures ? 1 : 0);
}
