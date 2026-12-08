// The owner's own test logins, on ONE campus of the QA group: Vidyanidhi University, Jaipur Campus (owner's request, 8 Dec 2026).
// The addresses are the owner's private ones: they are read from the gitignored qa-logins.local.owner-emails.json at the repo
// root and never written in code, commits or logs. Without that file every script works on the plain QA group as before.
//
// Each address either TAKES OVER a QA person (the login, the CampusTwin record, the HR employee and every product role carry
// over; only the email changes) or is an EXTRA login that gets product roles from the campus office (the products' own grant
// functions). Taken-over and extra logins carry app_metadata qa_group + qa_owner, so remove.mjs removes them with the group.
import { existsSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
export const OWNER_FILE = path.join(ROOT, "qa-logins.local.owner-emails.json");
export const OWNER_CAMPUS = "qa-vnu-jaipur";

// key in the local file -> who it takes over (office | staff:<employee code> | student:<admission no.>)
// ct: the record gets a CampusTwin login (a non-teaching staff record has none unless it is given an email)
export const TAKEOVERS = [
  { key: "office", who: "office", role: "Institutional office login: CampusTwin office, Finance (finance head), Operations, Desk, HR head, Alumni, Placement",
    sites: ["campus", "finance", "ops", "desk", "hrms", "alumni", "placement"] },
  { key: "vc", who: "staff:VNUJ-E002", role: "Vice-Chancellor (university-wide: all three campuses)", sites: ["campus", "hrms"] },
  { key: "registrar", who: "staff:VNUJ-E003", role: "Registrar (university-wide)", sites: ["campus", "hrms"] },
  { key: "director", who: "staff:VNUJ-E001", role: "Campus Director (head of VNU Jaipur)", sites: ["campus", "hrms"] },
  { key: "hod", who: "staff:VNUJ-E004", role: "Professor and Head, Computer Science and Engineering (HoD); advisor of BTCSE Year 1-A", sites: ["campus", "hrms"] },
  { key: "asstProf", who: "staff:VNUJ-E010", role: "Assistant Professor, CSE; advisor (class in charge) of MBA Year 1-A", sites: ["campus", "hrms"] },
  { key: "ops", who: "staff:VNUJ-E017", ct: true, role: "Operations Head of VNU Jaipur (on the staff list as Hostel Warden)", sites: ["ops", "campus", "hrms"] },
  { key: "accountant", who: "staff:VNUJ-E014", role: "Accountant (non-teaching): HR self-service only", sites: ["hrms"] },
  { key: "librarian", who: "staff:VNUJ-E015", role: "Librarian (non-teaching): HR self-service only", sites: ["hrms"] },
  { key: "students1", who: "student:VNUJ/2026/0001", role: "Student, B.Tech. CSE Year 1, section A", sites: ["campus"] },
  { key: "students2", who: "student:VNUJ/2025/0031", role: "Student, B.Tech. CSE Year 2, section B", sites: ["campus"] },
  { key: "students3", who: "student:VNUJ/2026/0061", role: "Student, MBA Year 1, section A", sites: ["campus"] },
];
// extra logins: product roles only (no CampusTwin record), given by the campus office login
export const EXTRAS = [
  { key: "finance", grants: [["finance", "accountant"], ["finance", "cashier"]], role: "Finance: accountant + cashier (fee collection) of VNU Jaipur's books", sites: ["finance"] },
  { key: "desk", grants: [["desk", "desk_admin"], ["desk", "agent"]], role: "Desk: desk admin + agent of VNU Jaipur's desk", sites: ["desk"] },
  { key: "alumniPlacement", grants: [["alumni", "office_admin"], ["placement", "tpo_head"]], role: "Alumni office admin + Placement (TPO head) of VNU Jaipur", sites: ["alumni", "placement"] },
];
export const SITE = (k) => (k === "campus" ? `https://${OWNER_CAMPUS}.campustwin.org/login` : `https://${k}.campustwin.org/login`);

// { key: email } with the students' list flattened to students1..3; null when the local file is absent
let cache;
export function ownerEmails() {
  if (cache !== undefined) return cache;
  if (!existsSync(OWNER_FILE)) return (cache = null);
  if (spawnSync("git", ["check-ignore", "-q", path.basename(OWNER_FILE)], { cwd: ROOT }).status !== 0) throw new Error("the owner's email file is not gitignored");
  const j = JSON.parse(readFileSync(OWNER_FILE, "utf8"));
  const out = {};
  for (const [k, v] of Object.entries(j)) {
    if (Array.isArray(v)) v.forEach((e, i) => (out[`${k}${i + 1}`] = e.trim().toLowerCase()));
    else out[k] = String(v).trim().toLowerCase();
  }
  return (cache = out);
}

// The campus as it is on live after the take-over: the owner's addresses in place of the QA ones (qaEmail keeps the old one).
export function applyOwner(c) {
  const E = ownerEmails();
  if (!E || c.slug !== OWNER_CAMPUS) return c;
  for (const t of TAKEOVERS) {
    const email = E[t.key];
    if (!email) continue;
    const [kind, id] = t.who.split(/:(.*)/s);
    if (kind === "office") { c.qaOffice = c.office; c.office = email; continue; }
    const rec = kind === "staff" ? c.staff.find((s) => s.code === id) : c.students.find((s) => s.adm === id);
    if (!rec) throw new Error(`owner take-over: no ${t.who} on ${c.slug}`);
    rec.qaEmail = rec.email; rec.email = email; rec.owner = t.key;
    if (t.ct) rec.ct = true;
  }
  return c;
}
