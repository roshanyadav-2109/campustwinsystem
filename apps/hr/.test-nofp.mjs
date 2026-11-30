// HR ignores a CampusTwin passkey on the same login. Makes and removes its own rows (Sample — HR NoFP).
import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";
const env = Object.fromEntries(readFileSync(new URL("./.env.local", import.meta.url), "utf8").split(/\r?\n/).filter((l) => /^[A-Z_0-9]+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()]));
const APP = process.env.APP ?? "http://localhost:3022";
const o = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, o);
const core = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { ...o, db: { schema: "core" } });
const pw = randomBytes(18).toString("base64url") + "Aa1!", email = `nofp-${Date.now().toString(36)}@sample-nofp.example.test`;
let uid; const res = []; const check = (n, ok, x = "") => { res.push(ok); console.log(ok ? "PASS" : "FAIL", n, x); };
try {
  uid = (await admin.auth.admin.createUser({ email, password: pw, email_confirm: true })).data.user.id;
  const jar = new Map();
  const db = createServerClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { cookies: { getAll: () => [...jar].map(([name, value]) => ({ name, value })), setAll: (l) => l.forEach(({ name, value }) => jar.set(name, value)) } });
  await db.auth.signInWithPassword({ email, password: pw });
  const { data: { session } } = await db.auth.getSession();
  const claims = JSON.parse(Buffer.from(session.access_token.split(".")[1], "base64url").toString());
  const ins = await core.from("passkey").insert({ user_id: uid, credential_id: "nofp-" + randomBytes(6).toString("hex"), public_key: "x", counter: 0, transports: [], name: "t", created_at: new Date(Date.now() - 3600e3).toISOString() });
  check("passkey row made (as CampusTwin would)", !ins.error, ins.error?.message);
  const mk = await core.rpc("second_step_mark", { p_session: claims.session_id, p_user: uid, p_method: "passkey" });
  check("CampusTwin marks the session done", mk.data === true, mk.error?.message);
  const ck = [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
  const get = (p, c) => fetch(APP + p, { headers: { cookie: c }, redirect: "manual" });
  const r = await get("/home", ck);
  check("HR still refuses (goes to verify)", (r.headers.get("location") ?? "").includes("verify-2step"), r.status + "");
  const forged = await get("/home", ck + "; et_2s=" + claims.session_id + "." + uid + ".9999999999.AAAA");
  check("forged/foreign proof cookie ignored", (forged.headers.get("location") ?? "").includes("verify-2step"));
  const v = await get("/verify-2step", ck);
  check("verify sends on to set-up (no authenticator)", (v.headers.get("location") ?? "").includes("setup-2step"));
  const s = await get("/setup-2step", ck); const html = await s.text();
  check("set-up page asks for HR Head reset, no form", s.status === 200 && html.includes("Ask your HR Head") && !html.includes("Show the QR"));
  check("no passkey wording on the page", !/passkey|TOTP/i.test(html.replace(/<script[\s\S]*?<\/script>/g, "")));
  const en = await db.auth.mfa.enroll({ factorType: "totp", issuer: "Eternity" });
  check("database refuses a new authenticator next to the old passkey", !!en.error);
  await core.rpc("mfa_reset", { p_user: uid, p_keep: null });
  const db2 = createServerClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { cookies: { getAll: () => [...jar].map(([name, value]) => ({ name, value })), setAll: (l) => l.forEach(({ name, value }) => jar.set(name, value)) } });
  jar.clear(); await db2.auth.signInWithPassword({ email, password: pw });
  const ck2 = [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
  const s2 = await get("/setup-2step", ck2); const h2 = await s2.text();
  check("after Reset 2-step the set-up page shows QR step + several-phones wording", s2.status === 200 && h2.includes("Show the QR code"));
  const en2 = await db2.auth.mfa.enroll({ factorType: "totp", issuer: "Eternity" });
  check("re-enrol works after reset", !en2.error, en2.error?.message);
} catch (e) { console.log("ERROR", e?.message ?? e); res.push(false); }
finally { if (uid) await admin.auth.admin.deleteUser(uid); console.log(`${res.filter(Boolean).length}/${res.length}`); process.exit(res.every(Boolean) ? 0 : 1); }
