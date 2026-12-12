-- 07 notices (urgent / important labels, a poll with votes), mentors, SWAYAM / NPTEL / MOOC (outside courses, registrations, reported completions),
-- certification courses (institution run, with enrolments, sessions, certificates), course feedback window with anonymous answers.
create temp table _head on commit drop as select (select id from public.staff where school_id = pg_temp.qa_id() and role = 'principal' order by id limit 1) staff_id;

-- ------------------------------------------------------------------ notices
insert into comms.announcement (school_id, title, body, scope, academic_year_id, created_by, published_at, created_at)
select pg_temp.qa_id(), n.t, n.b, 'school', (select id from public.academic_year where school_id = pg_temp.qa_id() and is_current), h.staff_id, n.d::timestamptz, n.d::timestamptz
  from _head h cross join (values
   ('Welcome to the new academic year 2026-27', 'We welcome all students and parents to the new session. Please check the timetable and fee schedule on your dashboard.', '2026-04-06 09:00+05:30'),
   ('Annual Day: rehearsals begin', 'Rehearsals for the Annual Day programme begin next week after class hours. Participants will be informed by their class teachers.', '2026-11-03 10:00+05:30'),
   ('Winter break and reopening dates', 'The campus will remain closed from 25 December to 1 January. Classes resume on 2 January 2027.', '2026-12-05 11:30+05:30'),
   ('Fee reminder: instalment due 20 December', 'The last instalment of this year is due on 20 December. Please pay on or before the due date to avoid a late fee.', '2026-12-08 09:30+05:30'),
   ('Dense fog: change in timings (urgent)', 'Because of dense fog the campus will open at 10:00 am tomorrow. Please travel safely.', '2026-12-11 18:45+05:30'),
   ('Which day suits the parent-teacher meeting?', 'Please vote for the day you can attend the parent-teacher meeting. Voting closes on 15 December.', '2026-12-10 12:00+05:30')) n(t, b, d)
 where not exists (select 1 from comms.announcement a where a.school_id = pg_temp.qa_id() and a.title = n.t);
insert into comms.announcement_extra (announcement_id, school_id, label, allow_reactions, allow_comments, has_poll, poll_multiple, poll_results, poll_closes_at)
select a.id, a.school_id, case when a.title like '%urgent%' then 'urgent' when a.title like 'Fee reminder%' then 'important' end, true, true, a.title like 'Which day%', false, 'after_vote',
       case when a.title like 'Which day%' then '2026-12-15 18:00+05:30'::timestamptz end
  from comms.announcement a where a.school_id = pg_temp.qa_id() and not exists (select 1 from comms.announcement_extra x where x.announcement_id = a.id);
insert into comms.announcement_poll_option (announcement_id, school_id, seq, label)
select a.id, a.school_id, o.s, o.l from comms.announcement a cross join (values (1,'Saturday 19 December'),(2,'Monday 21 December'),(3,'Tuesday 22 December')) o(s, l)
 where a.school_id = pg_temp.qa_id() and a.title like 'Which day%' and not exists (select 1 from comms.announcement_poll_option z where z.announcement_id = a.id);
insert into comms.announcement_vote (option_id, announcement_id, user_id, school_id, voted_at)
select o.id, o.announcement_id, p.id, o.school_id, '2026-12-11 10:00+05:30'::timestamptz + (pg_temp.hz(p.id::text, 1000) || ' minutes')::interval
  from public.profile p join comms.announcement_poll_option o on o.school_id = p.school_id and o.seq = 1 + pg_temp.hz(p.id::text || 'poll', 3)
 where p.school_id = pg_temp.qa_id() and p.student_id is not null and pg_temp.hz(p.id::text || 'v', 100) < 55
on conflict do nothing;

-- ------------------------------------------------------------------ higher education only
create temp table _he on commit drop as select 1 x where (select higher from qa_s);

