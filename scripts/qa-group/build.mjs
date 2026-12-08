// Builds the QA education group (scripts/qa-group/spec.mjs) on the sandbox or on live, through the same paths a real customer
// goes through. Re-runnable: every step looks for what is already there first.
//
//   node scripts/qa-group/build.mjs sandbox          (the throwaway copy; passwords go to %TEMP%, never the repo)
//   node scripts/qa-group/build.mjs live --yes       (live: passwords go to the gitignored qa-logins.local.json/.md)
//
// The steps and the real path each follows:
//   1 console      platform console: New institution / New university (+ campuses), plan, institution type, Accounts > merge
//                  (one customer), university Finance one-per-campus (core.set_finance_layout), the first leader and office
//                  logins (console "Give a leader login": staff records with an email).
//   2 logins       office logins: the sign-in server's admin API (as the institution's "set your password" link does)
//   3 link         each login joined to its records exactly as src/lib/auth/resolve-login.ts does at sign-in
//   4 office       each campus office, signed in, sets up: classes and sections / programmes, courses and semester, subjects,
//                  staff, positions (colleges and universities), class teachers, students with parents (the import screens)
//   5-6            personal logins (teachers, heads, students, parents; HR-only logins for non-teaching staff) + link
//   7 products     Eternity products: Finance Basic upgraded to paid books per campus + the group's central Finance with
//                  consolidation; HR, Desk per campus + central; Alumni and Placement for colleges and university campuses
//                  only; Operations Basic (included with CampusTwin); TALK for colleges and the university
//   8 report       counts and checks
// Steps only the Eternity team can do in the product consoles (plan change, payment recorded, account name) are done as the
// database would after those screens, and are listed in the report as such.
import { writeFileSync } from "node:fs";
import path from "node:path";
import { buildAll, higherEd, GROUP, UNIVERSITY, MAIL } from "./spec.mjs";
import { psql, jlit, authClient, pool, newPassword, loadSecrets, saveSecrets, ROOT } from "./lib.mjs";

const target = process.argv[2];
if (!["sandbox", "live"].includes(target)) { console.error("usage: build.mjs sandbox|live [--yes] [--from N]"); process.exit(1); }
if (target === "live" && !process.argv.includes("--yes")) { console.error("live needs --yes"); process.exit(1); }
const fromStep = Number((process.argv.find((a) => a.startsWith("--from=")) || "--from=1").split("=")[1]);
const A = buildAll();
const ACTOR = "qa-build (Eternity team, QA group)";
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const standalone = A.campuses.filter((c) => c.edition !== "campus");
const uniCampuses = A.campuses.filter((c) => c.edition === "campus");

// --------------------------------------------------------------------------- SQL wrappers
// as the server (the console and sign-up pages call the database with the service role)
const asService = (body) => `begin;\nset local role service_role;\nselect set_config('request.jwt.claims', '{"role":"service_role"}', true);\n${body}\ncommit;\n`;
// as a signed-in person who has passed the second step (what every screen does after sign-in)
const claims = (email) => `select set_config('request.jwt.claims', json_build_object('sub', (select id from auth.users where lower(email) = lower(${q(email)})), 'role', 'authenticated',
  'email', ${q(email)}, 'aal', 'aal2', 'amr', json_build_array(json_build_object('method', 'password', 'timestamp', extract(epoch from now())::int)),
  'session_id', gen_random_uuid(), 'app_metadata', json_build_object('provider', 'email'))::text, true);`;
const asUser = (email, body, after = "") => `begin;\n${claims(email)}\nset local role authenticated;\nselect set_config('app.m_csi', '', true), set_config('app.m_ssp', '', true);\n${body}\nreset role;\n${after}\ncommit;\n`;
function q(s) { return s === null || s === undefined ? "null" : `'${String(s).replace(/'/g, "''")}'`; }
const run = (label, sql) => { log(label); return psql(target, sql); };

