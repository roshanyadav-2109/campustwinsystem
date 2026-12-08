// Real sign-in checks for a sample of QA logins: email + password at the sign-in server (password grant, as the apps' sign-in
// forms do), then, on live, each product's sign-in page over HTTPS. Prints no password or token.
//   node scripts/qa-group/signin-check.mjs sandbox|live
import { buildAll, GROUP } from "./spec.mjs";
import { env, loadSecrets, TARGETS, sh } from "./lib.mjs";
import { spawn } from "node:child_process";
import path from "node:path";

const target = process.argv[2];
if (!["sandbox", "live"].includes(target)) { console.error("usage: signin-check.mjs sandbox|live"); process.exit(1); }
const A = buildAll();
const S = loadSecrets(target);
const E = env();
const by = (slug) => A.campuses.find((c) => c.slug === slug);
const sample = [];
for (const slug of ["qa-vps-jaipur", "qa-vcc-jaipur", "qa-vnu-jaipur"]) {
  const c = by(slug);
  sample.push([c.slug, "office", c.office]);
  sample.push([c.slug, "head", c.staff.find((s) => s.role === "principal").email]);
  sample.push([c.slug, "teacher", c.staff.find((s) => s.role === "subject_teacher").email]);
  sample.push([c.slug, "non-teaching (HR only)", c.staff.find((s) => !s.ct).email]);
  sample.push([c.slug, "student", c.students[0].email]);
  if (c.edition === "school") sample.push([c.slug, "parent", c.guardians[0].email]);
  if (c.main) sample.push([c.slug, "vice-chancellor", c.staff.find((s) => s.designation === "Vice-Chancellor").email]);
}
sample.push(["group", "group office", GROUP.office]);

let base = `${E.url}/auth/v1`, child = null;
if (target === "sandbox") {
  const ip = sh(`docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' ${TARGETS.sandbox.authContainer}`).trim();
  const key = path.join(process.env.USERPROFILE || "", ".ssh", "quizspace_vps");
  child = spawn("ssh", ["-i", key, "-o", "BatchMode=yes", "-N", "-L", `19998:${ip}:9999`, "root@62.72.29.5"], { stdio: "ignore" });
  base = "http://127.0.0.1:19998";
  for (let i = 0; i < 40; i++) { try { if ((await fetch(`${base}/health`)).ok) break; } catch { /* wait */ } await new Promise((r) => setTimeout(r, 500)); }
}
const pwFor = (slug) => S.passwords[slug === "group" ? "group" : slug];
let fails = 0;
for (const [slug, kind, email] of sample) {
  const r = await fetch(`${base}/token?grant_type=password`, { method: "POST", headers: { apikey: E.anon, "content-type": "application/json" },
    body: JSON.stringify({ email, password: pwFor(slug) }) });
  const j = await r.json().catch(() => ({}));
  const cl = j.access_token ? JSON.parse(Buffer.from(j.access_token.split(".")[1], "base64url").toString()) : {};
  const amr = (cl.amr ?? []).map((a) => a.method).join(",");
  const ok = r.ok && !!j.access_token;
  if (!ok) fails++;
  console.log(`${ok ? "OK  " : "FAIL"} ${slug.padEnd(14)} ${kind.padEnd(24)} ${email}${ok ? `  (session opened: ${amr}, ${cl.aal}; the app then asks for the second step)` : `  ${r.status} ${j.error_code || j.msg || ""}`}`);
}
if (child) child.kill();
if (target === "live") {
  const pages = ["https://campustwin.org/login", ...["qa-vps-jaipur", "qa-vcc-jaipur", "qa-vnu-jaipur"].map((s) => `https://${s}.campustwin.org/login`),
    "https://finance.campustwin.org/login", "https://hrms.campustwin.org/login", "https://desk.campustwin.org/login", "https://ops.campustwin.org/login",
    "https://alumni.campustwin.org/login", "https://placement.campustwin.org/login"];
  for (const u of pages) {
    const r = await fetch(u, { redirect: "manual" }).catch((e) => ({ status: String(e.message).slice(0, 60) }));
    console.log(`page ${String(r.status).padEnd(4)} ${u}`);
  }
}
process.exit(fails ? 1 : 0);