-- mentors: each teacher mentors about ten students of the same programme
insert into acad.student_mentor (school_id, student_id, staff_id, assigned_by)
select pg_temp.qa_id(), e.student_id, t.id, (select staff_id from _head)
  from public.student_enrollment e join public.academic_year y on y.id = e.academic_year_id and y.is_current
  join lateral (select id from (select id, row_number() over (order by id) rn, count(*) over () n from public.staff where school_id = e.school_id and role = 'subject_teacher') z
                where rn = 1 + (e.student_id % n) limit 1) t on true
 where e.school_id = pg_temp.qa_id() and exists (select 1 from _he)
on conflict (student_id) do nothing;

-- outside courses offered per programme (semester 3, 5), registrations this semester, completions reported earlier
insert into acad.outside_course (school_id, programme_id, semester_no, platform, course_name, provider, course_code, link, credits, active)
select pg_temp.qa_id(), p.id, x.sn, x.pf, x.nm, x.pv, x.cd, x.lk, x.cr, true
  from public.programme p cross join (values
   (3,'SWAYAM','Introduction to Data Analytics','IIT Madras','noc26-da01','https://swayam.gov.in/explorer',3.0),
   (5,'NPTEL','Business Communication and Soft Skills','IIT Kanpur','noc26-hs12','https://nptel.ac.in/courses',2.0),
   (1,'SWAYAM','Environmental Studies','UGC','swayam-evs1','https://swayam.gov.in/explorer',2.0),
   (3,'MOOC','Python for Everybody','University of Michigan (Coursera)','coursera-pyfe','https://www.coursera.org/specializations/python',3.0)) x(sn, pf, nm, pv, cd, lk, cr)
 where p.school_id = pg_temp.qa_id() and exists (select 1 from _he)
   and not exists (select 1 from acad.outside_course z where z.programme_id = p.id and z.course_code = x.cd);
insert into acad.outside_registration (school_id, semester_id, student_id, outside_course_id, platform, course_name, provider, course_code, link, credits, required, status)
select oc.school_id, sem.id, e.student_id, oc.id, oc.platform, oc.course_name, oc.provider, oc.course_code, oc.link, oc.credits, false, 'registered'
  from public.student_enrollment e join public.section sec on sec.id = e.section_id join public.class cl on cl.id = sec.class_id
  join public.academic_year y on y.id = e.academic_year_id and y.is_current join public.semester sem on sem.academic_year_id = y.id and sem.kind = 'odd'
  join acad.outside_course oc on oc.programme_id = cl.programme_id and oc.semester_no <= 2 * cl.year_no - 1 and oc.course_code = (array['noc26-da01','noc26-hs12','coursera-pyfe','swayam-evs1'])[1 + pg_temp.hz(e.student_id::text || 'oc', 4)]
 where e.school_id = pg_temp.qa_id() and exists (select 1 from _he) and pg_temp.hz(e.student_id::text || 'or', 100) < 12
   and not exists (select 1 from acad.outside_registration z where z.student_id = e.student_id and z.semester_id = sem.id and z.outside_course_id = oc.id);
insert into acad.external_credit (school_id, student_id, platform, course_name, provider, course_code, credits, grade, completed_on, status, note, decided_by, decided_at)
select pg_temp.qa_id(), e.student_id, oc.platform, oc.course_name, oc.provider, oc.course_code, oc.credits,
       (array['Elite','Silver','Pass','A'])[1 + pg_temp.hz(e.student_id::text || 'g', 4)], date '2026-05-20' - pg_temp.hz(e.student_id::text || 'cd', 200),
       case when pg_temp.hz(e.student_id::text || 'es', 20) = 0 then 'rejected' when pg_temp.hz(e.student_id::text || 'es', 20) < 3 then 'pending' else 'approved' end,
       'Certificate ' || oc.platform || '-' || (260000 + pg_temp.hz(e.student_id::text || 'cn', 99999)) || ', score ' || (55 + pg_temp.hz(e.student_id::text || 'sc', 44)) || '%',
       (select staff_id from _head), date '2026-06-10'
  from public.student_enrollment e join public.section sec on sec.id = e.section_id join public.class cl on cl.id = sec.class_id
  join public.academic_year y on y.id = e.academic_year_id and y.is_current
  join acad.outside_course oc on oc.programme_id = cl.programme_id and oc.course_code = (array['swayam-evs1','noc26-da01','coursera-pyfe'])[1 + pg_temp.hz(e.student_id::text || 'oe', 3)]
 where e.school_id = pg_temp.qa_id() and exists (select 1 from _he) and cl.year_no >= 2 and pg_temp.hz(e.student_id::text || 'ec', 100) < 18
   and not exists (select 1 from acad.external_credit z where z.student_id = e.student_id and z.course_code = oc.course_code);