// --------------------------------------------------------------------------- 1 console
function stepConsole() {
  const mods = { twin: false, fees: true, library: true, homework: true, admissions: true, hr: true, transport: true };
  const sa = standalone.map((c) => ({ slug: c.slug, name: c.name, place: c.place }));
  const uc = uniCampuses.map((c) => ({ slug: c.slug, name: c.name, place: c.place }));
  const year = `insert into public.academic_year (name, start_date, end_date, is_current, school_id) values ('2026-27', '2026-04-01', '2027-03-31', true, v);`;
  const leaders = A.campuses.flatMap((c) => [
    { slug: c.slug, name: `${c.short} Office`, email: c.office, role: "office", code: null },
    ...c.staff.filter((s) => s.role === "principal" || s.role === "management").map((s) => ({ slug: c.slug, name: s.name, email: s.email, role: s.role, code: s.code })),
  ]);
  return asService(`
do $$
declare c record; v bigint; u bigint; mods jsonb := ${jlit(mods)};
begin
  -- New institution (console createSchool): the school, then its academic year
  for c in select * from jsonb_to_recordset(${jlit(sa)}) as x(slug text, name text, place text) loop
    select id into v from public.school where slug = c.slug;
    if v is null then
      insert into public.school (name, slug, code, place, modules) values (c.name, c.slug, upper(c.slug), c.place, mods) returning id into v;
      ${year}
    end if;
  end loop;
  -- New university with its campuses (console createUniversity / addCampus)
  select id into u from public.university where slug = ${q(UNIVERSITY.slug)};
  if u is null then
    insert into public.university (name, slug, short_name, modules) values (${q(UNIVERSITY.name)}, ${q(UNIVERSITY.slug)}, ${q(UNIVERSITY.short)}, mods) returning id into u;
  end if;
  for c in select * from jsonb_to_recordset(${jlit(uc)}) as x(slug text, name text, place text) loop
    select id into v from public.school where slug = c.slug;
    if v is null then
      insert into public.school (name, slug, code, university_id, modules) values (c.name, c.slug, upper(c.slug), u, (select modules from public.university where id = u)) returning id into v;
      ${year}
    end if;
  end loop;
end $$;
-- Plan (console setPlan): Enterprise, every CampusTwin module; a university's campuses follow it
update public.school set plan = 'enterprise' where slug in (${sa.map((c) => q(c.slug)).join(",")}) and plan is distinct from 'enterprise';
update public.university set plan = 'enterprise' where slug = ${q(UNIVERSITY.slug)} and plan is distinct from 'enterprise';
-- Branding (console updateBranding): institution type and place
update public.school set institution_type = 'college' where slug in (${A.campuses.filter((c) => c.edition === "college").map((c) => q(c.slug)).join(",")}) and institution_type is distinct from 'college';
update public.school s set place = x.place from jsonb_to_recordset(${jlit(uc)}) as x(slug text, place text) where s.slug = x.slug and s.place is distinct from x.place;
-- Give a leader login (console grantSchoolLogin; management too, which the console form does not offer): staff records with an email
insert into public.staff (school_id, full_name, email, role, employee_code)
select s.id, x.name, x.email, x.role::public.staff_role, x.code from jsonb_to_recordset(${jlit(leaders)}) as x(slug text, name text, email text, role text, code text)
  join public.school s on s.slug = x.slug
 where not exists (select 1 from public.staff t where lower(t.email) = lower(x.email));
reset role;
-- No console screen: mark the QA campuses as test data (school.is_sample also allows the test payment gateway)
update public.school set is_sample = true where slug like 'qa-%' and not coalesce(is_sample, false);
-- Console Accounts > Merge accounts: every organisation of the group in one customer account
do $$
declare v_keep uuid; r record;
begin
  select o.account_id into v_keep from public.school s join core.organisation o on o.id = s.org_id where s.slug = ${q(A.campuses[0].slug)};
  for r in select distinct o.account_id a from public.school s join core.organisation o on o.id = s.org_id
            where s.slug like 'qa-%' and o.account_id <> v_keep
           union select o.account_id from public.university u join core.organisation o on o.id = u.org_id where u.slug = ${q(UNIVERSITY.slug)} and o.account_id <> v_keep loop
    perform core.account_merge(v_keep, r.a, ${q(ACTOR)});
  end loop;
  -- no screen to rename an account: it keeps the first school's name otherwise
  update core.institution_account set name = ${q(GROUP.name)}, notes = 'QA test group (scripts/qa-group)' where id = v_keep and name is distinct from ${q(GROUP.name)};
end $$;
-- University: one Finance organisation per campus (core.fin_layout, owner decision D2; no screen yet)
select core.set_finance_layout(u.id, true, null) from public.university u
 where u.slug = ${q(UNIVERSITY.slug)} and not coalesce((select l.per_campus from core.fin_layout l where l.university_id = u.id), false);
`);
}

// --------------------------------------------------------------------------- 2/5 logins
async function makeLogins(list) {
  const S = loadSecrets(target);
  S.passwords ??= {};
  // QA logins, and the owner's own logins on VNU Jaipur (owner.mjs: made by owner-logins.mjs, never here)
  const have = new Set(psql(target, `select lower(email) from auth.users where email like ${q("%." + MAIL)} or raw_app_meta_data ->> 'qa_owner' = 'true';`).split("\n").filter(Boolean));
  const todo = list.filter((x) => !have.has(x.email.toLowerCase()));
  log(`logins: ${list.length} wanted, ${todo.length} to create`);
  if (!todo.length) return;
  const auth = await authClient(target);
  let failed = 0;
  try {
    await pool(todo, 6, async (x) => {
      const pw = (S.passwords[x.pwKey] ??= newPassword());
      const r = await auth.createUser({ email: x.email, password: pw, email_confirm: true,
        user_metadata: { full_name: x.name }, app_metadata: { pw_set: true, qa_group: true } });
      if (r.error && !/already|registered|exists/i.test(r.error)) { failed++; if (failed < 5) console.error("  could not create", x.email, r.error); }
    });
  } finally { auth.close(); saveSecrets(target, S); }
  if (failed) throw new Error(`${failed} logins could not be created`);
}

