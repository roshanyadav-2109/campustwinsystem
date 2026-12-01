// Demo data for graduation (0480-0485) and the student e-portfolio (0484), on sample institutions only.
//   Westbridge North (sample university campus, id 14): a made-up one-year programme "PG Diploma in Data Science
//   (demo)" with a final-year batch of 12 made-up students and their published results; graduation rules
//   (credits by category, compulsory courses, minimum CGPA, an internship condition); a clearance with automatic
//   dues (a library fine, unpaid fees) and departments' marks; a draft "Demo Convocation 2027" roll with ranks,
//   medals and choices. Login graduate@westbridge.kv.demo is one of the graduating students.
//   Portfolios: the Westbridge demo student and Demo School's student@kv.demo (seen by parent@kv.demo), with
//   verified items and a 30-day share link. No files are uploaded (links only).
// Idempotent: it removes its own earlier demo data first. Undo with: node scripts/demo-graduation.mjs --remove
// Needs SUPABASE_ACCESS_TOKEN, SUPABASE_REF and DEMO_PASSWORD in .env.tokens.local; run scripts/demo-higher-ed.mjs first.
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

const env = Object.fromEntries(readFileSync(".env.tokens.local", "utf8").split(/\r?\n/).filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()]));
const REF = env.SUPABASE_REF, TOKEN = env.SUPABASE_ACCESS_TOKEN, PASSWORD = env.DEMO_PASSWORD;
if (!REF || !TOKEN || !PASSWORD) throw new Error("SUPABASE_REF, SUPABASE_ACCESS_TOKEN and DEMO_PASSWORD are needed in .env.tokens.local");
const REMOVE = process.argv.includes("--remove");
const WB = 14, SNM = 1, GRAD_EMAIL = "graduate@westbridge.kv.demo";

async function sql(query) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${REF}/database/query`, {
    method: "POST", headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" }, body: JSON.stringify({ query }) });
  const text = await res.text();
  if (!res.ok || !text.startsWith("[")) throw new Error(`SQL failed: ${text.slice(0, 1500)}`);
  return JSON.parse(text);
}
const keys = await (await fetch(`https://api.supabase.com/v1/projects/${REF}/api-keys`, { headers: { Authorization: `Bearer ${TOKEN}` } })).json();
const admin = createClient(`https://${REF}.supabase.co`, keys.find((k) => k.name === "service_role")?.api_key, { auth: { persistSession: false } });

const PORTFOLIO_TITLES = ["Line-following robot", "Inter-school science olympiad", "Eco club secretary", "Spoken English certificate", "Diary of reading",
  "Summer internship: sales data dashboard", "NPTEL Data Science for Engineers", "Hackathon finalist", "Churn prediction capstone", "Teaching assistant, Python lab"];
const list = (a) => a.map((t) => `'${t.replace(/'/g, "''")}'`).join(", ");

const removeSql = `
begin;
select set_config('audit.quiet', 'on', true);
delete from public.portfolio_share where label = 'Demo share link' and student_id in (1016, 3736);
delete from public.portfolio_item where title in (${list(PORTFOLIO_TITLES)})
  and (student_id in (1016, 3736) or student_id in (select id from public.student where school_id = ${WB} and admission_no like 'DGR-%'));
delete from public.convocation where school_id = ${WB} and title = 'Demo Convocation 2027';
delete from public.external_credit where student_id in (select id from public.student where school_id = ${WB} and admission_no like 'DGR-%');
delete from public.library_issue where student_id in (select id from public.student where school_id = ${WB} and admission_no like 'DGR-%');
delete from public.fee_invoice where student_id in (select id from public.student where school_id = ${WB} and admission_no like 'DGR-%');
delete from public.course_result where student_id in (select id from public.student where school_id = ${WB} and admission_no like 'DGR-%');
delete from public.programme where school_id = ${WB} and code = 'DEMOPGDS';
delete from public.person_membership where student_id in (select id from public.student where school_id = ${WB} and admission_no like 'DGR-%');
delete from public.profile where student_id in (select id from public.student where school_id = ${WB} and admission_no like 'DGR-%');
delete from public.student where school_id = ${WB} and admission_no like 'DGR-%';
delete from public.section where class_id in (select id from public.class where school_id = ${WB} and name = 'PGD Data Science (demo) Year 1');
delete from public.class where school_id = ${WB} and name = 'PGD Data Science (demo) Year 1';
delete from public.course where school_id = ${WB} and code like 'DGR%';
commit;`;

