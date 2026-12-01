// Outcome-based education demo (0490-0492) on Meridian Institute of Technology (sample college, school 11):
// B.Tech CSE gets 12 POs and 2 PSOs with targets; CSE102 Database Systems (taught by professor@meridian.kv.demo)
// gets 5 COs, the CO-PO mapping, CO tags on its three tests, question-wise marks on Internal Test 2 (section 127),
// a lab rubric scored for the section, a course-exit survey (open; some classmates answered, the demo student
// student@meridian.kv.demo has not, so they can answer it), an alumni survey (open, public link + 2 single-use links,
// answers imported) and an employer survey (answers imported), and action plans for the gaps (own targets on CO1, CO4, PO1, PO4 so some fall short; the college's CO
// target is set to 50% of marks because the sample marks are modest).
//   Logins: iqac@ (everything, Accreditation), professor@ (Course outcomes for CSE102), student@ (Course surveys).
// Idempotent (removes its own rows, then adds them again). Undo: node scripts/demo-obe.mjs --remove
// Needs SUPABASE_ACCESS_TOKEN and SUPABASE_REF in .env.tokens.local.
import { readFileSync } from "node:fs";

const env = Object.fromEntries(readFileSync(".env.tokens.local", "utf8").split(/\r?\n/).filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()]));
if (!env.SUPABASE_REF || !env.SUPABASE_ACCESS_TOKEN) throw new Error("SUPABASE_REF and SUPABASE_ACCESS_TOKEN are needed in .env.tokens.local");
async function sql(query) {
  const r = await fetch(`https://api.supabase.com/v1/projects/${env.SUPABASE_REF}/database/query`, {
    method: "POST", headers: { Authorization: `Bearer ${env.SUPABASE_ACCESS_TOKEN}`, "Content-Type": "application/json" }, body: JSON.stringify({ query }),
  });
  const t = await r.text();
  if (!r.ok) throw new Error(t.slice(0, 1500));
  return JSON.parse(t);
}

const SCHOOL = 11, PROG = 25, COURSE = 122, SUBJ = 57, SEC = 127, STUDENT = 3108;
const POS = [
  ["po", "PO1", "Engineering knowledge: apply mathematics, science and engineering fundamentals to complex problems"],
  ["po", "PO2", "Problem analysis: identify, formulate and analyse complex engineering problems"],
  ["po", "PO3", "Design and development of solutions that meet specified needs"],
  ["po", "PO4", "Conduct investigations of complex problems using research methods"],
  ["po", "PO5", "Modern tool usage: create, select and apply appropriate techniques and tools"],
  ["po", "PO6", "The engineer and society: assess societal, health, safety and legal issues"],
  ["po", "PO7", "Environment and sustainability"],
  ["po", "PO8", "Ethics: apply ethical principles and professional responsibilities"],
  ["po", "PO9", "Individual and team work"],
  ["po", "PO10", "Communication with the engineering community and society"],
  ["po", "PO11", "Project management and finance"],
  ["po", "PO12", "Life-long learning"],
  ["pso", "PSO1", "Design and build data-driven software systems"],
  ["pso", "PSO2", "Apply computing to solve problems of industry and society"],
];
const COS = [
  ["CO1", "Explain the relational model and the architecture of a database system", "understand"],
  ["CO2", "Write SQL queries, including joins, grouping and subqueries", "apply"],
  ["CO3", "Design a normalised schema from requirements using ER modelling", "create"],
  ["CO4", "Analyse transactions for concurrency and recovery problems", "analyse"],
  ["CO5", "Build a small application on a database with indexes and constraints", "apply"],
];
// CO -> {PO code: level}
const MAP = { CO1: { PO1: 3, PO2: 2, PSO1: 1 }, CO2: { PO1: 2, PO2: 3, PO5: 3, PSO1: 3 }, CO3: { PO3: 3, PO2: 2, PSO1: 2 }, CO4: { PO2: 3, PO4: 2 }, CO5: { PO3: 2, PO5: 3, PO9: 2, PSO2: 3 } };
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;