// --------------------------------------------------------------------------- 3/6 link (src/lib/auth/resolve-login.ts, set-based)
const LINK_FN = `
create or replace function pg_temp.qa_link(p_email text) returns uuid language plpgsql as $f$
declare v_user uuid; p record; v_name text; g record; v_n int;
begin
  create temp table if not exists _qa_rec (kind text, ord int, id bigint, name text, school_id bigint, seq int) on commit drop;
  truncate _qa_rec;
  insert into _qa_rec
  select x.kind, x.ord, x.id, x.name, x.school_id, row_number() over (order by x.ord, x.id) from (
    select 'staff' kind, 1 ord, id, full_name name, school_id from public.staff where lower(email) = lower(p_email)
    union all select 'guardian', 2, id, full_name, school_id from public.guardian where lower(email) = lower(p_email)
    union all select 'student', 3, id, full_name, school_id from public.student where lower(email) = lower(p_email)) x
  join public.school s on s.id = x.school_id and coalesce(cardinality(s.allowed_email_domains), 0) = 0;
  get diagnostics v_n = row_count;
  if v_n = 0 then return null; end if;
  create temp table if not exists _qa_ch (kind text, ord int, id bigint, name text, school_id bigint, seq int) on commit drop;
  truncate _qa_ch;
  insert into _qa_ch select distinct on (school_id, kind) * from _qa_rec order by school_id, kind, id;
  -- the login: one already linked to a record, else the one with this email
  select m.user_id into v_user from public.person_membership m join _qa_ch c
    on (c.kind = 'staff' and m.staff_id = c.id) or (c.kind = 'guardian' and m.guardian_id = c.id) or (c.kind = 'student' and m.student_id = c.id) order by c.seq limit 1;
  if v_user is null then
    select pr.id into v_user from public.profile pr join _qa_ch c
      on (c.kind = 'staff' and pr.staff_id = c.id) or (c.kind = 'guardian' and pr.guardian_id = c.id) or (c.kind = 'student' and pr.student_id = c.id) order by c.seq limit 1;
  end if;
  if v_user is null then v_user := public.auth_user_for_email(p_email); end if;
  if v_user is null then raise exception 'no login for %', p_email; end if;
  v_name := coalesce((select name from _qa_ch where kind = 'staff' order by seq limit 1), (select name from _qa_ch order by seq limit 1));
  -- memberships for every institution's record
  delete from public.person_membership m using _qa_ch c where m.user_id <> v_user
     and ((c.kind = 'staff' and m.staff_id = c.id) or (c.kind = 'guardian' and m.guardian_id = c.id) or (c.kind = 'student' and m.student_id = c.id));
  insert into public.person_membership (user_id, school_id, role, staff_id, guardian_id, student_id)
  select v_user, c.school_id, c.kind, case when c.kind = 'staff' then c.id end, case when c.kind = 'guardian' then c.id end, case when c.kind = 'student' then c.id end
    from _qa_ch c order by c.seq
  on conflict (user_id, school_id, role) do update set staff_id = excluded.staff_id, guardian_id = excluded.guardian_id, student_id = excluded.student_id;
  -- extra parent records at the same school (one per child, from the student upload): their children join the kept record
  for g in select c.id, c.school_id from _qa_ch c where c.kind = 'guardian' loop
    insert into public.guardian_student (guardian_id, student_id, is_primary, school_id)
    select distinct g.id, gs.student_id, false, g.school_id from public.guardian_student gs join _qa_rec o on o.kind = 'guardian' and o.id = gs.guardian_id
     where o.school_id = g.school_id and o.id <> g.id
       and not exists (select 1 from public.guardian_student x where x.guardian_id = g.id and x.student_id = gs.student_id);
  end loop;
  -- the profile opens on staff first, then parent, then student
  select * into p from _qa_ch order by seq limit 1;
  if p.kind = 'staff' then update public.profile set staff_id = null where staff_id = p.id and id <> v_user;
  elsif p.kind = 'guardian' then update public.profile set guardian_id = null where guardian_id = p.id and id <> v_user;
  else update public.profile set student_id = null where student_id = p.id and id <> v_user; end if;
  insert into public.profile (id, role, full_name, school_id, staff_id, guardian_id, student_id)
  values (v_user, p.kind::public.profile_role, v_name, p.school_id, case when p.kind = 'staff' then p.id end, case when p.kind = 'guardian' then p.id end, case when p.kind = 'student' then p.id end)
  on conflict (id) do update set role = excluded.role, full_name = excluded.full_name, school_id = excluded.school_id,
    staff_id = excluded.staff_id, guardian_id = excluded.guardian_id, student_id = excluded.student_id;
  return v_user;
end $f$;`;
function stepLink(emails) {
  return `begin;\n${LINK_FN}\nselect count(pg_temp.qa_link(e)) from jsonb_array_elements_text(${jlit(emails)}) e;\ncommit;\n`;
}

