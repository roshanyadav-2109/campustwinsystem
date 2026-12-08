// Checks the QA group from the inside: what each kind of login can see, signed in (row rules and product access as the
// apps see them). Read-only: every check runs in a transaction that is rolled back.
//   node scripts/qa-group/verify.mjs sandbox|live
import { buildAll, GROUP } from "./spec.mjs";
import { psql } from "./lib.mjs";

const target = process.argv[2];
if (!["sandbox", "live"].includes(target)) { console.error("usage: verify.mjs sandbox|live"); process.exit(1); }
const A = buildAll();
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
const as = (email, sql) => `begin;
select set_config('request.jwt.claims', json_build_object('sub', (select id from auth.users where lower(email) = lower(${q(email)})), 'role', 'authenticated',
  'email', ${q(email)}, 'aal', 'aal2', 'amr', json_build_array(json_build_object('method', 'password', 'timestamp', extract(epoch from now())::int)),
  'session_id', gen_random_uuid())::text, true) is null;
set local role authenticated;
${sql};
rollback;
`;
const [sj, sa, cc, vj] = ["qa-vps-jaipur", "qa-vps-ajmer", "qa-vcc-jaipur", "qa-vnu-jaipur"].map((s) => A.campuses.find((c) => c.slug === s));
const student = sj.students[0], teacher = sa.staff.find((s) => s.role === "subject_teacher");
const parent = sj.guardians.find((g) => g.students.length > 1);
const nonTeaching = cc.staff.find((s) => !s.ct);
const vc = vj.staff.find((s) => s.designation === "Vice-Chancellor");
const faculty = vj.staff.find((s) => s.role === "subject_teacher");

const checks = [
  ["student (school): own school only", student.email, `select 'students of other campuses', count(*) from public.student where school_id <> public.current_school_id()
   union all select 'staff of other campuses', count(*) from public.staff where school_id <> public.current_school_id()
   union all select 'parents of other campuses', count(*) from public.guardian where school_id <> public.current_school_id()
   union all select 'own school is ${sj.slug}', (select count(*) from public.school where id = public.current_school_id() and slug = ${q(sj.slug)})`],
  ["parent of two children", parent.email, `select 'children linked', count(*) from public.guardian_student gs join public.profile p on p.guardian_id = gs.guardian_id where p.id = auth.uid()
   union all select 'students of other campuses', count(*) from public.student where school_id <> public.current_school_id()`],
  ["teacher (school): own school only, HR self-service", teacher.email, `select 'students of other campuses', count(*) from public.student where school_id <> public.current_school_id()
   union all select 'students of own campus', count(*) from public.student where school_id = public.current_school_id()
   union all select 'HR organisations (own campus HR)', count(*) from hr.my_orgs()
   union all select 'Finance organisations', count(*) from fin.my_orgs()`],
  ["non-teaching staff: HR login only", nonTeaching.email, `select 'CampusTwin school', count(public.current_school_id())
   union all select 'HR organisations', count(*) from hr.my_orgs()
   union all select 'Finance organisations', count(*) from fin.my_orgs()`],
  ["campus office login (college): every office product, own campus only", cc.office, `select 'CampusTwin school is own', (select count(*) from public.school where id = public.current_school_id() and slug = ${q(cc.slug)})
   union all select 'Finance organisations', count(*) from fin.my_orgs()
   union all select 'HR organisations', count(*) from hr.my_orgs()
   union all select 'Desk organisations', count(*) from desk.my_orgs()
   union all select 'Alumni organisations', count(*) from alum.my_orgs()
   union all select 'Placement organisations', count(*) from plc.my_orgs()
   union all select 'Operations campuses', jsonb_array_length(public.ops_my_institutions())
   union all select 'Operations roles include office', (select count(*) from jsonb_array_elements_text(public.ops_nav() -> 'roles') r where r = 'office')
   union all select 'students of other campuses', count(*) from public.student where school_id <> public.current_school_id()`],
  ["campus office login (school): no Alumni / Placement", sj.office, `select 'Finance organisations', count(*) from fin.my_orgs()
   union all select 'HR organisations', count(*) from hr.my_orgs()
   union all select 'Desk organisations', count(*) from desk.my_orgs()
   union all select 'Alumni organisations', count(*) from alum.my_orgs()
   union all select 'Placement organisations', count(*) from plc.my_orgs()
   union all select 'Operations campuses', jsonb_array_length(public.ops_my_institutions())`],
  ["group office login: central books + every campus's books, consolidated", GROUP.office, `select 'Finance organisations', count(*) from fin.my_orgs()
   union all select 'HR organisations', count(*) from hr.my_orgs()
   union all select 'Desk organisations', count(*) from desk.my_orgs()
   union all select 'Finance groups (entities)', (select sum(entities) from fin.my_groups())
   union all select 'consolidated summary: campuses', count(*) from fin.rpt_group_summary((select g.id from fin.my_groups() g limit 1), current_date - 365, current_date)
   union all select 'consolidated trial balance lines', count(*) from fin.rpt_group_tb((select g.id from fin.my_groups() g limit 1), current_date - 365, current_date, true)
   union all select 'CampusTwin school', count(public.current_school_id())
   union all select 'Operations campuses', jsonb_array_length(public.ops_my_institutions())`],
  ["Vice-Chancellor: every campus of the university", vc.email, `select 'university admin', count(public.current_university_id())
   union all select 'campuses visible now (one at a time: campus switch)', count(*) from public.school where university_id is not null
   union all select 'students visible (current campus)', count(*) from public.student
   union all select 'HR organisations', count(*) from hr.my_orgs()`],
  ["faculty (university campus): own campus only", faculty.email, `select 'students of other campuses', count(*) from public.student where school_id <> public.current_school_id()
   union all select 'HR organisations', count(*) from hr.my_orgs()`],
];
let out = "";
for (const [title, email, sql] of checks) {
  let res;
  try { res = psql(target, as(email, sql)).trim().split("\n").filter((l) => l && l !== "f").map((l) => "    " + l.replace("|", ": ")).join("\n"); }
  catch (e) { res = "    ERROR " + e.message.split("\n")[0].slice(0, 300); }
  out += `${title}\n${res}\n`;
}
console.log(out);
