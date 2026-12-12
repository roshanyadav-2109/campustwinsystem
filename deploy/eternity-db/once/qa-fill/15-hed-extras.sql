-- 15 higher education only: (a) per-test marks of the past semesters (internal test, mid-semester, end-semester per course and section, matching the
-- published course results of 03), (b) one online quiz per section of the current semester with student attempts marked by the normal marking function,
-- (c) the end-semester course feedback window, open now, with a few early answers. Re-runnable.
create temp table _hh on commit drop as select (select id from public.staff where school_id = pg_temp.qa_id() and role = 'principal' order by id limit 1) staff_id where (select higher from qa_s);

-- (a) past-semester per-test marks
create temp table _pa on commit drop as
select cr.semester_id, sr.section_id, sb.id subject_id, sem.academic_year_id ay, sem.starts_on, sem.ends_on, cr.student_id, cr.cia, cr.ese
  from exam.course_result cr
  join acad.semester_registration sr on sr.semester_id = cr.semester_id and sr.student_id = cr.student_id
  join public.subject sb on sb.course_id = cr.course_id and sb.school_id = cr.school_id
  join public.semester sem on sem.id = cr.semester_id and not sem.is_current
 where cr.school_id = pg_temp.qa_id() and (select higher from qa_s) and cr.attempt = 1 and cr.kind = 'regular' and sr.section_id is not null;

insert into exam.assessment (school_id, assessment_type_id, subject_id, section_id, academic_year_id, term, name, assessed_on, max_marks, created_by, is_published, approval)
select pg_temp.qa_id(), t.id, d.subject_id, d.section_id, d.ay, null, x.nm, case x.code when 'annual' then d.ends_on + 3 when 'half_yearly' then d.starts_on + 95 else d.starts_on + 55 end, x.mx,
       (select staff_id from _hh), false, 'draft'
  from (select distinct semester_id, section_id, subject_id, ay, starts_on, ends_on from _pa) d
  cross join (values ('periodic_test','Internal test',20),('half_yearly','Mid-semester exam',20),('annual','End-semester exam',60)) x(code, nm, mx)
  join exam.assessment_type t on t.school_id = pg_temp.qa_id() and t.code = x.code
 where not exists (select 1 from exam.assessment a where a.section_id = d.section_id and a.subject_id = d.subject_id and a.academic_year_id = d.ay and a.name = x.nm);

insert into exam.mark (school_id, assessment_id, student_id, marks_obtained, is_absent, entered_by)
select pg_temp.qa_id(), a.id, p.student_id,
       case a.name when 'Internal test' then least(20, round(p.cia / 2.0)) when 'Mid-semester exam' then least(20, p.cia - least(20, round(p.cia / 2.0))) else p.ese end,
       false, a.created_by
  from _pa p join exam.assessment a on a.section_id = p.section_id and a.subject_id = p.subject_id and a.academic_year_id = p.ay
       and a.name in ('Internal test','Mid-semester exam','End-semester exam') and a.school_id = pg_temp.qa_id() and not a.is_published and a.approval = 'draft'
on conflict (assessment_id, student_id) do nothing;
update exam.assessment a set is_published = true, published_at = a.assessed_on + 8
 where a.school_id = pg_temp.qa_id() and (select higher from qa_s) and not a.is_published and a.approval = 'draft' and a.assessed_on < '2026-07-01';

-- (b) online quiz: the first core course of each section this semester, five questions, attempts by about 80 % of the section
create temp table _qz on commit drop as
select s.id section_id, ay.id ay, sb.id subject_id, c.name cname, sem.starts_on,
       (select ta.staff_id from public.teacher_allotment ta where ta.section_id = s.id and ta.subject_id = sb.id and ta.academic_year_id = ay.id limit 1) staff_id
  from public.section s join public.class cl on cl.id = s.class_id
  join public.academic_year ay on ay.school_id = s.school_id and ay.is_current
  join public.semester sem on sem.academic_year_id = ay.id and sem.kind = 'odd'
  join acad.programme_course pc on pc.programme_id = cl.programme_id and pc.semester_no = 2 * cl.year_no - 1
  join acad.course c on c.id = pc.course_id and c.kind = 'core'
  join public.subject sb on sb.course_id = c.id
 where s.school_id = pg_temp.qa_id() and (select higher from qa_s);
insert into exam.test_paper (school_id, academic_year_id, subject_id, section_ids, title, instructions, opens_at, closes_at, minutes, attempts, shuffle, show_answers, published, created_by, results_mode)
select pg_temp.qa_id(), z.ay, z.subject_id, array[z.section_id], 'Online quiz 1: ' || z.cname, 'Five questions, 15 minutes. One attempt.', '2026-10-05 10:00+05:30', '2026-10-05 18:00+05:30', 15, 1, false, 'after_close', true,
       coalesce(z.staff_id, (select staff_id from _hh)), 'instant'
  from _qz z where not exists (select 1 from exam.test_paper p where p.school_id = pg_temp.qa_id() and p.title = 'Online quiz 1: ' || z.cname and p.section_ids = array[z.section_id]);