// --------------------------------------------------------------------------- 4 office set-up, one campus
function stepOffice(c) {
  const he = higherEd(c);
  const staffRows = c.staff.filter((s) => s.role !== "principal" && s.role !== "management").map((s) => ({
    full_name: s.name, role: s.role, employee_code: s.code, email: s.ct ? s.email : null, gender: s.gender,
    qualification: he ? (s.designation.startsWith("Professor") ? "phd" : s.role === "subject_teacher" ? "net" : "ug") : (s.role === "subject_teacher" ? "pg" : "ug"),
    appointment: "permanent", joined_on: "2024-06-01" }));
  const studentRows = c.students.map((s) => ({ admission_no: s.adm, full_name: s.name, dob: s.dob, gender: s.gender, email: s.email, phone: s.phone }));
  const enrol = c.students.map((s) => ({ adm: s.adm, class: s.class, section: s.section, roll: s.roll }));
  const parents = c.students.map((s) => { const g = c.guardians.find((x) => x.students.includes(s.adm)); return { adm: s.adm, full_name: g.name, relation: g.relation, phone: g.phone, email: g.email }; });
  const sections = c.sections.map((s) => ({ class: s.class, section: s.section }));
  let academic;
  if (!he) {
    const classRows = c.classes.map((k, i) => ({ line: i + 1, class: k.name, level: String(k.level), stage: "", sections: k.sections.join(",") }));
    const subjRows = c.subjects.map(([code, name], i) => ({ line: i + 1, code, name, classes: c.classes.map((k) => k.name).join(",") }));
    academic = `
  -- Data import (ct_import): classes with sections, then subjects for every class
  r := public.ct_import('classes', ${jlit(classRows)}, true);
  if exists (select 1 from jsonb_array_elements(r -> 'rows') x where x ->> 'action' = 'error') then raise exception 'classes: %', r; end if;
  r := public.ct_import('subjects', ${jlit(subjRows)}, true);
  if exists (select 1 from jsonb_array_elements(r -> 'rows') x where x ->> 'action' = 'error') then raise exception 'subjects: %', r; end if;`;
  } else {
    const progs = c.programmes.map((p) => ({ code: p.code, name: p.name, dept: p.dept, years: p.years, level: p.level ?? "ug" }));
    const deptName = Object.fromEntries(c.departments);
    const roman = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII"];
    const courses = c.programmes.flatMap((p) => Array.from({ length: p.years }, (_, y) => 2 * y + 1).flatMap((sem) => [
      { prog: p.code, sem, code: `${p.code}${sem}01`, name: `Foundations of ${deptName[p.dept]} ${roman[sem]}`, kind: "core", credits: 4 },
      { prog: p.code, sem, code: `${p.code}${sem}02`, name: `${deptName[p.dept]} Laboratory ${roman[sem]}`, kind: "lab", credits: 2 },
      { prog: p.code, sem, code: `${p.code}${sem}03`, name: `Professional Communication ${roman[sem]}`, kind: "aec", credits: 2 },
    ]));
    const classes = c.classes.map((k) => ({ name: k.name, level: k.level, prog: k.programme, year: k.year }));
    academic = `
  -- Settings > Programmes and courses: departments, programmes, courses placed in their semesters, the current semester
  insert into public.department (code, name) select x.c, x.n from jsonb_to_recordset(${jlit(c.departments.map(([d, n]) => ({ c: d, n })))}) x(c text, n text)
   where not exists (select 1 from public.department d where d.school_id = public.current_school_id() and d.code = x.c);
  insert into public.programme (department_id, code, name, level, regulation, years, semesters, total_credits, intake)
  select (select d.id from public.department d where d.school_id = public.current_school_id() and d.code = x.dept), x.code, x.name, x.level, 'R2024', x.years, x.years * 2, x.years * 40, 60
    from jsonb_to_recordset(${jlit(progs)}) x(code text, name text, dept text, years int, level text)
   where not exists (select 1 from public.programme p where p.school_id = public.current_school_id() and p.code = x.code);
  for kc in select * from jsonb_to_recordset(${jlit(courses)}) x(prog text, sem int, code text, name text, kind text, credits numeric) loop
    select id into v_course from acad.course where school_id = public.current_school_id() and code = kc.code;
    if v_course is null then
      insert into acad.course (department_id, code, name, kind, lecture, tutorial, practical, credits)
      values ((select p.department_id from public.programme p where p.school_id = public.current_school_id() and p.code = kc.prog), kc.code, kc.name, kc.kind,
              case when kc.kind = 'lab' then 0 else 3 end, case when kc.kind = 'core' then 1 else 0 end, case when kc.kind = 'lab' then 4 else 0 end, kc.credits)
      returning id into v_course;
      insert into acad.programme_course (programme_id, course_id, semester_no)
      values ((select p.id from public.programme p where p.school_id = public.current_school_id() and p.code = kc.prog), v_course, kc.sem);
    end if;
  end loop;
  if not exists (select 1 from public.semester where school_id = public.current_school_id() and academic_year_id = v_year) then
    insert into public.semester (academic_year_id, kind, starts_on, ends_on, registration_closes) values (v_year, 'odd', '2026-07-15', '2026-12-31', '2026-07-31') returning id into v_sem;
    perform public.set_current_semester(v_sem);
  end if;
  -- Settings > Classes: each programme year is a class with its sections (the year batch and division)
  insert into public.class (name, level, stage)
  select x.name, x.level, 'senior' from jsonb_to_recordset(${jlit(classes)}) x(name text, level int, prog text, year int)
   where not exists (select 1 from public.class k where k.school_id = public.current_school_id() and k.name = x.name);
  -- no screen links a class to its programme year (the higher-ed samples did this the same way)
  update public.class k set programme_id = p.id, year_no = x.year
    from jsonb_to_recordset(${jlit(classes)}) x(name text, level int, prog text, year int), public.programme p
   where k.school_id = public.current_school_id() and k.name = x.name and p.school_id = k.school_id and p.code = x.prog
     and (k.programme_id is distinct from p.id or k.year_no is distinct from x.year);
  insert into public.section (class_id, name)
  select k.id, x.section from jsonb_to_recordset(${jlit(sections)}) x(class text, section text) join public.class k on k.school_id = public.current_school_id() and k.name = x.class
  on conflict (class_id, name) do nothing;`;
  }
  // teachers: schools teach their subject in every section; class teachers (schools) / advisors (higher ed) one per section
  const teach = c.staff.filter((s) => s.role === "subject_teacher").map((s) => ({ code: s.code, subject: s.subject, sec: s.classTeacherOf || s.advisorOf }));
  // university-wide positions (Vice-Chancellor, Registrar) are given later by the central administration (stepUniPositions)
  const positions = he ? c.staff.filter((s) => s.position && !s.central).map((s) => ({ code: s.code, type: s.position, dept: s.department, title: s.position === "faculty" ? s.designation : null })) : [];
  // New students are queued for their marks file in R2 (0836-0838); the QA students have no marks, and no file is to be
  // written for test data, so the queue rows go in the same transaction (the result pages read the database instead).
  const noFiles = `delete from app.result_file_due where school_id = (select id from public.school where slug = ${q(c.slug)});`;
  return asUser(c.office, `
do $$
declare r jsonb; kc record; v_course bigint; v_year bigint := app.current_year_id(); v_sem bigint; v_sid bigint; t record;
begin
  if public.current_school_id() is null or (select slug from public.school where id = public.current_school_id()) <> ${q(c.slug)} then
    raise exception 'office login of % is not set up', ${q(c.slug)};
  end if;
  ${academic}
  -- Staff list (Settings > Teachers and staff: add / import); non-teaching staff carry no email, so they have no CampusTwin login
  insert into public.staff (full_name, role, employee_code, email, gender, qualification, appointment, joined_on)
  select x.full_name, x.role::public.staff_role, x.employee_code, x.email, x.gender, x.qualification, x.appointment, x.joined_on
    from jsonb_to_recordset(${jlit(staffRows)}) x(full_name text, role text, employee_code text, email text, gender text, qualification text, appointment text, joined_on date)
   where not exists (select 1 from public.staff s where s.school_id = public.current_school_id() and s.employee_code = x.employee_code);
  -- Students (Students > Import): the students, this year's class and roll number, then their parents in one step (0780)
  insert into public.student (admission_no, full_name, dob, gender, email, phone)
  select admission_no, full_name, dob, gender, email, phone from jsonb_populate_recordset(null::public.student, ${jlit(studentRows)})
  on conflict (school_id, admission_no) do nothing;
  insert into public.student_enrollment (student_id, academic_year_id, section_id, roll_no)
  select st.id, v_year, se.id, x.roll from jsonb_to_recordset(${jlit(enrol)}) x(adm text, class text, section text, roll int)
    join public.student st on st.school_id = public.current_school_id() and st.admission_no = x.adm
    join public.class k on k.school_id = st.school_id and k.name = x.class
    join public.section se on se.class_id = k.id and se.name = x.section
  on conflict (student_id, academic_year_id) do nothing;
  r := (select jsonb_agg(jsonb_build_object('student_id', st.id, 'full_name', x.full_name, 'relation', x.relation, 'phone', x.phone, 'email', x.email))
    from jsonb_to_recordset(${jlit(parents)}) x(adm text, full_name text, relation text, phone text, email text)
    join public.student st on st.school_id = public.current_school_id() and st.admission_no = x.adm
   where not exists (select 1 from public.guardian_student gs where gs.student_id = st.id));
  if r is not null then perform public.import_student_parents(r); end if;
  -- Class teachers / advisors (setClassTeacher) and subject teachers (addAssignment)
  for t in select x.code, x.subject, x.sec ->> 'class' cls, x.sec ->> 'section' sec from jsonb_to_recordset(${jlit(teach)}) x(code text, subject text, sec jsonb) loop
    select se.id into v_sid from public.section se join public.class k on k.id = se.class_id where k.school_id = public.current_school_id() and k.name = t.cls and se.name = t.sec;
    if v_sid is not null and not exists (select 1 from public.teacher_allotment a where a.section_id = v_sid and a.academic_year_id = v_year and a.is_class_teacher) then
      insert into public.teacher_allotment (staff_id, section_id, subject_id, academic_year_id, is_class_teacher)
      values ((select id from public.staff where school_id = public.current_school_id() and employee_code = t.code), v_sid, null, v_year, true);
    end if;
  end loop;
  ${he ? "" : `
  insert into public.teacher_allotment (staff_id, section_id, subject_id, academic_year_id, is_class_teacher)
  select distinct on (se.id, sb.id) st.id, se.id, sb.id, v_year, false
    from jsonb_to_recordset(${jlit(teach)}) x(code text, subject text, sec jsonb)
    join public.staff st on st.school_id = public.current_school_id() and st.employee_code = x.code
    join public.subject sb on sb.school_id = st.school_id and sb.code = x.subject
    cross join public.section se join public.class k on k.id = se.class_id and k.school_id = public.current_school_id()
   where not exists (select 1 from public.teacher_allotment a where a.section_id = se.id and a.subject_id = sb.id and a.academic_year_id = v_year)
   order by se.id, sb.id, (abs(hashtext(se.id::text || st.employee_code)) % 7);`}
  ${he ? `
  -- Settings > Positions: the usual titles, then each head, dean and head of department in post
  if not exists (select 1 from public.position_title where school_id = public.current_school_id()) then perform public.add_usual_titles(); end if;
  for t in select * from jsonb_to_recordset(${jlit(positions)}) x(code text, type text, dept text, title text) loop
    if not exists (select 1 from public.staff_position sp join public.staff st on st.id = sp.staff_id where st.school_id = public.current_school_id() and st.employee_code = t.code) then
      perform public.assign_position(
        (select id from public.staff where school_id = public.current_school_id() and employee_code = t.code),
        (select pt.id from public.position_title pt where pt.school_id = public.current_school_id() and pt.access_type = t.type and pt.active
          order by (pt.name = t.title) desc, pt.sort, pt.id limit 1),
        null,
        case when t.type in ('dept_head', 'faculty') then (select d.id from public.department d where d.school_id = public.current_school_id() and d.code = t.dept) end,
        null, date '2026-06-01', null, false);
    end if;
  end loop;` : ""}
end $$;`, noFiles);
}

