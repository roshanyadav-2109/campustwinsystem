-- 04 higher-ed current semester (odd, 2026-27): registration, timetable, lecture-wise attendance (70-95 %, about 1 in 8 students below 75 %),
-- two internal tests per course with marks, assignments with submissions, condonation cases.
create temp table _cur on commit drop as
select e.student_id, e.school_id, e.section_id, e.academic_year_id ay, cl.programme_id, cl.year_no, sem.id semester_id, sem.starts_on
  from public.student_enrollment e join public.section sec on sec.id = e.section_id join public.class cl on cl.id = sec.class_id
  join public.academic_year a on a.id = e.academic_year_id and a.is_current
  join public.semester sem on sem.academic_year_id = a.id and sem.kind = 'odd'
 where e.school_id = pg_temp.qa_id() and cl.programme_id is not null and e.status = 'active';

update acad.semester_registration sr set status = 'approved', registered_at = coalesce(sr.registered_at, c.starts_on + 3), approved_at = coalesce(sr.approved_at, c.starts_on + 5)
  from _cur c where sr.semester_id = c.semester_id and sr.student_id = c.student_id and sr.status = 'open';
insert into acad.semester_registration (school_id, semester_id, student_id, programme_id, semester_no, section_id, status, registered_at, approved_at)
select school_id, semester_id, student_id, programme_id, 2 * year_no - 1, section_id, 'approved', starts_on + 3, starts_on + 5 from _cur
on conflict (semester_id, student_id) do nothing;
insert into acad.course_registration (school_id, semester_id, student_id, programme_course_id, status, allotted, confirmed_at)
select c.school_id, c.semester_id, c.student_id, pc.id, 'approved', true, c.starts_on + 5
  from _cur c join acad.programme_course pc on pc.programme_id = c.programme_id and pc.semester_no = 2 * c.year_no - 1
on conflict (semester_id, student_id, programme_course_id) do nothing;

-- periods of the day
insert into acad.timetable_period (school_id, period_no, label, start_time, end_time, is_break)
select pg_temp.qa_id(), t.p, case when t.p = 4 then 'Lunch' else 'Period ' || t.p end, t.s::time, t.e::time, t.p = 4
  from (values (1,'09:00','09:55'),(2,'10:00','10:55'),(3,'11:00','11:55'),(4,'12:00','12:45'),(5,'12:50','13:45'),(6,'13:50','14:45')) t(p,s,e)
 where (select higher from qa_s) and not exists (select 1 from acad.timetable_period z where z.school_id = pg_temp.qa_id() and z.period_no = t.p);

-- what every section studies this semester: course index 1..3 (= its period), subject, teacher, meeting days
create temp table _sl on commit drop as
select s.id section_id, cl.year_no, ay.id ay, sb.id subject_id, c.kind, c.code, pc.course_id,
       row_number() over (partition by s.id order by c.code) idx,
       (select ta.staff_id from public.teacher_allotment ta where ta.section_id = s.id and ta.subject_id = sb.id and ta.academic_year_id = ay.id limit 1) staff_id
  from public.section s join public.class cl on cl.id = s.class_id join public.academic_year ay on ay.school_id = s.school_id and ay.is_current
  join acad.programme_course pc on pc.programme_id = cl.programme_id and pc.semester_no = 2 * cl.year_no - 1
  join acad.course c on c.id = pc.course_id join public.subject sb on sb.course_id = c.id
 where s.school_id = pg_temp.qa_id();
create temp table _dow on commit drop as
select * from (values (1,1),(1,3),(1,5),(2,2),(2,4),(2,6),(3,1),(3,4),(3,6)) v(idx, dow);

insert into acad.timetable_slot (school_id, academic_year_id, section_id, day_of_week, period_no, subject_id, staff_id, room)
select pg_temp.qa_id(), l.ay, l.section_id, d.dow, l.idx, l.subject_id, l.staff_id, 'Room ' || (100 + l.section_id % 20)
  from _sl l join _dow d on d.idx = l.idx
on conflict (academic_year_id, section_id, day_of_week, period_no) do nothing;

-- lecture-wise attendance, 15 July to 11 December
insert into acad.attendance_record (school_id, student_id, section_id, academic_year_id, on_date, period, subject_id, status, marked_by, source, component)
select pg_temp.qa_id(), c.student_id, c.section_id, c.ay, dd::date, l.idx, l.subject_id,
       case when r.x < p.pct then 'present'::public.attendance_status
            when r.x < p.pct + (1 - p.pct) * 0.25 then 'leave'::public.attendance_status
            when r.x > 0.985 then 'late'::public.attendance_status
            else 'absent'::public.attendance_status end,
       l.staff_id, 'teacher', case when l.kind = 'lab' then 'practical' else 'theory' end
  from _cur c join _sl l on l.section_id = c.section_id
  join _dow d on d.idx = l.idx
  cross join generate_series('2026-07-15'::date, '2026-12-11'::date, '1 day') dd
  cross join lateral (select case when pg_temp.hz(c.student_id::text || 'low', 8) = 0 then 0.55 + pg_temp.hz(c.student_id::text || 'lp', 17) / 100.0
                                  else 0.76 + pg_temp.hz(c.student_id::text || 'hp', 20) / 100.0 end pct) p
  cross join lateral (select pg_temp.hz(c.student_id::text || l.idx::text || dd::text, 10000) / 10000.0 x) r
 where extract(isodow from dd)::int = d.dow
   and dd::date not in ('2026-08-15','2026-10-02','2026-10-20','2026-11-08','2026-11-09','2026-11-10','2026-11-11','2026-11-12')
on conflict (student_id, on_date, period) do nothing;

