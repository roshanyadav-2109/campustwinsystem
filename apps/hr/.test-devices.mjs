// Named devices in HR against LIVE ("Sample - HR NoFP" org, own rows, removed after). Needs next dev on APP (default 3022).
import { readFileSync } from "node:fs";
import { randomBytes, createHmac, createHash } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";
const env = Object.fromEntries(readFileSync(new URL("./.env.local", import.meta.url), "utf8").split(/\r?\n/).filter((l) => /^[A-Z_0-9]+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()]));
const U = env.NEXT_PUBLIC_SUPABASE_URL, ANON = env.NEXT_PUBLIC_SUPABASE_ANON_KEY, SVC = env.SUPABASE_SERVICE_ROLE_KEY;
const APP = process.env.APP ?? "http://localhost:3022";
const o = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(U, SVC, o), core = createClient(U, SVC, { ...o, db: { schema: "core" } }), hr = createClient(U, SVC, { ...o, db: { schema: "hr" } });
const pw = randomBytes(18).toString("base64url") + "Aa1!", st = Date.now().toString(36);
const emailO = `dev-owner-${st}@sample-nofp.example.test`, emailE = `dev-emp-${st}@sample-nofp.example.test`;
const res = []; const check = (n, ok, x = "") => { res.push(ok); console.log(ok ? "PASS" : "FAIL", n, x); };
const sha = (s) => createHash("sha256").update(s).digest("hex");
function totp(secret) {
  const b32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"; let bits = "";
  for (const c of secret.replace(/=+$/, "").toUpperCase()) bits += b32.indexOf(c).toString(2).padStart(5, "0");
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2))); const ctr = Buffer.alloc(8); ctr.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const h = createHmac("sha1", key).update(ctr).digest(); const off = h[19] & 15; return String(((h.readUInt32BE(off) & 0x7fffffff) % 1e6)).padStart(6, "0");
}
function jar() {
  const j = new Map();
  const db = createServerClient(U, ANON, { cookies: { getAll: () => [...j].map(([name, value]) => ({ name, value })), setAll: (l) => l.forEach(({ name, value }) => j.set(name, value)) } });
  return { db, j, header: () => [...j].map(([k, v]) => `${k}=${v}`).join("; ") };
}
const get = (p, c) => fetch(APP + p, { headers: { cookie: c }, redirect: "manual" });
let ownerId, empId, orgId;
try {
  ownerId = (await admin.auth.admin.createUser({ email: emailO, password: pw, email_confirm: true })).data.user.id;
  orgId = (await core.rpc("signup_organisation", { p_name: "Sample — HR NoFP", p_kind: "business", p_state: "Karnataka", p_owner_email: emailO })).data;
  const A = jar();
  await A.db.auth.signInWithPassword({ email: emailO, password: pw });
  const en = await A.db.auth.mfa.enroll({ factorType: "totp", issuer: "Eternity" });
  const ch = await A.db.auth.mfa.challenge({ factorId: en.data.id });
  await A.db.auth.mfa.verify({ factorId: en.data.id, challengeId: ch.data.id, code: totp(en.data.totp.secret) });
  const key1 = randomBytes(32).toString("base64url"), h1 = sha(key1);
  const ck = (k) => A.header() + "; ct_dev=" + k;
  const r1 = await get("/home", ck(key1));
  check("new device is sent to naming", (r1.headers.get("location") ?? "").includes("/device-name"), r1.status + " " + r1.headers.get("location"));
  const r1b = await get("/device-name", ck(key1)); const html = await r1b.text();
  check("naming page opens, no Skip", r1b.status === 200 && html.includes("Name of this computer") && !/skip/i.test(html), String(r1b.status));
  const bare = await get("/home", A.header());
  check("browser without a device cookie gets one", /ct_dev=/.test(bare.headers.get("set-cookie") ?? ""));
  const dl = (await core.rpc("device_list", { p_user: ownerId, p_this: h1 })).data ?? [];
  check("device recorded, unnamed", dl.some((d) => d.this && d.name === null), JSON.stringify(dl.map((d) => d.name)));
  const did = dl.find((d) => d.this)?.id;
  await core.rpc("device_rename", { p_user: ownerId, p_device: did, p_name: "Accounts office PC" });
  const r2 = await get("/home", ck(key1));
  check("after naming the page opens (no device redirect)", !(r2.headers.get("location") ?? "").includes("device-name"), r2.status + " " + r2.headers.get("location"));
  check("known-device cookie set for the session", /hr_dv=/.test(r2.headers.get("set-cookie") ?? ""));
  const token = (await A.db.auth.getSession()).data.session.access_token;
  const A2 = createClient(U, ANON, { ...o, db: { schema: "hr" }, global: { headers: { "x-campustwin-device": h1, Authorization: `Bearer ${token}` } } });
  const { data: emp } = await hr.from("employee").insert({ org_id: orgId, code: "DV1", full_name: "Sample Device Employee", email: emailE, status: "active", employment_type: "permanent", date_of_joining: "2026-01-01" }).select("id").single();
  empId = (await admin.auth.admin.createUser({ email: emailE, email_confirm: true })).data.user.id;
  await hr.from("employee").update({ user_id: empId }).eq("id", emp.id);
  const chk = await A2.rpc("device_admin_check", { p_employee: emp.id });
  check("HR owner may view the person's devices", chk.data === empId, chk.error?.message);
  const key2 = randomBytes(32).toString("base64url");
  const reg = await core.rpc("device_register", { p_user: empId, p_key_hash: sha(key2), p_session: null, p_ip: "203.0.113.9", p_ua: "x", p_browser: "Chrome", p_os: "Windows", p_city: "Pune", p_region: "MH" });
  check("device registered for the employee login", !!reg.data?.device_id, reg.error?.message);
  await core.rpc("device_rename", { p_user: empId, p_device: reg.data.device_id, p_name: "Reception desk" });
  const lg = await A2.rpc("device_admin_check", { p_employee: emp.id, p_action: "device_signout", p_device: "Reception desk" });
  check("sign-out is logged", !lg.error, lg.error?.message);
  const ev = (await hr.from("access_event").select("action, device, ip").eq("org_id", orgId).eq("action", "device_signout")).data ?? [];
  check("log entry carries the acting computer's name", ev.length === 1 && ev[0].device === "Accounts office PC", JSON.stringify(ev));
  const key3 = randomBytes(32).toString("base64url");
  const reg3 = await core.rpc("device_register", { p_user: empId, p_key_hash: sha(key3), p_session: null, p_ip: null, p_ua: "x", p_browser: "Edge", p_os: "Windows", p_city: null, p_region: null });
  await hr.rpc("device_new_notice", { p_user: empId, p_device: reg3.data.device_id, p_name: "Library PC" });
  const nt = (await hr.from("notification").select("user_id, title").eq("org_id", orgId).eq("kind", "new_device")).data ?? [];
  check("employee and the owner are told of the new computer", nt.some((n) => n.user_id === empId) && nt.some((n) => n.user_id === ownerId), JSON.stringify(nt.map((n) => n.title)));
  await hr.rpc("device_new_notice", { p_user: empId, p_device: reg3.data.device_id, p_name: "Library PC" });
  const nt2 = (await hr.from("notification").select("id").eq("org_id", orgId).eq("kind", "new_device")).data ?? [];
  check("notice is not repeated", nt2.length === nt.length);
  const rv = await core.rpc("device_revoke", { p_user: empId, p_device: reg.data.device_id });
  check("revoke works", !rv.error, rv.error?.message);
  await admin.auth.admin.updateUserById(empId, { password: pw });
  const E = jar(); await E.db.auth.signInWithPassword({ email: emailE, password: pw });
  const bad = await E.db.schema("hr").rpc("device_admin_check", { p_employee: emp.id });
  check("a plain employee cannot view others' devices", !!bad.error);
  const ex = await get("/devices", ck(key1));
  check("My devices page opens", ex.status === 200, ex.status + " " + ex.headers.get("location"));
  check("My devices shows the name", (await ex.text()).includes("Accounts office PC"));
} catch (e) { console.log("ERROR", e?.message ?? e); res.push(false); }
finally {
  try {
    if (orgId) { await hr.from("employee").delete().eq("org_id", orgId); await core.from("organisation").delete().eq("id", orgId); }
    for (const id of [ownerId, empId]) if (id) await admin.auth.admin.deleteUser(id);
    console.log("cleaned up");
  } catch (e) { console.log("cleanup problem", e?.message); }
  console.log(`${res.filter(Boolean).length}/${res.length}`); process.exit(res.every(Boolean) ? 0 : 1);
}