// --------------------------------------------------------------------------- 6 university-wide positions (Settings > Positions,
// by the central administration: the Registrar gives the Vice-Chancellor's, the Vice-Chancellor the Registrar's)
function stepUniPositions() {
  const main = A.campuses.find((c) => c.main);
  const vc = main.staff.find((s) => s.designation === "Vice-Chancellor"), reg = main.staff.find((s) => s.designation === "Registrar");
  const give = (by, to, title) => asUser(by.email, `
do $$ begin
  if not exists (select 1 from public.staff_position sp join public.staff st on st.id = sp.staff_id where st.email = ${q(to.email)}) then
    perform public.assign_position((select id from public.staff where email = ${q(to.email)}),
      (select pt.id from public.position_title pt where pt.school_id = public.current_school_id() and pt.name = ${q(title)} and pt.scope_level = 'university'),
      null, null, null, date '2026-06-01', null, false);
  end if;
end $$;`);
  return give(reg, vc, "Vice Chancellor") + give(vc, reg, "Registrar");
}

// --------------------------------------------------------------------------- 7 products
function stepProducts() {
  const kindOf = (c) => (c.edition === "campus" ? "university" : c.edition);
  const camp = A.campuses.map((c) => ({ slug: c.slug, name: c.name, kind: kindOf(c), office: c.office, he: higherEd(c), short: c.short }));
  return `
begin;
create or replace function pg_temp.acct() returns uuid language sql as $f$ select id from core.institution_account where name = ${q(GROUP.name)} $f$;
-- the Finance organisation of a campus: Finance Basic on the school's own organisation, or the campus's own (university, per campus)
create or replace function pg_temp.fin_org(p_slug text) returns uuid language sql as $f$
  select coalesce((select m.org_id from core.fin_basic_campus m join public.school s on s.id = m.school_id where s.slug = p_slug),
                  (select r.org_id from core.link_fin_route r join public.school s on r.source_ref = 'school:' || s.id where s.slug = p_slug and r.account_id = pg_temp.acct() limit 1)) $f$;
-- a product organisation the given owner made (sign-up / console "Add product")
create or replace function pg_temp.prod_org(p_product text, p_name text, p_owner text) returns uuid language sql as $f$
  select o.id from core.organisation o join core.subscription s on s.org_id = o.id and s.product_code = p_product
   where o.name = p_name and lower(o.billing_email) = lower(p_owner) order by o.created_at limit 1 $f$;
-- Eternity team, product console: plan changed and the year paid (console_set_plan / console_record_payment do this after
-- checking the signed-in operator; here the database steps alone)
create or replace function pg_temp.paid(p_org uuid, p_product text, p_plan text) returns void language plpgsql as $f$
declare v_plan uuid := (select id from core.plan where product_code = p_product and code = p_plan);
begin
  if v_plan is null then raise exception 'no plan %/%', p_product, p_plan; end if;
  update core.subscription set plan_id = v_plan, status = 'active', trial_ends_at = null, current_period_end = timestamptz '2027-03-31 23:59:59+05:30',
         notes = coalesce(notes || '; ', '') || 'QA group: paid for the year (test)'
   where org_id = p_org and product_code = p_product and status in ('trial', 'active', 'past_due', 'paused')
     and (plan_id is distinct from v_plan or status <> 'active' or current_period_end is null);
end $f$;
-- Finance > Users "give a role" (fin.grant_role), done for the Eternity team: no Finance Basic organisation has an owner who could
create or replace function pg_temp.fin_grant(p_org uuid, p_email text, p_role text) returns void language plpgsql as $f$
declare v_user uuid := (select id from auth.users where lower(email) = lower(p_email)); v_member uuid;
begin
  insert into core.membership (org_id, user_id) values (p_org, v_user) on conflict (org_id, user_id) do nothing;
  select id into v_member from core.membership where org_id = p_org and user_id = v_user;
  insert into core.product_access (membership_id, product_code) values (v_member, 'finance') on conflict do nothing;
  insert into fin.role_grant (org_id, user_id, role) values (p_org, v_user, p_role) on conflict do nothing;
end $f$;

do $$
declare c record; v_org uuid; v_acc uuid := pg_temp.acct(); v_uni bigint := (select id from public.university where slug = ${q(UNIVERSITY.slug)});
begin
  if v_acc is null then raise exception 'group account missing'; end if;
  -- CampusTwin's own Basic subscriptions (automatic at creation; the owner's backfill function makes sure)
  perform core.ensure_basic_subscriptions(s.org_id) from public.school s where s.slug like 'qa-%' and s.university_id is null;
  perform core.ensure_basic_subscriptions(org_id) from public.university where id = v_uni;
  -- Operations Basic (included with CampusTwin; there is no paid Operations plan yet). Automatic provisioning is off on live,
  -- so this is the owner's backfill path; Operations works per campus inside the institution's organisation.
  perform core.ensure_ops_basic(s.org_id) from public.school s where s.slug like 'qa-%' and s.university_id is null;
  perform core.ensure_ops_basic(org_id) from public.university where id = v_uni;
  -- Finance per campus: Basic upgraded to "Finance + Fees" (books on), the office login as finance head
  for c in select * from jsonb_to_recordset(${jlit(camp)}) x(slug text, name text, kind text, office text, he boolean, short text) loop
    v_org := pg_temp.fin_org(c.slug);
    if v_org is null then raise exception 'no Finance organisation for %', c.slug; end if;
    if core.fin_is_basic(v_org) then
      insert into fin.billing_event (org_id, kind, detail, actor_label) values (v_org, 'plan_changed', jsonb_build_object('plan', 'fin_fees'), ${q(ACTOR)});
    end if;
    perform pg_temp.paid(v_org, 'finance', 'fin_fees');
    perform pg_temp.fin_grant(v_org, c.office, 'finance_head');
    -- HR, Desk: each campus signs up with its office login (product sign-up), then the console moves it into the group's account
    v_org := pg_temp.prod_org('hr', c.name, c.office);
    if v_org is null then v_org := core.signup_organisation(c.name, c.kind, ${q(GROUP.state)}, c.office); end if;
    perform core.account_move_org(v_org, v_acc, ${q(ACTOR)});
    perform pg_temp.paid(v_org, 'hr', 'hr_plus');
    v_org := pg_temp.prod_org('desk', c.name, c.office);
    if v_org is null then v_org := desk.signup_organisation(c.name, c.kind, c.office); end if;
    perform core.account_move_org(v_org, v_acc, ${q(ACTOR)});
    perform pg_temp.paid(v_org, 'desk', 'desk_campus');
    -- Alumni and Placement: colleges and university campuses only
    if c.he then
      v_org := pg_temp.prod_org('alumni', c.name, c.office);
      if v_org is null then v_org := alum.signup_organisation(c.name, c.kind, c.office); end if;
      perform core.account_move_org(v_org, v_acc, ${q(ACTOR)});
      perform pg_temp.paid(v_org, 'alumni', 'alum_standard');
      v_org := pg_temp.prod_org('placement', c.name, c.office);
      if v_org is null then v_org := plc.signup_organisation(c.name, c.kind, c.office); end if;
      perform core.account_move_org(v_org, v_acc, ${q(ACTOR)});
      perform pg_temp.paid(v_org, 'placement', 'plc_standard');
      perform app.talk_ensure((select id from public.school where slug = c.slug));
    end if;
  end loop;
  -- The group's head office: its own Finance (books + consolidation), HR and Desk, owned by the group office login
  v_org := pg_temp.prod_org('finance', ${q(GROUP.name)}, ${q(GROUP.office)});
  if v_org is null then v_org := fin.signup_organisation(${q(GROUP.name)}, 'trust', ${q(GROUP.state)}, ${q(GROUP.office)}); end if;
  perform core.account_move_org(v_org, v_acc, ${q(ACTOR)});
  perform pg_temp.paid(v_org, 'finance', 'fin_standard');
  v_org := pg_temp.prod_org('hr', ${q(GROUP.name)}, ${q(GROUP.office)});
  if v_org is null then v_org := core.signup_organisation(${q(GROUP.name)}, 'trust', ${q(GROUP.state)}, ${q(GROUP.office)}); end if;
  perform core.account_move_org(v_org, v_acc, ${q(ACTOR)});
  perform pg_temp.paid(v_org, 'hr', 'hr_plus');
  v_org := pg_temp.prod_org('desk', ${q(GROUP.name)}, ${q(GROUP.office)});
  if v_org is null then v_org := desk.signup_organisation(${q(GROUP.name)}, 'trust', ${q(GROUP.office)}); end if;
  perform core.account_move_org(v_org, v_acc, ${q(ACTOR)});
  perform pg_temp.paid(v_org, 'desk', 'desk_standard');
  -- the group finance controller's office login may see every campus's books (finance head there too), so it can
  -- bring each campus into the group's consolidation (Finance > Groups needs finance head on both sides)
  for c in select * from jsonb_to_recordset(${jlit(camp)}) x(slug text) loop
    perform pg_temp.fin_grant(pg_temp.fin_org(c.slug), ${q(GROUP.office)}, 'finance_head');
  end loop;
end $$;
commit;
`;
}

