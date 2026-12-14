-- DEMO fill 13: things waiting for a decision and a survey to fill. Per focus campus (VNU Jaipur, Udaipur college, Jaipur school): student leave
-- applications (pending for the next days, a few decided), staff leave waiting for the head, and a published student survey that closes in ten
-- days. Dates are relative to today (Indian date). Nothing is sent. Re-runnable: rows are matched by reason / title.
-- Demo database only; QA campuses only.
\set ON_ERROR_STOP on
begin;
set local statement_timeout = 0;
set local lock_timeout = '20s';
do $$ begin
  if to_regclass('sandbox.marker') is null then raise exception 'demo fill: this is not the demo database, refusing'; end if;
  if (select count(*) from public.school where slug in ('qa-vnu-jaipur','qa-vcs-udaipur','qa-vps-jaipur')) <> 3 then
    raise exception 'demo fill: the QA campuses are not all there, refusing'; end if;
end $$;
create temp table qa_t on commit drop as
  select s.id, s.slug, exists (select 1 from public.programme p where p.school_id = s.id) higher,
         (select a.id from public.academic_year a where a.school_id = s.id and a.is_current) ay,
         (select st.id from public.staff st where st.school_id = s.id and st.role = 'principal' order by st.id limit 1) head,
         (select st.id from public.staff st where st.school_id = s.id and st.role = 'office' order by st.id limit 1) office
    from public.school s where s.slug in ('qa-vnu-jaipur','qa-vcs-udaipur','qa-vps-jaipur');
create temp table _today on commit drop as select (now() at time zone 'Asia/Kolkata')::date d;

-- student leave: 8 students per campus, picked in a fixed order
create temp table _lv on commit drop as
select t.id school_id, e.student_id, e.section_id, t.ay, t.head, row_number() over (partition by t.id order by md5(e.student_id::text)) rn
  from qa_t t join public.student_enrollment e on e.school_id = t.id and e.academic_year_id = t.ay and e.status = 'active';
insert into acad.leave_application (school_id, student_id, section_id, academic_year_id, from_date, to_date, reason, status, kind, decided_by, decided_at, decision_note)
select l.school_id, l.student_id, l.section_id, l.ay,
       d.d + x.f, d.d + x.t, x.reason, x.status::leave_status, x.kind,
       case when x.status <> 'pending' then l.head end, case when x.status <> 'pending' then now() - interval '1 day' end, x.note
  from _lv l cross join _today d
  join (values (1, 1, 2, 'Fever and doctor advised rest', 'pending', 'medical', null),
               (2, 1, 1, 'Cousin''s wedding in Jodhpur', 'pending', 'leave', null),
               (3, 2, 4, 'Representing the college in the inter-college debate', 'pending', 'on_duty', null),
               (4, 3, 3, 'Family function out of station', 'pending', 'leave', null),
               (5, 0, 1, 'Dental treatment', 'pending', 'medical', null),
               (6, -9, -8, 'Viral fever', 'approved', 'medical', 'Get well soon. Submit the certificate when you are back.'),
               (7, -5, -5, 'Passport appointment', 'approved', 'leave', 'Approved.'),
               (8, -12, -10, 'Trip with friends', 'rejected', 'leave', 'Examinations are close; please attend classes.')
        ) x(rn, f, t, reason, status, kind, note) on x.rn = l.rn
 where (x.kind <> 'on_duty' or exists (select 1 from qa_t q where q.id = l.school_id and q.higher))
   and not exists (select 1 from acad.leave_application z where z.student_id = l.student_id and z.reason = x.reason);

-- staff leave waiting for the head: three teachers per campus
insert into public.staff_leave (school_id, staff_id, academic_year_id, leave_type_id, from_date, to_date, days, reason, status)
select t.id, st.id, t.ay, (select lt.id from public.staff_leave_type lt where lt.school_id = t.id and lt.name = x.ty),
       d.d + x.f, d.d + x.t, x.t - x.f + 1, x.reason, 'pending'
  from qa_t t cross join _today d
  join lateral (select s2.id, row_number() over (order by s2.id) rn from public.staff s2 where s2.school_id = t.id and s2.role = 'subject_teacher' limit 3) st on true
  join (values (1, 'Casual leave', 6, 7, 'Sister''s wedding'), (2, 'Sick leave', 2, 3, 'Dental surgery and rest'), (3, 'Earned leave', 9, 12, 'Family trip after the examinations')) x(rn, ty, f, t, reason) on x.rn = st.rn
 where not exists (select 1 from public.staff_leave z where z.staff_id = st.id and z.reason = x.reason);

-- a published survey for students
insert into comms.form (school_id, title, description, to_students, to_guardians, to_staff, anonymous, editable, opens_at, closes_at, published, done_message, created_by, academic_year_id)
select t.id, 'Campus experience survey', 'Two minutes: tell us how the semester is going. Your answers help the principal plan the next one.',
       true, false, false, true, false, now() - interval '1 day', now() + interval '10 days', true, 'Thank you. Your answers are in.', t.office, t.ay
  from qa_t t where not exists (select 1 from comms.form f where f.school_id = t.id and f.title = 'Campus experience survey');
insert into comms.form_question (school_id, form_id, seq, kind, prompt, hint, options, config, required)
select f.school_id, f.id, q.seq, q.kind, q.prompt, null, coalesce(q.options::jsonb, '[]'::jsonb), coalesce(q.config::jsonb, '{}'::jsonb), q.required
  from comms.form f join qa_t t on t.id = f.school_id
  cross join (values (1, 'scale', 'How satisfied are you with teaching this semester?', null, '{"min":1,"max":5}', true),
                     (2, 'single', 'How do you usually reach the campus?', '["Walk or cycle","Own vehicle","Bus","Other"]', null, true),
                     (3, 'paragraph', 'What one thing should we improve?', null, null, false)) q(seq, kind, prompt, options, config, required)
 where f.title = 'Campus experience survey'
   and not exists (select 1 from comms.form_question z where z.form_id = f.id and z.seq = q.seq);

update comms.notification_outbox set processed_at = now() where processed_at is null and school_id in (select id from qa_t);
commit;