update acad.external_credit set decided_by = null, decided_at = null where school_id = pg_temp.qa_id() and status = 'pending';

-- certification courses run by the institution: one finished (certificates issued), one open for the January batch
insert into acad.cert_course (school_id, title, coordinator_id, description, hours, mode, starts_on, ends_on, schedule_note, apply_by, seats, fee, credits, approval, min_attendance, pass_marks, max_marks, cert_text, status, created_by)
select pg_temp.qa_id(), x.t, (select id from public.staff where school_id = pg_temp.qa_id() and role = 'subject_teacher' order by id offset x.o limit 1), x.d, x.h, 'campus', x.s::date, x.e::date, x.sc, x.a::date, 40, x.f::numeric, x.cr, 'coordinator', 75, 40, 100, x.ct, x.st,
       (select staff_id from _head)
  from (values ('Spreadsheet Skills for Professionals', 0, 'Hands-on workshop on spreadsheets, pivot tables and basic dashboards.', 30, '2026-08-03', '2026-09-25', 'Saturdays 10:00 to 13:00', '2026-07-25', 500, 1, 'This is to certify that the student completed the course with the required attendance and marks.', 'closed'),
               ('Communication and Interview Skills', 1, 'Spoken English, group discussion and interview practice for final-year students.', 24, '2027-01-09', '2027-02-27', 'Saturdays 14:00 to 16:00', '2026-12-30', null, 1, 'This is to certify that the student completed the course.', 'open')) x(t, o, d, h, s, e, sc, a, f, cr, ct, st)
 where exists (select 1 from _he) and not exists (select 1 from acad.cert_course z where z.school_id = pg_temp.qa_id() and z.title = x.t);
insert into acad.cert_session (school_id, course_id, on_date, topic, hours)
select c.school_id, c.id, (c.starts_on + 7 * n)::date, 'Session ' || (n + 1), 3.75 from acad.cert_course c cross join generate_series(0, 7) n
 where c.school_id = pg_temp.qa_id() and c.status = 'closed' and not exists (select 1 from acad.cert_session z where z.course_id = c.id);
insert into acad.cert_enrolment (school_id, course_id, student_id, status, result, marks, applied_at, decided_at, decided_by)
select c.school_id, c.id, s.student_id, 'enrolled', case when c.status = 'closed' then case when pg_temp.hz(s.student_id::text || 'cr', 12) = 0 then 'fail' else 'pass' end end,
       case when c.status = 'closed' then 40 + pg_temp.hz(s.student_id::text || 'cm', 55) end, c.apply_by - 8, c.apply_by - 5, c.coordinator_id
  from acad.cert_course c join lateral (select e.student_id from public.student_enrollment e join public.academic_year y on y.id = e.academic_year_id and y.is_current
                                         where e.school_id = c.school_id order by pg_temp.hz(e.student_id::text || c.id::text, 100000) limit case when c.status = 'closed' then 30 else 18 end) s on true
 where c.school_id = pg_temp.qa_id() and not exists (select 1 from acad.cert_enrolment z where z.course_id = c.id and z.student_id = s.student_id);