// as each office login: Finance books set up, HR head taken, employees added; as the group office: the same plus consolidation
function stepProductsAsUsers() {
  const out = [];
  const empRows = (list) => list.map((s) => ({ code: s.code, full_name: s.name, email: s.email, gender: s.gender, designation: s.designation,
    dept: s.role === "subject_teacher" || s.role === "principal" || s.role === "management" ? "Academic" : "Administration" }));
  const hrBody = (orgExpr, emps) => `
  v_org := ${orgExpr};
  if not hr.can_edit_records(v_org) then perform hr.take_hr_head(v_org); end if;
  insert into hr.department (org_id, name) select v_org, d from unnest(array['Academic', 'Administration']) d
   where not exists (select 1 from hr.department x where x.org_id = v_org and x.name = d);
  insert into hr.designation (org_id, name) select distinct v_org, x.designation from jsonb_to_recordset(${jlit(emps)}) x(designation text)
   where not exists (select 1 from hr.designation d where d.org_id = v_org and d.name = x.designation);
  insert into hr.employee (org_id, code, full_name, email, gender, department_id, designation_id, location_id, employment_type, date_of_joining, status)
  select v_org, x.code, x.full_name, x.email, x.gender,
         (select id from hr.department d where d.org_id = v_org and d.name = x.dept),
         (select id from hr.designation d where d.org_id = v_org and d.name = x.designation),
         (select id from hr.location l where l.org_id = v_org order by l.is_head_office desc, l.id limit 1), 'permanent', date '2024-06-01', 'active'
    from jsonb_to_recordset(${jlit(emps)}) x(code text, full_name text, email text, gender text, designation text, dept text)
   where not exists (select 1 from hr.employee e where e.org_id = v_org and e.code = x.code);`;
  const finBooks = (orgExpr) => `
  v_org := ${orgExpr};
  if not exists (select 1 from fin.account a where a.org_id = v_org) then perform fin.setup(v_org, ${q(GROUP.stateCode)}, null); end if;`;
  // organisation ids looked up by the server first (the signed-in person cannot read core)
  const ids = Object.fromEntries(psql(target, `
    select s.slug, coalesce((select m.org_id from core.fin_basic_campus m where m.school_id = s.id), s.org_id),
      (select o.id from core.organisation o join core.subscription x on x.org_id = o.id and x.product_code = 'hr' where o.name = s.name order by o.created_at limit 1)
    from public.school s where s.slug like 'qa-%'
    union all select 'group',
      (select o.id from core.organisation o join core.subscription x on x.org_id = o.id and x.product_code = 'finance' where o.name = ${q(GROUP.name)} order by o.created_at limit 1),
      (select o.id from core.organisation o join core.subscription x on x.org_id = o.id and x.product_code = 'hr' where o.name = ${q(GROUP.name)} order by o.created_at limit 1);`)
    .split("\n").filter(Boolean).map((l) => { const [k, f, h] = l.split("|"); return [k, { fin: f, hr: h }]; }));
  const finOrg = (slug) => q(ids[slug].fin) + "::uuid";
  const hrOrgOf = (slug) => q(ids[slug].hr) + "::uuid";
  for (const c of A.campuses) {
    const emps = empRows(c.staff);
    out.push([`products as ${c.slug} office`, asUser(c.office, `do $$ declare v_org uuid; begin ${finBooks(finOrg(c.slug))} ${hrBody(hrOrgOf(c.slug), emps)} end $$;`)]);
  }
  const ho = GROUP.headOffice.map((h) => ({ code: h.code, name: h.name, email: hoEmail(h), gender: h.gender, designation: h.designation, role: "office" }));
  const gFin = finOrg("group");
  out.push(["products as the group office", asUser(GROUP.office, `do $$ declare v_org uuid; v_group bigint; begin
  ${finBooks(gFin)}
  ${hrBody(hrOrgOf("group"), empRows(ho))}
  -- Finance > Groups: one group of every campus's books, owned by the head office's Finance
  v_org := ${gFin};
  select id into v_group from fin.entity_group where org_id = v_org and name = 'Vidyanidhi campuses';
  if v_group is null then v_group := fin.group_create(v_org, 'Vidyanidhi campuses'); end if;
  perform fin.group_add_member(v_group, m.org, m.short)
     from (values ${A.campuses.map((x) => `(${finOrg(x.slug)}, ${q(x.short)})`).join(", ")}) m(org, short)
   where not exists (select 1 from fin.entity_group_member e where e.member_org_id = m.org);
end $$;`)]);
  return out;
}
const hoEmail = (h) => `${h.name.toLowerCase().replace(/[^a-z]+/g, ".")}@vidyanidhi-group.${MAIL}`;

