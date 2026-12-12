-- 05 schools: assessment types, previous year (2025-26) with enrolments and three exams, this year's unit test and half-yearly, daily attendance
-- since 1 April (80-98 %, a few below 75 %), homework with submissions. Published marks only; nothing is mailed.
do $$ begin if (select higher from qa_s) then raise notice 'higher-ed campus: nothing to do'; end if; end $$;

insert into exam.assessment_type (school_id, code, name, is_numeric, weightage)
select q.id, x.c, x.n, true, x.w from qa_s q, (values ('periodic_test','Unit test',10),('half_yearly','Half-yearly examination',40),('annual','Annual examination',50)) x(c,n,w)
 where not q.higher on conflict (school_id, code) do nothing;
insert into public.academic_year (school_id, name, start_date, end_date, is_current)
select q.id, '2025-26', '2025-04-01', '2026-03-31', false from qa_s q where not q.higher on conflict (school_id, name) do nothing;

-- last year: a student now in class N sat in class N-1 (class VI students came from class V, which this school's records do not hold here)
insert into public.student_enrollment (school_id, student_id, academic_year_id, section_id, roll_no, status)
select e.school_id, e.student_id, py.id, s2.id, e.roll_no, 'promoted'
  from public.student_enrollment e join public.section s on s.id = e.section_id join public.class c on c.id = s.class_id
  join public.academic_year cy on cy.id = e.academic_year_id and cy.is_current
  join public.academic_year py on py.school_id = e.school_id and py.name = '2025-26'
  join public.class c2 on c2.school_id = e.school_id and c2.level = c.level - 1
  join lateral (select id from public.section where class_id = c2.id order by (name = s.name) desc, id limit 1) s2 on true
 where e.school_id = pg_temp.qa_id() and not (select higher from qa_s)
on conflict (student_id, academic_year_id) do nothing;

-- the teaching groups: (section, subject, teacher, year) for this year and last
create temp table _gr on commit drop as
select s.id section_id, sb.id subject_id, y.id ay, y.is_current cur,
       coalesce((select ta.staff_id from public.teacher_allotment ta where ta.section_id = (select id from public.section where class_id = s.class_id order by (name = s.name) desc, id limit 1) and ta.subject_id = sb.id limit 1),
                (select min(id) from public.staff where school_id = s.school_id and role = 'subject_teacher')) staff_id
  from public.section s join public.class_subject cs on cs.class_id = s.class_id join public.subject sb on sb.id = cs.subject_id
  join public.academic_year y on y.school_id = s.school_id
 where s.school_id = pg_temp.qa_id() and not (select higher from qa_s) and y.start_date >= '2025-04-01';

insert into exam.assessment (school_id, assessment_type_id, subject_id, section_id, academic_year_id, term, name, assessed_on, max_marks, created_by, is_published, approval)
select pg_temp.qa_id(), t.id, g.subject_id, g.section_id, g.ay, x.term, x.nm, (case when g.cur then x.d else x.d - 365 end), x.mx, g.staff_id, false, 'draft'
  from _gr g cross join (values ('periodic_test','Unit Test 1',1,date '2026-08-20',25),('half_yearly','Half-Yearly Examination',1,date '2026-10-08',80),('annual','Annual Examination',2,date '2027-03-10',80)) x(code,nm,term,d,mx)
  join exam.assessment_type t on t.school_id = pg_temp.qa_id() and t.code = x.code
 where ((g.cur and x.code <> 'annual') or (not g.cur))
   and not exists (select 1 from exam.assessment a where a.section_id = g.section_id and a.subject_id = g.subject_id and a.academic_year_id = g.ay and a.name = x.nm);

insert into exam.mark (school_id, assessment_id, student_id, marks_obtained, is_absent, entered_by)
select pg_temp.qa_id(), a.id, e.student_id,
       case when pg_temp.hz(e.student_id::text || a.id::text || 'ab', 80) = 0 then null
            else round(a.max_marks * least(0.99, greatest(0.2, (52 + pg_temp.hz(e.student_id::text || 'lv', 42) + pg_temp.hz(e.student_id::text || a.id::text || a.subject_id::text, 21) - 10) / 100.0)), 0) end,
       pg_temp.hz(e.student_id::text || a.id::text || 'ab', 80) = 0, a.created_by
  from exam.assessment a join public.student_enrollment e on e.section_id = a.section_id and e.academic_year_id = a.academic_year_id
 where a.school_id = pg_temp.qa_id() and not a.is_published and a.approval = 'draft'
on conflict (assessment_id, student_id) do nothing;
update exam.assessment a set is_published = true, published_at = a.assessed_on + 8 where a.school_id = pg_temp.qa_id() and not a.is_published and a.assessed_on < '2026-12-12';

-- daily attendance since 1 April (this year), skipping Sundays and the common holidays
create temp table _day on commit drop as
select d::date d from generate_series('2026-04-01'::date, '2026-12-11'::date, '1 day') d
 where extract(isodow from d) <> 7 and d::date not in ('2026-08-15','2026-10-02','2026-10-20','2026-11-08','2026-11-09','2026-11-10','2026-11-11','2026-11-12','2026-05-24','2026-05-25','2026-05-26','2026-05-27','2026-05-28','2026-05-29','2026-05-30','2026-05-31','2026-06-01','2026-06-02','2026-06-03','2026-06-04','2026-06-05','2026-06-06','2026-06-07','2026-06-08','2026-06-09','2026-06-10','2026-06-11','2026-06-12','2026-06-13','2026-06-14','2026-06-15','2026-06-16','2026-06-17','2026-06-18','2026-06-19','2026-06-20','2026-06-21','2026-06-22','2026-06-23','2026-06-24','2026-06-25','2026-06-26','2026-06-27','2026-06-28','2026-06-29','2026-06-30');
insert into acad.attendance_record (school_id, student_id, section_id, academic_year_id, on_date, status, marked_by, source)
select pg_temp.qa_id(), e.student_id, e.section_id, e.academic_year_id, d.d,
       case when r.x < p.pct then 'present'::public.attendance_status when r.x < p.pct + (1 - p.pct) * 0.3 then 'leave'::public.attendance_status
            when r.x > 0.99 then 'late'::public.attendance_status else 'absent'::public.attendance_status end,
       (select ta.staff_id from public.teacher_allotment ta where ta.section_id = e.section_id and ta.is_class_teacher limit 1), 'teacher'
  from public.student_enrollment e join public.academic_year y on y.id = e.academic_year_id and y.is_current
  cross join _day d
  cross join lateral (select case when pg_temp.hz(e.student_id::text || 'low', 14) = 0 then 0.62 + pg_temp.hz(e.student_id::text || 'lp', 12) / 100.0
                                  else 0.84 + pg_temp.hz(e.student_id::text || 'hp', 15) / 100.0 end pct) p
  cross join lateral (select pg_temp.hz(e.student_id::text || d.d::text, 10000) / 10000.0 x) r
 where e.school_id = pg_temp.qa_id() and not exists (select 1 from acad.attendance_record z where z.school_id = pg_temp.qa_id() and z.period is null and z.academic_year_id = y.id limit 1);

-- homework: two per section and subject (one checked, one open)
insert into acad.homework (school_id, academic_year_id, section_id, subject_id, title, instructions, due_date, max_marks, created_by, created_at)
select pg_temp.qa_id(), g.ay, g.section_id, g.subject_id, x.t, x.ins, x.d::date, 10, g.staff_id, x.d::date - 6
  from _gr g cross join (values ('Chapter exercise','Do the exercises at the end of the chapter in your notebook and upload a photo.','2026-11-26'),
                                ('Weekend practice sheet','Complete the practice sheet shared in class.','2026-12-18')) x(t, ins, d)
 where g.cur and not exists (select 1 from acad.homework h where h.section_id = g.section_id and h.subject_id = g.subject_id and h.title = x.t);
insert into acad.homework_submission (school_id, homework_id, student_id, note, submitted_at, is_late, marks, remark, checked_by, checked_at)
select pg_temp.qa_id(), h.id, e.student_id, 'Done, uploaded.', (h.due_date - pg_temp.hz(e.student_id::text || h.id::text || 'd', 4))::timestamp + interval '17 hours',
       pg_temp.hz(e.student_id::text || h.id::text || 'l', 15) = 0,
       case when h.due_date < '2026-12-12' then round(10 * (0.5 + pg_temp.hz(e.student_id::text || h.id::text || 'm', 50) / 100.0), 0) end,
       case when h.due_date < '2026-12-12' then 'Good effort' end, case when h.due_date < '2026-12-12' then h.created_by end,
       case when h.due_date < '2026-12-12' then (h.due_date + 3)::timestamp end
  from acad.homework h join public.student_enrollment e on e.section_id = h.section_id and e.academic_year_id = h.academic_year_id
 where h.school_id = pg_temp.qa_id() and ((h.due_date < '2026-12-12' and pg_temp.hz(e.student_id::text || h.id::text || 's', 100) < 90) or (h.due_date >= '2026-12-12' and pg_temp.hz(e.student_id::text || h.id::text || 's', 100) < 30))
on conflict (homework_id, student_id) do nothing;
update comms.notification_outbox set processed_at = now(), sent = 0, error = 'qa-fill: seeded data, not sent' where school_id = pg_temp.qa_id() and processed_at is null;

-- absence notices raised by the attendance trigger: parents have already explained most (all but the last two weeks' ones are pending in part)
update acad.absence_notice n set status = 'explained', reason = (array['Fever','Family function','Stomach upset','Out of station','Doctor appointment','Festival travel'])[1 + pg_temp.hz(n.id::text, 6)],
       explained_at = n.on_date::timestamp + interval '1 day', explained_by = (select p.id from public.profile p where p.student_id = n.student_id limit 1)
 where n.school_id = pg_temp.qa_id() and n.status = 'pending' and (n.on_date < '2026-11-28' and pg_temp.hz(n.id::text || 'ex', 100) < 85 or n.on_date >= '2026-11-28' and pg_temp.hz(n.id::text || 'ex', 100) < 30);