// Marker: survey and rubric titles start "Demo"; question parts carry description 'Demo'; outcomes match the lists above.
const REMOVE = `
set local audit.quiet = 'on';
delete from public.obe_action a using public.course_outcome co where a.co_id = co.id and co.course_id = ${COURSE} and a.action like 'Demo:%';
delete from public.obe_action a using public.programme_outcome po where a.po_id = po.id and po.programme_id = ${PROG} and a.action like 'Demo:%';
delete from public.obe_survey where school_id = ${SCHOOL} and title like 'Demo%';
delete from public.obe_rubric where school_id = ${SCHOOL} and title like 'Demo%';
delete from public.obe_part p using public.assessment a where p.assessment_id = a.id and a.school_id = ${SCHOOL} and p.description = 'Demo';
delete from public.course_outcome where course_id = ${COURSE} and (code, statement) in (${COS.map(([c, s]) => `(${q(c)}, ${q(s)})`).join(", ")});
update public.school set obe_target_percent = 60 where id = ${SCHOOL} and obe_target_percent = 50;
delete from public.programme_outcome where programme_id = ${PROG} and (code, statement) in (${POS.map(([, c, s]) => `(${q(c)}, ${q(s)})`).join(", ")});
`;

const ADD = `
set local audit.quiet = 'on';
do $$
declare v_year bigint := (select id from public.academic_year where school_id = ${SCHOOL} and is_current);
  v_t1 bigint; v_mid bigint; v_t2 bigint; v_rub bigint; v_ce bigint; v_al bigint; v_em bigint; v_iqac bigint; v_prof bigint := 256;

begin
  if v_year is null then raise exception 'Meridian has no current year'; end if;
  select id into v_iqac from public.staff where school_id = ${SCHOOL} and email = 'iqac@meridian.kv.demo';
  select id into v_t1 from public.assessment where section_id = ${SEC} and subject_id = ${SUBJ} and academic_year_id = v_year and name = 'Internal Test 1';
  select id into v_mid from public.assessment where section_id = ${SEC} and subject_id = ${SUBJ} and academic_year_id = v_year and name = 'Mid-Semester Examination';
  select id into v_t2 from public.assessment where section_id = ${SEC} and subject_id = ${SUBJ} and academic_year_id = v_year and name = 'Internal Test 2';
  if v_t2 is null then raise exception 'CSE102 tests not found in section ${SEC}'; end if;

  insert into public.programme_outcome (school_id, programme_id, kind, code, statement, sort)
  select ${SCHOOL}, ${PROG}, x.k, x.c, x.s, x.o from (values ${POS.map(([k, c, s], i) => `(${q(k)}, ${q(c)}, ${q(s)}, ${i + 1})`).join(", ")}) x(k, c, s, o)
  on conflict (programme_id, code) do nothing;
  update public.programme_outcome set target_level = case when code in ('PO1', 'PO4') then 2.3 else 1.8 end where programme_id = ${PROG} and code in ('PO1', 'PO4', 'PO6', 'PO7', 'PO8', 'PO11');
  -- the demo college reaches a CO at 50% of the marks (the sample marks are modest); --remove puts back the default 60%
  update public.school set obe_target_percent = 50 where id = ${SCHOOL};
  insert into public.course_outcome (school_id, course_id, code, statement, bloom, sort)
  select ${SCHOOL}, ${COURSE}, x.c, x.s, x.b, x.o from (values ${COS.map(([c, s, b], i) => `(${q(c)}, ${q(s)}, ${q(b)}, ${i + 1})`).join(", ")}) x(c, s, b, o)
  on conflict (course_id, code) do nothing;
  update public.course_outcome set target_level = 2.5 where course_id = ${COURSE} and code in ('CO1', 'CO4');
  insert into public.co_po_map (school_id, co_id, po_id, level)
  select ${SCHOOL}, co.id, po.id, x.l from (values ${Object.entries(MAP).flatMap(([c, m]) => Object.entries(m).map(([p, l]) => `(${q(c)}, ${q(p)}, ${l})`)).join(", ")}) x(c, p, l)
  join public.course_outcome co on co.course_id = ${COURSE} and co.code = x.c join public.programme_outcome po on po.programme_id = ${PROG} and po.code = x.p
  on conflict (co_id, po_id) do update set level = excluded.level;

  -- test-level tags: Internal Test 1 measures CO1, CO2; the mid-semester CO1-CO4; Internal Test 2 is split into questions below
  insert into public.assessment_co (school_id, assessment_id, co_id)
  select ${SCHOOL}, x.a, co.id from (values (v_t1, 'CO1'), (v_t1, 'CO2'), (v_mid, 'CO1'), (v_mid, 'CO2'), (v_mid, 'CO3'), (v_mid, 'CO4'), (v_t2, 'CO3'), (v_t2, 'CO4')) x(a, c)
  join public.course_outcome co on co.course_id = ${COURSE} and co.code = x.c where x.a is not null
  on conflict do nothing;

  -- Internal Test 2 (out of 40) split into five questions; each student's total is shared out by a fixed pattern
  insert into public.obe_part (school_id, assessment_id, seq, label, description, max_marks, co_id)
  select ${SCHOOL}, v_t2, x.o, x.l, 'Demo', x.m, (select id from public.course_outcome where course_id = ${COURSE} and code = x.c)
  from (values (1, 'Q1', 8, 'CO3'), (2, 'Q2a', 6, 'CO3'), (3, 'Q2b', 6, 'CO4'), (4, 'Q3', 10, 'CO4'), (5, 'Q4', 10, 'CO5')) x(o, l, m, c);
  insert into public.obe_part_mark (school_id, part_id, student_id, marks, entered_by)
  select ${SCHOOL}, p.id, m.student_id,
         least(p.max_marks, round(p.max_marks * (m.marks_obtained / 40.0) * (0.75 + ((m.student_id + p.seq * 7) % 5) * 0.1), 1)), v_prof
  from public.obe_part p join public.mark m on m.assessment_id = p.assessment_id and not m.is_absent and m.marks_obtained is not null
  where p.assessment_id = v_t2 and p.description = 'Demo';

  -- a lab rubric, scored for the section
  insert into public.obe_rubric (school_id, academic_year_id, section_id, subject_id, title, kind, levels, created_by)
  values (${SCHOOL}, v_year, ${SEC}, ${SUBJ}, 'Demo: DBMS lab record and viva', 'lab', array['Beginning', 'Developing', 'Proficient', 'Exemplary'], v_prof) returning id into v_rub;
  insert into public.obe_part (school_id, rubric_id, seq, label, description, max_marks, co_id)
  select ${SCHOOL}, v_rub, x.o, x.l, x.d, x.m, (select id from public.course_outcome where course_id = ${COURSE} and code = x.c)
  from (values (1, 'Schema design', 'ER diagram and normalised tables with keys', 10, 'CO3'), (2, 'Queries', 'Correct SQL for the lab tasks', 10, 'CO2'),
               (3, 'Application', 'Working front end on the database with constraints', 10, 'CO5')) x(o, l, d, m, c);
  insert into public.obe_part_mark (school_id, part_id, student_id, marks, level, entered_by)
  select ${SCHOOL}, p.id, e.student_id, round(p.max_marks * l.lvl / 4.0, 2), l.lvl, v_prof
  from public.obe_part p cross join public.student_enrollment e
  cross join lateral (select (1 + ((e.student_id * 3 + p.seq * 5) % 4))::smallint lvl) l
  where p.rubric_id = v_rub and e.section_id = ${SEC} and e.academic_year_id = v_year and e.status = 'active';

  -- course-exit survey, open: classmates answered (not the demo student)
  insert into public.obe_survey (school_id, academic_year_id, kind, course_id, title, status, opened_at, closes_at, created_by)
  values (${SCHOOL}, v_year, 'course_exit', ${COURSE}, 'Demo: CSE102 course exit', 'open', now(), now() + interval '30 days', v_prof) returning id into v_ce;
  insert into public.obe_survey_item (school_id, survey_id, seq, co_id, prompt)
  select ${SCHOOL}, v_ce, row_number() over (order by co.sort), co.id, co.code || ': ' || co.statement from public.course_outcome co where co.course_id = ${COURSE};
  insert into public.obe_survey_done (school_id, survey_id, student_id)
  select ${SCHOOL}, v_ce, e.student_id from public.student_enrollment e
  where e.section_id = ${SEC} and e.academic_year_id = v_year and e.status = 'active' and e.student_id <> ${STUDENT} order by e.student_id limit 18;
  insert into public.obe_survey_response (school_id, survey_id, source, ratings)
  select ${SCHOOL}, v_ce, 'student', (select jsonb_object_agg(i.id::text, 2 + ((g * 3 + i.seq * 2) % 4)) from public.obe_survey_item i where i.survey_id = v_ce)
  from generate_series(1, 18) g;

  -- alumni survey (open: public link and two single-use links) with answers imported from a Google Form
  insert into public.obe_survey (school_id, academic_year_id, kind, programme_id, title, status, opened_at, closes_at, link_token, created_by)
  values (${SCHOOL}, v_year, 'alumni', ${PROG}, 'Demo: B.Tech CSE alumni survey', 'open', now(), now() + interval '60 days',
          replace(gen_random_uuid()::text, '-', '') || left(replace(gen_random_uuid()::text, '-', ''), 24), v_iqac) returning id into v_al;
  insert into public.obe_survey_item (school_id, survey_id, seq, po_id, prompt)
  select ${SCHOOL}, v_al, row_number() over (order by po.kind, po.sort), po.id, po.code || ': ' || po.statement from public.programme_outcome po where po.programme_id = ${PROG};
  insert into public.obe_survey_invite (school_id, survey_id, token, label)
  select ${SCHOOL}, v_al, replace(gen_random_uuid()::text, '-', '') || left(replace(gen_random_uuid()::text, '-', ''), 24), x from unnest(array['Demo alumnus, batch 2022', 'Demo alumna, batch 2023']) x;
  insert into public.obe_survey_response (school_id, survey_id, source, respondent_name, organisation, ratings)
  select ${SCHOOL}, v_al, 'import', case when g % 3 = 0 then 'Demo alumnus ' || g end, case when g % 2 = 0 then 'Demo Tech Pvt Ltd' end,
         (select jsonb_object_agg(i.id::text, 2 + ((g + i.seq) % 4)) from public.obe_survey_item i where i.survey_id = v_al)
  from generate_series(1, 14) g;

  -- employer survey, answers imported
  insert into public.obe_survey (school_id, academic_year_id, kind, programme_id, title, status, opened_at, link_token, created_by)
  values (${SCHOOL}, v_year, 'employer', ${PROG}, 'Demo: B.Tech CSE employer survey', 'closed', now() - interval '20 days',
          replace(gen_random_uuid()::text, '-', '') || left(replace(gen_random_uuid()::text, '-', ''), 24), v_iqac) returning id into v_em;
  insert into public.obe_survey_item (school_id, survey_id, seq, po_id, prompt)
  select ${SCHOOL}, v_em, row_number() over (order by po.kind, po.sort), po.id, po.code || ': ' || po.statement from public.programme_outcome po where po.programme_id = ${PROG};
  insert into public.obe_survey_response (school_id, survey_id, source, organisation, ratings)
  select ${SCHOOL}, v_em, 'import', 'Demo Employer ' || g, (select jsonb_object_agg(i.id::text, 3 + ((g * 2 + i.seq) % 3)) from public.obe_survey_item i where i.survey_id = v_em)
  from generate_series(1, 8) g;

  -- action plans for two gaps
  insert into public.obe_action (school_id, academic_year_id, co_id, attained, target, action, owner_staff_id, due_on, status, created_by)
  select ${SCHOOL}, v_year, co.id, 1.4, 2, 'Demo: remedial sessions on transactions and recovery; two extra problem sets', v_prof, current_date + 21, 'open', v_prof
  from public.course_outcome co where co.course_id = ${COURSE} and co.code = 'CO4';
  insert into public.obe_action (school_id, academic_year_id, po_id, attained, target, action, owner_staff_id, due_on, status, outcome, created_by, closed_at)
  select ${SCHOOL}, v_year, po.id, 1.6, 1.8, 'Demo: industry talk series on professional ethics', v_iqac, current_date - 5, 'done', 'Three talks held; ethics added to the project viva', v_iqac, now()
  from public.programme_outcome po where po.programme_id = ${PROG} and po.code = 'PO8';
end $$;
`;

const remove = process.argv.includes("--remove");
await sql(`begin; ${REMOVE} commit;`);
if (remove) { console.log("OBE demo removed."); process.exit(0); }
await sql(`begin; ${ADD} commit;`);
const check = await sql(`
select (select count(*) from public.programme_outcome where programme_id = ${PROG}) pos,
       (select count(*) from public.course_outcome where course_id = ${COURSE}) cos,
       (select count(*) from public.obe_part_mark pm join public.obe_part p on p.id = pm.part_id where p.description = 'Demo') question_marks,
       (select count(*) from public.obe_survey where school_id = ${SCHOOL} and title like 'Demo%') surveys,
       (select count(*) from public.obe_survey_response r join public.obe_survey s on s.id = r.survey_id where s.title like 'Demo%') answers,
       (select link_token from public.obe_survey where school_id = ${SCHOOL} and title = 'Demo: B.Tech CSE alumni survey') alumni_link`);
console.log("OBE demo added:", JSON.stringify(check[0]));