// --------------------------------------------------------------------------- 8 report
const REPORT = `
select 'campus' k, s.slug, s.institution_type, coalesce(s.university_id::text, '-') uni, s.plan,
  (select count(*) from public.student x where x.school_id = s.id) students,
  (select count(*) from public.section x where x.school_id = s.id) sections,
  (select count(*) from (select e.section_id from public.student_enrollment e where e.school_id = s.id group by 1 having count(*) = 10) z) sections_of_10,
  (select count(*) from public.staff x where x.school_id = s.id) staff,
  (select count(*) from public.guardian x where x.school_id = s.id) guardians,
  (select count(distinct user_id) from public.person_membership x where x.school_id = s.id) logins
from public.school s where s.slug like 'qa-%' order by s.id;
select 'org' k, o.kind, o.name, string_agg(s.product_code || ':' || coalesce(p.code, '?') || ':' || s.status, ' ' order by s.product_code) subs
  from core.organisation o join core.subscription s on s.org_id = o.id and core.sub_live(s.status) left join core.plan p on p.id = s.plan_id
 where o.account_id = (select id from core.institution_account where name = ${q(GROUP.name)}) group by o.id, o.kind, o.name order by o.name, o.kind;
select 'fin group members', count(*) from fin.entity_group_member m join fin.entity_group g on g.id = m.group_id where g.name = 'Vidyanidhi campuses';
select 'hr employees', count(*), count(user_id) linked from hr.employee e join core.organisation o on o.id = e.org_id where o.account_id = (select id from core.institution_account where name = ${q(GROUP.name)});
select 'qa logins', count(*) from auth.users where email like ${q("%." + MAIL)};
select 'talk spaces', count(*) from talk.talk_space t left join public.school s on s.id = t.school_id left join public.university u on u.id = t.university_id where coalesce(s.slug, u.slug) like 'qa-%';
`;