insert into exam.test_question (school_id, test_id, seq, kind, prompt, options, answer, marks, negative)
select pg_temp.qa_id(), p.id, q.s, q.k, q.pr, q.op::jsonb, q.an::jsonb, 2, 0
  from exam.test_paper p cross join (values
    (1,'single','Which of these is a correct statement of the unit''s first principle?','["Option A","Option B","Option C","Option D"]','1'),
    (2,'single','Choose the term that matches the definition given in class.','["Term one","Term two","Term three","Term four"]','0'),
    (3,'truefalse','The method discussed in lecture 3 always gives the same result.','[]','true'),
    (4,'single','Which formula applies to the worked example on page 12?','["Formula 1","Formula 2","Formula 3","Formula 4"]','2'),
    (5,'multi','Select all valid assumptions of the model.','["Assumption 1","Assumption 2","Assumption 3"]','[0,2]')) q(s,k,pr,op,an)
 where p.school_id = pg_temp.qa_id() and p.title like 'Online quiz 1:%' and not exists (select 1 from exam.test_question x where x.test_id = p.id);
insert into exam.test_attempt (school_id, test_id, student_id, attempt_no, started_at, deadline, submitted_at, answers, order_ids)
select pg_temp.qa_id(), p.id, e.student_id, 1, '2026-10-05 11:00+05:30'::timestamptz + (pg_temp.hz(e.student_id::text, 300) || ' minutes')::interval,
       '2026-10-05 11:15+05:30'::timestamptz + (pg_temp.hz(e.student_id::text, 300) || ' minutes')::interval,
       '2026-10-05 11:12+05:30'::timestamptz + (pg_temp.hz(e.student_id::text, 300) || ' minutes')::interval,
       (select jsonb_object_agg(q.id::text,
          case q.kind when 'multi' then case when pg_temp.hz(e.student_id::text || q.id::text, 10) < 6 then '[0,2]'::jsonb else '[0,1]'::jsonb end
                      when 'truefalse' then case when pg_temp.hz(e.student_id::text || q.id::text, 10) < 6 then 'true'::jsonb else 'false'::jsonb end
                      else case when pg_temp.hz(e.student_id::text || q.id::text, 10) < 7 then q.answer else to_jsonb((q.answer #>> '{}')::int % 3 + 1) end end)
          from exam.test_question q where q.test_id = p.id),
       (select array_agg(q.id order by q.seq) from exam.test_question q where q.test_id = p.id)
  from exam.test_paper p join public.student_enrollment e on e.section_id = p.section_ids[1] and e.academic_year_id = p.academic_year_id and e.status = 'active'
 where p.school_id = pg_temp.qa_id() and p.title like 'Online quiz 1:%' and pg_temp.hz(e.student_id::text || p.id::text || 'tk', 100) < 80
   and not exists (select 1 from exam.test_attempt z where z.test_id = p.id and z.student_id = e.student_id);
select app.mark_attempt(a.id) from exam.test_attempt a where a.school_id = pg_temp.qa_id() and a.score is null and (select higher from qa_s);

-- (c) end-semester course feedback: open now until 20 December, a few students have already answered
insert into acad.cfb_window (school_id, semester_id, kind, opens_at, closes_at, status, questions, created_by, opened_at)
select pg_temp.qa_id(), sem.id, 'end', '2026-12-07 09:00+05:30', '2026-12-20 18:00+05:30', 'open',
       (select jsonb_agg(jsonb_build_object('seq', seq, 'prompt', prompt) order by seq) from acad.cfb_question where school_id = pg_temp.qa_id()),
       (select staff_id from _hh), '2026-12-07 09:00+05:30'
  from public.semester sem join public.academic_year y on y.id = sem.academic_year_id and y.is_current
 where sem.school_id = pg_temp.qa_id() and sem.kind = 'odd' and (select higher from qa_s)
   and not exists (select 1 from acad.cfb_window w where w.semester_id = sem.id and w.kind = 'end');
insert into acad.cfb_answer (school_id, window_id, course_id, staff_id, department_id, ratings, comment)
select pg_temp.qa_id(), w.id, ta.course_id, ta.staff_id, c.department_id,
       jsonb_build_object('1', 3 + pg_temp.hz(g.n::text || ta.course_id::text || 'e1', 3), '2', 3 + pg_temp.hz(g.n::text || ta.course_id::text || 'e2', 3), '3', 3 + pg_temp.hz(g.n::text || ta.course_id::text || 'e3', 3),
                          '4', 3 + pg_temp.hz(g.n::text || ta.course_id::text || 'e4', 3), '5', 3 + pg_temp.hz(g.n::text || ta.course_id::text || 'e5', 3)),
       case when g.n % 6 = 0 then 'Please share the notes before the class.' end
  from acad.cfb_window w join (select distinct ta.staff_id, sb.course_id from public.teacher_allotment ta join public.subject sb on sb.id = ta.subject_id where ta.school_id = pg_temp.qa_id()) ta on true
  join acad.course c on c.id = ta.course_id cross join generate_series(1, 4) g(n)
 where w.school_id = pg_temp.qa_id() and w.kind = 'end' and not exists (select 1 from acad.cfb_answer z where z.window_id = w.id);
update comms.notification_outbox set processed_at = now(), sent = 0, error = 'qa-fill: seeded data, not sent' where school_id = pg_temp.qa_id() and processed_at is null;