-- condonation: some of those short of 75 % in a subject, with a reason
insert into acad.attendance_condonation (school_id, semester_id, student_id, subject_id, reason, approved_by)
select pg_temp.qa_id(), c.semester_id, a.student_id, a.subject_id,
       (array['Medical certificate submitted','Represented the college in a sports meet','Family bereavement','Hospitalised for two weeks'])[1 + pg_temp.hz(a.student_id::text || 'cd', 4)],
       (select id from public.staff where school_id = pg_temp.qa_id() and role = 'principal' limit 1)
  from (select student_id, subject_id, count(*) filter (where status = 'present') * 100.0 / count(*) pct
          from acad.attendance_record where school_id = pg_temp.qa_id() and on_date >= '2026-07-15' group by 1, 2) a
  join _cur c on c.student_id = a.student_id
 where a.pct < 75 and pg_temp.hz(a.student_id::text || a.subject_id::text || 'cc', 3) = 0
   and not exists (select 1 from acad.attendance_condonation z where z.student_id = a.student_id and z.subject_id = a.subject_id and z.semester_id = c.semester_id);

-- internal tests: Test 1 (20 marks, 10 Sept) and Mid-semester (40 marks, 14 Oct), published
insert into exam.assessment (school_id, assessment_type_id, subject_id, section_id, academic_year_id, term, name, assessed_on, max_marks, created_by, is_published, published_at, approval)
select pg_temp.qa_id(), t.id, l.subject_id, l.section_id, l.ay, 1, x.nm, x.d::date, x.mx, l.staff_id, false, null, 'draft'
  from _sl l cross join (values ('periodic_test','Internal Test 1','2026-09-10',20),('half_yearly','Mid-Semester Examination','2026-10-14',40)) x(code,nm,d,mx)
  join exam.assessment_type t on t.school_id = pg_temp.qa_id() and t.code = x.code
 where not exists (select 1 from exam.assessment a where a.section_id = l.section_id and a.subject_id = l.subject_id and a.academic_year_id = l.ay and a.name = x.nm);
insert into exam.mark (school_id, assessment_id, student_id, marks_obtained, is_absent, entered_by)
select pg_temp.qa_id(), a.id, c.student_id,
       case when pg_temp.hz(c.student_id::text || a.id::text || 'ab', 60) = 0 then null
            else round(a.max_marks * least(0.98, greatest(0.25, (55 + pg_temp.hz(c.student_id::text || 'lv', 36) + pg_temp.hz(c.student_id::text || a.id::text, 17) - 8) / 100.0)), 0) end,
       pg_temp.hz(c.student_id::text || a.id::text || 'ab', 60) = 0, a.created_by
  from exam.assessment a join _cur c on c.section_id = a.section_id and c.ay = a.academic_year_id
 where a.school_id = pg_temp.qa_id() and a.term = 1 and a.name in ('Internal Test 1','Mid-Semester Examination')
on conflict (assessment_id, student_id) do nothing;
update exam.assessment a set is_published = true, published_at = a.assessed_on + 6
 where a.school_id = pg_temp.qa_id() and not a.is_published and a.name in ('Internal Test 1','Mid-Semester Examination');

-- assignments: two past (checked and marked), one open
insert into acad.homework (school_id, academic_year_id, section_id, subject_id, title, instructions, due_date, max_marks, created_by, created_at)
select pg_temp.qa_id(), l.ay, l.section_id, l.subject_id, x.t || ' - ' || l.code, x.ins, x.d::date, 10, coalesce(l.staff_id, (select min(id) from public.staff where school_id = pg_temp.qa_id() and role = 'subject_teacher')), x.d::date - 14
  from _sl l cross join (values ('Assignment 1','Solve the problems from the unit just taught and submit a short note.','2026-09-30'),
                                ('Assignment 2','Case study write-up, about 500 words.','2026-11-20'),
                                ('Assignment 3','Prepare the unit summary for the next class.','2026-12-20')) x(t, ins, d)
 where not exists (select 1 from acad.homework h where h.section_id = l.section_id and h.subject_id = l.subject_id and h.title = x.t || ' - ' || l.code);
insert into acad.homework_submission (school_id, homework_id, student_id, note, submitted_at, is_late, marks, remark, checked_by, checked_at)
select pg_temp.qa_id(), h.id, c.student_id, 'Submitted as discussed in class.',
       (h.due_date - (pg_temp.hz(c.student_id::text || h.id::text || 'd', 5)))::timestamp + interval '15 hours' + (case when pg_temp.hz(c.student_id::text || h.id::text || 'l', 12) = 0 then interval '2 days' else interval '0' end),
       pg_temp.hz(c.student_id::text || h.id::text || 'l', 12) = 0,
       case when h.due_date < '2026-12-12' then round(10 * (0.5 + pg_temp.hz(c.student_id::text || h.id::text || 'm', 50) / 100.0), 0) end,
       case when h.due_date < '2026-12-12' then 'Checked' end,
       case when h.due_date < '2026-12-12' then h.created_by end,
       case when h.due_date < '2026-12-12' then (h.due_date + 5)::timestamp end
  from acad.homework h join _cur c on c.section_id = h.section_id and c.ay = h.academic_year_id
 where h.school_id = pg_temp.qa_id() and h.title like 'Assignment %'
   and ((h.due_date < '2026-12-12' and pg_temp.hz(c.student_id::text || h.id::text || 's', 100) < 88) or (h.due_date >= '2026-12-12' and pg_temp.hz(c.student_id::text || h.id::text || 's', 100) < 25))
on conflict (homework_id, student_id) do nothing;

update comms.notification_outbox set processed_at = now(), sent = 0, error = 'qa-fill: seeded data, not sent' where school_id = pg_temp.qa_id() and processed_at is null;