insert into acad.cert_certificate (school_id, course_id, enrolment_id, student_id, number, verify_token, attendance_pct, marks, issued_at)
select e.school_id, e.course_id, e.id, e.student_id, 'CERT/' || upper(right(q.slug, 8)) || '/2026/' || lpad(e.id::text, 5, '0'), md5('cert' || e.id), 78 + pg_temp.hz(e.id::text, 20), e.marks, c.ends_on + 5
  from acad.cert_enrolment e join acad.cert_course c on c.id = e.course_id cross join qa_s q
 where e.school_id = pg_temp.qa_id() and c.status = 'closed' and e.result = 'pass' and not exists (select 1 from acad.cert_certificate z where z.enrolment_id = e.id);

-- course feedback: five questions, the mid-semester window (closed), anonymous answers per course and teacher
insert into acad.cfb_question (school_id, seq, prompt)
select pg_temp.qa_id(), x.s, x.p from (values (1,'The course content was well organised'),(2,'The teacher explained concepts clearly'),(3,'Classes started and ended on time'),(4,'I was encouraged to ask questions'),(5,'Assessments matched what was taught')) x(s, p)
 where exists (select 1 from _he) and not exists (select 1 from acad.cfb_question z where z.school_id = pg_temp.qa_id() and z.seq = x.s);
insert into acad.cfb_setting (school_id, min_responses, hall_ticket_rule) select pg_temp.qa_id(), 5, false where exists (select 1 from _he) on conflict (school_id) do nothing;
insert into acad.cfb_window (school_id, semester_id, kind, opens_at, closes_at, status, questions, created_by, opened_at, closed_at)
select pg_temp.qa_id(), sem.id, 'mid', '2026-09-14 09:00+05:30', '2026-09-24 18:00+05:30', 'closed',
       (select jsonb_agg(jsonb_build_object('seq', seq, 'prompt', prompt) order by seq) from acad.cfb_question where school_id = pg_temp.qa_id()),
       (select staff_id from _head), '2026-09-14 09:00+05:30', '2026-09-24 18:00+05:30'
  from public.semester sem join public.academic_year y on y.id = sem.academic_year_id and y.is_current
 where sem.school_id = pg_temp.qa_id() and sem.kind = 'odd' and exists (select 1 from _he)
   and not exists (select 1 from acad.cfb_window w where w.semester_id = sem.id and w.kind = 'mid');
insert into acad.cfb_answer (school_id, window_id, course_id, staff_id, department_id, ratings, comment)
select pg_temp.qa_id(), w.id, pc.course_id, ta.staff_id, c.department_id,
       jsonb_build_object('1', 3 + pg_temp.hz(g.n::text || pc.course_id::text || '1', 3), '2', 3 + pg_temp.hz(g.n::text || pc.course_id::text || '2', 3), '3', 3 + pg_temp.hz(g.n::text || pc.course_id::text || '3', 3),
                          '4', 3 + pg_temp.hz(g.n::text || pc.course_id::text || '4', 3), '5', 3 + pg_temp.hz(g.n::text || pc.course_id::text || '5', 3)),
       case when g.n % 5 = 0 then 'Good explanations; more examples would help.' end
  from acad.cfb_window w join (select distinct ta.staff_id, sb.course_id from public.teacher_allotment ta join public.subject sb on sb.id = ta.subject_id where ta.school_id = pg_temp.qa_id()) ta on true
  join acad.programme_course pc on pc.course_id = ta.course_id join acad.course c on c.id = pc.course_id cross join generate_series(1, 12) g(n)
 where w.school_id = pg_temp.qa_id() and w.kind = 'mid' and not exists (select 1 from acad.cfb_answer z where z.window_id = w.id);
update comms.notification_outbox set processed_at = now(), sent = 0, error = 'qa-fill: seeded data, not sent' where school_id = pg_temp.qa_id() and processed_at is null;
