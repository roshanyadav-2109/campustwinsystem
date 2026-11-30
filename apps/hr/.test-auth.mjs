// Local test of Eternity HR sign-in against LIVE with a "Sample — HR NoFP" organisation. Makes and removes its own rows.
// Test values go to apps/hr/.env.authhr.local (gitignored), never printed. Needs `next dev -p 3021` running for the HTTP checks.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { createHmac, randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";

const env = Object.fromEntries(readFileSync(new URL("./.env.local", import.meta.url), "utf8").split(/\r?\n/).filter((l) => /^[A-Z_0-9]+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()]));
const URL_ = env.NEXT_PUBLIC_SUPABASE_URL, ANON = env.NEXT_PUBLIC_SUPABASE_ANON_KEY, SVC = env.SUPABASE_SERVICE_ROLE_KEY;
const APP = process.env.APP ?? "http://localhost:3020";
const FILE = new URL("./.env.authhr.local", import.meta.url);
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(URL_, SVC, opts);
const core = createClient(URL_, SVC, { ...opts, db: { schema: "core" } });
const hr = createClient(URL_, SVC, { ...opts, db: { schema: "hr" } });

let vals = {};
if (existsSync(FILE)) vals = Object.fromEntries(readFileSync(FILE, "utf8").split(/\r?\n/).filter((l) => l.includes("=")).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
const mk = () => randomBytes(18).toString("base64url") + "Aa1!";
vals.PW = vals.PW ?? mk();
const stamp = Date.now().toString(36);
vals.EMAIL_OWNER = vals.EMAIL_OWNER ?? `authhr-owner-${stamp}@sample-authhr.example.test`;
vals.EMAIL_EMP = vals.EMAIL_EMP ?? `authhr-emp-${stamp}@sample-authhr.example.test`;
writeFileSync(FILE, Object.entries(vals).map(([k, v]) => `${k}=${v}`).join("\n") + "\n");

const GATE = process.env.DBGATE === "1"; // 0292b live? (its cases are also in scripts/test-0292.sql)
const results = [];
const check = (name, ok, extra = "") => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  (" + extra + ")" : ""}`); };

function totp(secret) {
  const b32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = ""; for (const c of secret.replace(/=+$/, "").toUpperCase()) bits += b32.indexOf(c).toString(2).padStart(5, "0");
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
  const ctr = Buffer.alloc(8); ctr.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const h = createHmac("sha1", key).update(ctr).digest(); const o = h[19] & 15;
  return String(((h.readUInt32BE(o) & 0x7fffffff) % 1e6)).padStart(6, "0");
}

// a cookie jar around @supabase/ssr, so the session looks exactly as the browser's would
function jarClient() {
  const jar = new Map();
  const db = createServerClient(URL_, ANON, { cookies: { getAll: () => [...jar].map(([name, value]) => ({ name, value })), setAll: (l) => l.forEach(({ name, value }) => jar.set(name, value)) } });
  return { db, header: () => [...jar].map(([k, v]) => `${k}=${v}`).join("; ") };
}
const get = (path, cookie) => fetch(APP + path, { headers: { cookie }, redirect: "manual" });

let ownerId, empId, orgId;
try {
  // ---------- setup
  const mkUser = async (email) => {
    const { data, error } = await admin.auth.admin.createUser({ email, password: vals.PW, email_confirm: true });
    if (error) throw error; return data.user.id;
  };
  ownerId = await mkUser(vals.EMAIL_OWNER);
  const { data: org, error: oe } = await core.rpc("signup_organisation", { p_name: "Sample — HR NoFP", p_kind: "business", p_state: "Karnataka", p_owner_email: vals.EMAIL_OWNER });
  if (oe) throw oe; orgId = org;

  // ---------- 1 password session without a second step: database shows nothing
  const A = jarClient();
  const { error: se } = await A.db.auth.signInWithPassword({ email: vals.EMAIL_OWNER, password: vals.PW });
  check("password sign-in works", !se);
  const aal1 = await A.db.auth.mfa.getAuthenticatorAssuranceLevel();
  check("password session is aal1", aal1.data?.currentLevel === "aal1");
  const ctx1 = await A.db.schema("hr").rpc("my_context", { p_org: orgId });
  if (GATE) check("database: aal1 password session gets no organisation context", ctx1.data == null, JSON.stringify(ctx1.data)?.slice(0, 40));
  const list1 = await A.db.schema("hr").rpc("my_org_list");
  if (GATE) check("database: aal1 password session sees no organisations", (list1.data ?? []).length === 0);

  // ---------- 2 HTTP: proxy sends the same session to the second-step page
  const r1 = await get("/home", A.header());
  check("proxy: /home redirects to /verify-2step", r1.status >= 300 && r1.status < 400 && (r1.headers.get("location") ?? "").includes("/verify-2step"), r1.status + " " + r1.headers.get("location"));
  const r1b = await get("/api/data-export", A.header());
  check("proxy: API route refused with 401", r1b.status === 401, String(r1b.status));
  const r1c = await get("/setup-2step", A.header());
  check("setup-2step opens for a password session with nothing set up", r1c.status === 200, String(r1c.status));
  const r1d = await get("/login", "");
  check("sign-in page opens signed out", r1d.status === 200);

  // ---------- 3 authenticator app: enrol and verify -> aal2
  const enr = await A.db.auth.mfa.enroll({ factorType: "totp", issuer: "Eternity", friendlyName: "t" });
  check("TOTP enrol", !enr.error, enr.error?.message);
  const ch = await A.db.auth.mfa.challenge({ factorId: enr.data.id });
  const vf = await A.db.auth.mfa.verify({ factorId: enr.data.id, challengeId: ch.data.id, code: totp(enr.data.totp.secret) });
  check("TOTP verify gives aal2", !vf.error, vf.error?.message);
  const aal2 = await A.db.auth.mfa.getAuthenticatorAssuranceLevel();
  check("session is now aal2", aal2.data?.currentLevel === "aal2");
  const ctx2 = await A.db.schema("hr").rpc("my_context", { p_org: orgId });
  check("database: aal2 session gets the organisation", !!ctx2.data && ctx2.data.roles?.includes("owner"));
  const r2 = await get("/home", A.header());
  check("proxy: aal2 session passes", r2.status === 200 || (r2.status >= 300 && !(r2.headers.get("location") ?? "").includes("verify-2step")), r2.status + " " + r2.headers.get("location"));
  const r2b = await get("/verify-2step", A.header());
  check("verify page sends a done session on", r2b.status >= 300 && r2b.status < 400, String(r2b.status));

  // ---------- 4 attacker with only the password: new sign-in is aal1 again; cannot add an app or read data
  const B = jarClient();
  await B.db.auth.signInWithPassword({ email: vals.EMAIL_OWNER, password: vals.PW });
  const ctxB = await B.db.schema("hr").rpc("my_context", { p_org: orgId });
  if (GATE) check("database: second password sign-in is blocked again", ctxB.data == null);
  const rB = await get("/home", B.header());
  check("proxy: second password sign-in goes to verify", (rB.headers.get("location") ?? "").includes("/verify-2step"));
  const rBv = await get("/verify-2step", B.header());
  check("verify page opens (with the authenticator option)", rBv.status === 200);
  const wrong = await B.db.auth.mfa.challengeAndVerify({ factorId: enr.data.id, code: "000000" });
  check("wrong authenticator code refused", !!wrong.error);
  const bcodes = await B.db.schema("public").rpc("mfa_backup_issue");
  check("backup codes refused to an aal1 password session", !!bcodes.error);

  // backup codes for the aal2 session
  const codes = await A.db.schema("public").rpc("mfa_backup_issue");
  check("10 backup codes for an aal2 session", Array.isArray(codes.data) && codes.data.length === 10, codes.error?.message);
  const bad = await B.db.schema("public").rpc("mfa_backup_use", { p_code: "AAAAA-AAAAA" });
  check("wrong backup code refused", bad.data === false);
  const good = await B.db.schema("public").rpc("mfa_backup_use", { p_code: codes.data?.[0] ?? "" });
  check("good backup code accepted", good.data === true, good.error?.message);
  const fac = await admin.auth.admin.mfa.listFactors({ userId: ownerId });
  check("backup code removed the authenticator (re-enrol follows)", (fac.data?.factors ?? []).length === 0);
  const reuse = await B.db.schema("public").rpc("mfa_backup_use", { p_code: codes.data?.[0] ?? "" });
  check("backup code cannot be used twice", reuse.data !== true);

  // ---------- 5 employee, set-password link and 2-step reset
  const { data: emp, error: ee } = await hr.from("employee").insert({ org_id: orgId, code: "AH1", full_name: "Sample Auth Employee", email: vals.EMAIL_EMP, status: "active", employment_type: "permanent", date_of_joining: "2026-01-01" }).select("id, user_id").single();
  check("employee made", !ee, ee?.message);
  if (emp) {
    check("new employee has no login yet", !emp.user_id);
    // the owner session needs a second step again: enrol once more, then act
    const C = jarClient();
    await C.db.auth.signInWithPassword({ email: vals.EMAIL_OWNER, password: vals.PW });
    const e2 = await C.db.auth.mfa.enroll({ factorType: "totp", issuer: "Eternity", friendlyName: "t2" });
    const c2 = await C.db.auth.mfa.challenge({ factorId: e2.data.id });
    await C.db.auth.mfa.verify({ factorId: e2.data.id, challengeId: c2.data.id, code: totp(e2.data.totp.secret) });
    const first = await C.db.schema("hr").rpc("setpw_link_check", { p_employee: emp.id });
    check("link check says: no login yet", first.data === null && !first.error, first.error?.message);
    const made = await admin.auth.admin.createUser({ email: vals.EMAIL_EMP, email_confirm: true });
    empId = made.data.user.id;
    await hr.from("employee").update({ email: vals.EMAIL_EMP }).eq("id", emp.id);
    emp.user_id = (await hr.from("employee").select("user_id").eq("id", emp.id).single()).data.user_id;
    check("login linked to the record", emp.user_id === empId);
    const chk = await C.db.schema("hr").rpc("setpw_link_check", { p_employee: emp.id });
    check("HR owner may ask for a set-password link", chk.data === emp.user_id, chk.error?.message);
    const { data: token } = await hr.rpc("setpw_issue", { p_user: emp.user_id, p_by: ownerId });
    check("link made", typeof token === "string" && token.length === 48);
    const pg = await fetch(`${APP}/set-password/${token}`);
    const html = await pg.text();
    check("set-password page shows the person's email", pg.status === 200 && html.includes(vals.EMAIL_EMP));
    const pg2 = await fetch(`${APP}/set-password/${"0".repeat(48)}`);
    check("unknown link says expired", (await pg2.text()).includes("expired"));
    const mine = await C.db.schema("hr").rpc("setpw_link_check", { p_employee: (await hr.from("employee").select("id").eq("org_id", orgId).eq("user_id", ownerId).maybeSingle()).data?.id ?? -1 });
    check("cannot make a link for yourself / non-person", !!mine.error);
    const reset = await C.db.schema("hr").rpc("mfa_reset_check", { p_employee: emp.id });
    check("HR owner may reset 2-step of an employee", reset.data === emp.user_id, reset.error?.message);
    const log = await hr.from("access_event").select("action").eq("org_id", orgId).in("action", ["link_made", "mfa_reset"]);
    check("both actions are in the access log", (log.data ?? []).length === 2, JSON.stringify(log.data));
    // an employee cannot do either
    await core.auth.admin.updateUserById(emp.user_id, { password: vals.PW });
    const E = jarClient();
    await E.db.auth.signInWithPassword({ email: vals.EMAIL_EMP, password: vals.PW });
    const f1 = await E.db.schema("hr").rpc("mfa_reset_check", { p_employee: emp.id });
    check("a plain employee cannot reset 2-step", !!f1.error);
  }
} catch (e) {
  console.log("ERROR", e?.message ?? e);
  results.push(false);
} finally {
  // ---------- clean up
  try {
    if (orgId) {
      await hr.from("employee").delete().eq("org_id", orgId);
      await core.from("organisation").delete().eq("id", orgId);
    }
    for (const id of [ownerId, empId]) if (id) await admin.auth.admin.deleteUser(id);
    console.log("cleaned up");
  } catch (e) { console.log("cleanup problem:", e?.message ?? e); }
  console.log(`${results.filter(Boolean).length}/${results.length} passed`);
  process.exit(results.every(Boolean) ? 0 : 1);
}
