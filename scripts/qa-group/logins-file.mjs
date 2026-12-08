// Writes qa-logins.local.md (repo root, gitignored) from the live passwords file: one password per campus (everyone at that
// campus) and one for the group's head office. Prints nothing secret.
import { writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { buildAll, GROUP, MAIL } from "./spec.mjs";
import { loadSecrets, ROOT } from "./lib.mjs";
import { TAKEOVERS, EXTRAS, SITE, ownerEmails, OWNER_CAMPUS } from "./owner.mjs";

const out = path.join(ROOT, "qa-logins.local.md");
if (spawnSync("git", ["check-ignore", "-q", "qa-logins.local.md"], { cwd: ROOT }).status !== 0) throw new Error("qa-logins.local.md is not gitignored");
const A = buildAll();
const S = loadSecrets("live");
const hoEmail = (h) => `${h.name.toLowerCase().replace(/[^a-z]+/g, ".")}@vidyanidhi-group.${MAIL}`;
const L = [];
L.push(`# QA test group: logins (LIVE)  -- private, gitignored, never commit or share`, "");
// the owner's own logins first (owner.mjs; only when the local email file is there)
const OE = ownerEmails();
if (OE) {
  const vj = A.campuses.find((c) => c.slug === OWNER_CAMPUS);
  L.push(`## Owner's own logins (VNU Jaipur)`, "");
  L.push(`All on ${vj.name} only. Every address is a Google account: use "Continue with Google" on the sign-in page. The password`);
  L.push(`fallback is the VNU Jaipur campus password below (email + password, then the app asks you to set up a second step).`);
  L.push(`Signing in with Google once removes nothing; the password stays as a fallback. Nothing is ever emailed: no mail service is set up.`, "");
  L.push("| Email | Role(s) | Sign in at | How |", "|---|---|---|---|");
  for (const x of [...TAKEOVERS, ...EXTRAS]) {
    if (!OE[x.key]) continue;
    const t = TAKEOVERS.includes(x) ? x : null;
    const [kind, id] = t ? t.who.split(/:(.*)/s) : [];
    const was = !t ? "" : kind === "office" ? ` (took over ${vj.qaOffice})` : ` (took over ${(kind === "staff" ? vj.staff.find((s) => s.code === id) : vj.students.find((s) => s.adm === id)).qaEmail})`;
    L.push(`| ${OE[x.key]} | ${x.role}${was} | ${x.sites.map(SITE).join("<br>")} | Google, or password (VNU Jaipur campus password) |`);
  }
  L.push("");
}
L.push(`${GROUP.name}. Every login is on a .test address (cannot receive mail). Email + password, then the app asks you to set up`);
L.push(`a second step (authenticator app; students, parents and teachers may use a fingerprint instead).`, "");
L.push(`## Passwords (one per campus: everyone at that campus uses it)`, "", "| Where | Password |", "|---|---|");
L.push(`| Group head office (${GROUP.office} and head-office staff) | \`${S.passwords.group}\` |`);
for (const c of A.campuses) L.push(`| ${c.name} | \`${S.passwords[c.slug]}\` |`);
L.push("", "## Start here", "", "| Login | Try it at |", "|---|---|");
const sj = A.campuses[0], cc = A.campuses[3], vj = A.campuses[5];
const t = (c) => c.staff.find((s) => s.role === "subject_teacher");
L.push(`| ${GROUP.office} | finance.campustwin.org (9 sets of books, Groups > consolidated), hrms.campustwin.org, desk.campustwin.org |`);
L.push(`| ${sj.office} | ${sj.slug}.campustwin.org, then finance / ops / desk / hrms .campustwin.org (one login for all office work) |`);
L.push(`| ${cc.office} | ${cc.slug}.campustwin.org, finance, ops, desk, hrms, alumni, placement .campustwin.org |`);
L.push(`| ${sj.staff[0].email} (Principal) | ${sj.slug}.campustwin.org, hrms.campustwin.org (own HR self-service) |`);
L.push(`| ${t(sj).email} (Teacher) | ${sj.slug}.campustwin.org and hrms.campustwin.org with the same login |`);
L.push(`| ${sj.guardians.find((g) => g.students.length > 1).email} (Parent of two) | ${sj.slug}.campustwin.org |`);
L.push(`| ${sj.students[0].email} (Student) | ${sj.slug}.campustwin.org |`);
L.push(`| ${vj.staff.find((s) => s.designation === "Vice-Chancellor").email} (Vice-Chancellor) | ${vj.slug}.campustwin.org (all three campuses) |`);
L.push("", "## Head office (HR self-service only)", "");
for (const h of GROUP.headOffice) L.push(`- ${hoEmail(h)}: ${h.name}, ${h.designation}`);
for (const c of A.campuses) {
  L.push("", `## ${c.name}`, "", `Address: https://${c.slug}.campustwin.org  |  office login: ${c.qaOffice ? `${c.qaOffice} MOVED to the owner's ${c.office}` : c.office} (CampusTwin office, Finance, Operations, Desk, HR${c.edition !== "school" ? ", Alumni, Placement" : ""})`, "");
  L.push("Staff (CampusTwin + HR with one login; non-teaching staff: HR only):", "");
  const moved = (s) => (s.qaEmail ? `${s.qaEmail} MOVED to the owner's ${s.email}` : s.email);
  for (const s of c.staff) L.push(`- ${moved(s)}: ${s.name}, ${s.designation ?? s.role}${s.ct ? "" : " (HR only)"}`);
  L.push("", "Students (class, section, admission no.):", "");
  for (const s of c.students) L.push(`- ${moved(s)}: ${s.name}, ${s.class}-${s.section}, ${s.adm}`);
  const gs = c.guardians.filter((g) => g.email);
  if (gs.length) { L.push("", "Parents:", ""); for (const g of gs) L.push(`- ${g.email}: ${g.name} (${g.relation}) of ${g.students.join(", ")}`); }
}
writeFileSync(out, L.join("\n") + "\n", { mode: 0o600 });
console.log(`written ${out} (${L.length} lines)`);