// --------------------------------------------------------------------------- run
const all = A.campuses;
const steps = [
  [1, "console", () => run("1 console: institutions, plan, account, leader logins", stepConsole())],
  [2, "office logins", () => makeLogins([...all.map((c) => ({ email: c.office, name: `${c.short} Office`, pwKey: c.slug })),
    { email: GROUP.office, name: "Vidyanidhi Group Office", pwKey: "group" }])],
  [3, "link office logins", () => run("3 link office and leader logins", stepLink([...all.map((c) => c.office)]))],
  [4, "office set-up", () => { for (const c of all) run(`4 office set-up: ${c.slug}`, stepOffice(c)); }],
  [5, "personal logins", () => makeLogins([
    ...all.flatMap((c) => [...c.staff, ...c.students, ...c.guardians.filter((g) => g.email)].filter((x) => x.email).map((x) => ({ email: x.email, name: x.name, pwKey: c.slug }))),
    ...GROUP.headOffice.map((h) => ({ email: hoEmail(h), name: h.name, pwKey: "group" })),
  ].filter((x, i, a) => a.findIndex((y) => y.email === x.email) === i))],
  [6, "link personal logins", () => {
    for (const c of all) {
      const emails = [...new Set([...c.staff.filter((s) => s.ct).map((s) => s.email), ...c.students.map((s) => s.email), ...c.guardians.map((g) => g.email).filter(Boolean)])];
      run(`6 link ${c.slug} (${emails.length})`, stepLink(emails));
    }
    // console "central admin" (assignCentralAdmin): the Vice-Chancellor and Registrar see every campus
    const central = all.flatMap((c) => c.staff.filter((s) => s.central).map((s) => s.email));
    run("6 central admins", `update public.profile p set university_id = s.university_id, active_campus_id = p.school_id from public.school s, auth.users u
      where u.id = p.id and s.id = p.school_id and lower(u.email) in (${central.map((e) => q(e.toLowerCase())).join(",")}) and p.university_id is null;`);
  }],
  [6.5, "university positions", () => run("6 university-wide positions", stepUniPositions())],
  [7, "products", () => { run("7 products: organisations, plans, Finance roles", stepProducts()); for (const [l, s] of stepProductsAsUsers()) run(`7 ${l}`, s); }],
  [8, "report", () => { const out = psql(target, REPORT); console.log(out); writeFileSync(path.join(process.env.TEMP || ".", `qa-group-report-${target}.txt`), out); }],
];
for (const [n, , fn] of steps) {
  if (n < fromStep) continue;
  await fn();
}
log("done");