const createSql = `
begin;
do $$
declare v_year bigint; v_s1 bigint; v_s2 bigint; v_prog bigint; v_cls bigint; v_sec bigint; v_batch bigint; v_run bigint; v_conv bigint; v_ext bigint;
  c bigint[] := '{}'; v bigint; s bigint[] := '{}'; i int; k int; reg uuid; v_ids bigint[]; v_off bigint; v_tok text;
  names text[] := array['Aarav Kapoor', 'Diya Menon', 'Kabir Sethi', 'Meera Pillai', 'Rohan Bhatia', 'Sana Qureshi', 'Ishaan Rao', 'Tara Fernandes', 'Vikram Joshi', 'Nisha Agarwal', 'Arjun Malhotra', 'Pooja Iyer'];
  -- grade point per student for the 7 programme courses + the open elective (0 = failed)
  pts int[] := array[10, 9, 8, 7, 8, 7, 7, 8, 5, 8, 8, 8];
begin
  perform set_config('audit.quiet', 'on', true);
  select id into reg from auth.users where email = 'registrar@westbridge.kv.demo';
  if reg is null then raise exception 'Run scripts/demo-higher-ed.mjs first (no Westbridge registrar login)'; end if;
  select id into v_year from public.academic_year where school_id = ${WB} and is_current;
  select id into v_s1 from public.semester where academic_year_id = v_year and kind = 'odd';
  select id into v_s2 from public.semester where academic_year_id = v_year and kind = 'even';

  insert into public.programme (school_id, code, name, level, years, semesters, total_credits, eval_scheme_id)
  values (${WB}, 'DEMOPGDS', 'PG Diploma in Data Science (demo)', 'pg', 1, 2, 27, (select eval_scheme_id from public.programme where school_id = ${WB} and eval_scheme_id is not null limit 1)) returning id into v_prog;
  for i in 1..7 loop
    insert into public.course (school_id, code, name, kind, credits)
    values (${WB}, 'DGR10' || i, (array['Statistics for Data Science', 'Python Programming', 'Machine Learning', 'Data Engineering', 'Deep Learning', 'Business Analytics', 'Capstone Project'])[i],
            (array['core', 'core', 'core', 'core', 'elective', 'elective', 'project'])[i], (array[4, 4, 4, 4, 3, 3, 4])[i]) returning id into v;
    c := c || v;
    insert into public.programme_course (school_id, programme_id, course_id, semester_no, elective_group) values (${WB}, v_prog, v, case when i <= 2 then 1 else 2 end, case when i in (5, 6) then 'E1' end);
  end loop;
  insert into public.course (school_id, code, name, kind, credits) values (${WB}, 'DGR201', 'Design Thinking (open elective)', 'elective', 4) returning id into v;
  c := c || v;
  insert into public.class (school_id, name, level, stage, programme_id, year_no)
  values (${WB}, 'PGD Data Science (demo) Year 1', (select coalesce(max(level), 0) + 1 from public.class where school_id = ${WB}), 'senior', v_prog, 1) returning id into v_cls;
  insert into public.section (school_id, class_id, name) values (${WB}, v_cls, 'A') returning id into v_sec;
  for i in 1..12 loop
    insert into public.student (school_id, admission_no, full_name, status, gender, university_reg_no)
    values (${WB}, 'DGR-' || lpad(i::text, 2, '0'), names[i], 'active', (case when i in (2, 4, 6, 8, 10, 12) then 'female' else 'male' end)::public.gender_type, 'WBU26DS' || lpad(i::text, 3, '0')) returning id into v;
    insert into public.student_enrollment (school_id, student_id, academic_year_id, section_id, roll_no, status) values (${WB}, v, v_year, v_sec, i, 'active');
    s := s || v;
  end loop;
  -- results: every student takes the four core courses, one elective (Deep Learning for odd, Business Analytics for even), the project and the open elective
  for i in 1..12 loop
    foreach k in array array[1, 2, 3, 4, case when i % 2 = 1 then 5 else 6 end, 7, 8] loop
      insert into public.course_result (school_id, semester_id, student_id, course_id, attempt, credits, grade, point, passed, kind, published_at)
      select ${WB}, case when k <= 2 then v_s1 else v_s2 end, s[i], c[k], 1, (select credits from public.course where id = c[k]),
             x.g, x.p, x.p >= 4, 'regular', now() - interval '20 days'
      from (select case when (i = 8 and k = 3) or (i = 4 and k = 2) then 0 else pts[i] + case when k = 7 and pts[i] < 10 then 1 else 0 end end p) y
      cross join lateral (select y.p p, case y.p when 10 then 'O' when 9 then 'A+' when 8 then 'A' when 7 then 'B+' when 6 then 'B' when 5 then 'C' when 4 then 'P' else 'F' end g) x;
    end loop;
  end loop;
  -- Meera (4) failed Python and passed it at the supplementary (no medal: not a first-attempt pass)
  insert into public.course_result (school_id, semester_id, student_id, course_id, attempt, credits, grade, point, passed, kind, published_at)
  values (${WB}, v_s2, s[4], c[2], 2, 4, 'B', 6, true, 'supplementary', now() - interval '5 days');
  -- Diya (2) also has an approved NPTEL course
  insert into public.external_credit (school_id, student_id, platform, course_name, provider, credits, grade, completed_on, status, decided_at)
  values (${WB}, s[2], 'NPTEL', 'Data Science for Engineers', 'IIT Madras (NPTEL)', 2, 'Elite', current_date - 60, 'approved', now() - interval '40 days');
  -- dues CampusTwin knows: Arjun (11) has an unpaid library fine, Pooja (12) unpaid fees
  insert into public.library_issue (school_id, book_id, student_id, issued_on, due_on, returned_on, fine_amount, fine_paid)
  select ${WB}, b.id, s[11], current_date - 70, current_date - 50, current_date - 40, 150, false from public.library_book b where b.school_id = ${WB} order by b.id limit 1;
  insert into public.fee_invoice (school_id, student_id, academic_year_id, title, amount, paid_amount, due_date, status)
  values (${WB}, s[12], v_year, 'Programme fee (second instalment)', 12000, 0, current_date - 10, 'due');

  -- the Registrar sets the rules, the batch, the clearance and the convocation
  perform set_config('request.jwt.claims', json_build_object('sub', reg, 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into public.graduation_rule (programme_id, degree_title, total_credits, min_cgpa, no_backlogs, core_mandatory)
  values (v_prog, 'Post Graduate Diploma in Data Science', 27, 6, true, true);
  insert into public.graduation_rule_category (programme_id, name, match, kinds, min_credits) values
    (v_prog, 'Core', 'kinds', '{core}', 16), (v_prog, 'Elective', 'kinds', '{elective}', 3), (v_prog, 'Project', 'kinds', '{project}', 4);
  insert into public.graduation_rule_category (programme_id, name, match, min_credits) values (v_prog, 'Open elective', 'open', 4);
  insert into public.graduation_rule_extra (programme_id, label) values (v_prog, 'Internship (8 weeks)') returning id into v_ext;
  insert into public.graduation_batch (programme_id, class_id, academic_year_id, name) values (v_prog, v_cls, v_year, '2026-27 PG Diploma Data Science') returning id into v_batch;
  perform public.set_grad_extra(v_ext, array[s[1], s[2], s[3], s[4], s[5], s[6], s[7], s[8], s[9], s[11], s[12]], true, 'Internship certificate seen');
  v_run := public.open_clearance(v_batch, current_date + 14, 'Please clear the final-year students by the date shown.');
  select array_agg(i2.id) into v_ids from public.clearance_item i2 join public.clearance_dept d on d.id = i2.dept_id where i2.run_id = v_run and d.source = 'none';
  perform public.mark_clearance(v_ids, 'clear', null, 'No dues');
  insert into public.convocation (title, held_on, venue, choice_until) values ('Demo Convocation 2027', current_date + 45, 'Main Auditorium, North Campus', current_date + 30) returning id into v_conv;
  perform public.build_convocation_roll(v_conv, v_batch);
  perform public.set_convocation_attendance((select id from public.convocation_entry where student_id = s[1]), 'in_person');
  perform public.set_convocation_attendance((select id from public.convocation_entry where student_id = s[2]), 'in_absentia');
  reset role;

  -- portfolios (as the database owner; the screens write through the student's own login)
  select id into v_off from public.staff where school_id = ${WB} and email = 'registrar@westbridge.kv.demo';
  insert into public.portfolio_item (school_id, student_id, section, title, organisation, started_on, ended_on, description, link_url, visibility, verified_by, verified_at, verify_note) values
    (${WB}, s[5], 'internship', 'Summer internship: sales data dashboard', 'Northwind Retail (demo)', current_date - 200, current_date - 140, 'Built a weekly sales dashboard and cleaned three years of order data.', null, 'shared', v_off, now() - interval '30 days', 'Internship letter seen'),
    (${WB}, s[5], 'project', 'Churn prediction capstone', 'PG Diploma capstone', current_date - 120, current_date - 30, 'Predicted customer churn with gradient boosting; accuracy 0.86 on held-out data.', 'https://example.org/churn-capstone', 'shared', null, null, null),
    (${WB}, s[5], 'skill', 'Teaching assistant, Python lab', 'Westbridge North', current_date - 150, null, 'Helped first-year students in weekly Python lab sessions.', null, 'institution', null, null, null),
    (${WB}, 3736, 'certificate', 'NPTEL Data Science for Engineers', 'NPTEL', current_date - 90, current_date - 60, null, 'https://nptel.ac.in', 'institution', v_off, now() - interval '20 days', null),
    (${WB}, 3736, 'achievement', 'Hackathon finalist', 'Smart India Hackathon (demo)', current_date - 40, current_date - 38, 'Team of four; built a bus-crowding alert app.', null, 'shared', null, null, null);
  select id into v_off from public.staff where school_id = ${SNM} and role = 'office' order by id limit 1;
  insert into public.portfolio_item (school_id, student_id, section, title, organisation, started_on, ended_on, description, link_url, visibility, verified_by, verified_at, verify_note) values
    (${SNM}, 1016, 'project', 'Line-following robot', 'School science fair', current_date - 100, current_date - 80, 'Built with a friend using an Arduino and two IR sensors. Won second prize.', null, 'shared', v_off, now() - interval '50 days', 'Seen at the science fair'),
    (${SNM}, 1016, 'certificate', 'Inter-school science olympiad', 'Olympiad board (demo)', current_date - 60, null, 'Gold medal, Class VIII.', null, 'institution', v_off, now() - interval '30 days', null),
    (${SNM}, 1016, 'activity', 'Eco club secretary', 'Demo School eco club', current_date - 300, null, 'Runs the paper-recycling drive every month.', null, 'institution', null, null, null),
    (${SNM}, 1016, 'skill', 'Spoken English certificate', 'Language lab', current_date - 30, null, null, null, 'shared', null, null, null),
    (${SNM}, 1016, 'achievement', 'Diary of reading', null, null, null, 'Books I read this year (private notes).', null, 'private', null, null, null);
  insert into public.portfolio_share (school_id, student_id, label, expires_at) values (${SNM}, 1016, 'Demo share link', now() + interval '30 days');
end $$;
commit;`;

await sql(removeSql);
// the graduating student's login
const users = new Map();
for (let page = 1; ; page++) {
  const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
  if (error) throw error;
  for (const u of data.users) users.set((u.email ?? "").toLowerCase(), u);
  if (data.users.length < 1000) break;
}
if (REMOVE) {
  const u = users.get(GRAD_EMAIL);
  if (u) { await admin.from("profile").delete().eq("id", u.id); await admin.auth.admin.deleteUser(u.id); }
  console.log("Removed the graduation and portfolio demo data.");
  process.exit(0);
}
await sql(createSql);
const [{ id: gradStudent }] = await sql(`select id from public.student where school_id = ${WB} and admission_no = 'DGR-05'`);
// a demo login (app_metadata.demo): no second sign-in step, and demo guards apply
let uid = users.get(GRAD_EMAIL)?.id;
if (!uid) {
  const { data, error } = await admin.auth.admin.createUser({ email: GRAD_EMAIL, password: PASSWORD, email_confirm: true, user_metadata: { full_name: "Rohan Bhatia" }, app_metadata: { demo: true } });
  if (error) throw error;
  uid = data.user.id;
} else if (users.get(GRAD_EMAIL)?.app_metadata?.demo !== true) {
  const { error } = await admin.auth.admin.updateUserById(uid, { app_metadata: { demo: true } });
  if (error) throw error;
}
const up = await admin.from("profile").upsert({ id: uid, role: "student", full_name: "Rohan Bhatia", school_id: WB, student_id: gradStudent, university_id: null }, { onConflict: "id" });
if (up.error) throw new Error(`profile: ${up.error.message}`);
const [summary] = await sql(`select (select count(*) from public.convocation_entry e join public.convocation c on c.id = e.convocation_id where c.title = 'Demo Convocation 2027') on_roll,
  (select count(*) from public.student where school_id = ${WB} and admission_no like 'DGR-%') students,
  (select count(*) from public.portfolio_item where title in (${list(PORTFOLIO_TITLES)}) and (student_id in (1016, 3736) or student_id in (select id from public.student where school_id = ${WB} and admission_no like 'DGR-%'))) portfolio_items`);
console.log(`Graduation demo ready: ${summary.students} students, ${summary.on_roll} on the convocation roll, ${summary.portfolio_items} portfolio items. Login: ${GRAD_EMAIL}`);
