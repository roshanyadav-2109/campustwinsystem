-- DEMO fill 11: the next examination is on the timetable. VNU Jaipur and the Udaipur college get an End-Semester Examination (papers a week from
-- today, hall tickets, halls and seats); the school gets a Half-yearly date sheet. Dates are relative to today (Indian date), so a re-seed
-- later still shows an exam "coming". Published, so students, parents and the exam cell see it. Nothing is sent (outbox rows are closed).
-- Re-runnable: papers, rooms, tickets and seats that exist are left alone. Demo database only; QA campuses only.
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
  select s.id, s.slug, exists (select 1 from public.programme p where p.school_id = s.id) higher
    from public.school s where s.slug in ('qa-vnu-jaipur','qa-vcs-udaipur','qa-vps-jaipur');
create temp table _today on commit drop as select (now() at time zone 'Asia/Kolkata')::date d;
-- working days (no Sundays) from eight days ahead
create temp table _wd on commit drop as
  select row_number() over (order by x) - 1 k, x::date d
    from generate_series((select d + 8 from _today), (select d + 40 from _today), '1 day') x where extract(isodow from x) <> 7;

-- the session
insert into exam.exam_session (school_id, academic_year_id, name, term, assessment_type_id, kind, for_semester_id, instructions, withhold_fee_dues, needs_registration, paper_max)
select t.id, a.id,
       case when t.higher then 'End-Semester Examination, December 2026' else 'Half-yearly Examination, December 2026' end,
       1, (select at.id from exam.assessment_type at where at.school_id = t.id and at.code = case when t.higher then 'annual' else 'half_yearly' end),
       'regular',
       case when t.higher then (select sm.id from public.semester sm where sm.academic_year_id = a.id and sm.kind = 'odd' limit 1) end,
       'Reach the hall 30 minutes before the paper. Carry your hall ticket and ID card. Mobile phones are not allowed inside.',
       false, false, case when t.higher then 100 else 80 end
  from qa_t t join public.academic_year a on a.school_id = t.id and a.is_current
 where not exists (select 1 from exam.exam_session x where x.school_id = t.id and x.academic_year_id = a.id and x.kind = 'regular'
                      and x.name = case when t.higher then 'End-Semester Examination, December 2026' else 'Half-yearly Examination, December 2026' end);

create temp table _s on commit drop as
  select s.id session_id, s.school_id, t.higher, s.academic_year_id ay
    from exam.exam_session s join qa_t t on t.id = s.school_id
   where s.name in ('End-Semester Examination, December 2026','Half-yearly Examination, December 2026');

-- the papers: a higher-ed class sits its three courses on alternate working days, a school class one subject a day
insert into exam.exam_paper (school_id, session_id, class_id, subject_id, exam_date, starts_at, ends_at, max_marks, component)
select s.school_id, s.session_id, cs.class_id, cs.subject_id, w.d,
       case when s.higher then time '10:00' else time '09:30' end, case when s.higher then time '13:00' else time '12:00' end,
       case when s.higher then 100 else 80 end, 'Theory'
  from _s s join public.class cl on cl.school_id = s.school_id
  join lateral (select c2.class_id, c2.subject_id, row_number() over (partition by c2.class_id order by sb.name) rn
                  from public.class_subject c2 join public.subject sb on sb.id = c2.subject_id where c2.class_id = cl.id) cs on true
  join _wd w on w.k = case when s.higher then (cs.rn - 1) * 2 else cs.rn - 1 end
 where not exists (select 1 from exam.exam_paper p where p.session_id = s.session_id and p.class_id = cs.class_id and p.subject_id = cs.subject_id and p.component = 'Theory');

-- halls (higher-ed) and hall tickets
insert into exam.exam_room (school_id, name, capacity, sort)
select t.id, h.n, 60, h.o from qa_t t cross join (values ('Exam Hall A',1),('Exam Hall B',2),('Exam Hall C',3),('Exam Hall D',4)) h(n,o)
 where t.higher and not exists (select 1 from exam.exam_room r where r.school_id = t.id and r.name = h.n);

create temp table _stu on commit drop as
  select s.session_id, s.school_id, s.higher, e.student_id, sec.class_id
    from _s s join public.student_enrollment e on e.school_id = s.school_id and e.academic_year_id = s.ay and e.status = 'active'
    join public.section sec on sec.id = e.section_id;
insert into exam.exam_admit_card (school_id, session_id, student_id)
select school_id, session_id, student_id from _stu
on conflict (session_id, student_id) do nothing;

-- seats: every student of a class sitting a paper that day, in order, filling Hall A, then B ...
insert into exam.exam_seat (school_id, session_id, exam_date, starts_at, student_id, room_id, seat_no, seat_label)
select z.school_id, z.session_id, z.exam_date, z.starts_at, z.student_id,
       (select r.id from exam.exam_room r where r.school_id = z.school_id order by r.sort offset ((z.rn - 1) / 60) limit 1),
       ((z.rn - 1) % 60) + 1, 'S' || (((z.rn - 1) % 60) + 1)
  from (select u.school_id, u.session_id, p.exam_date, p.starts_at, u.student_id,
               row_number() over (partition by u.session_id, p.exam_date, p.starts_at order by u.class_id, u.student_id) rn
          from _stu u join exam.exam_paper p on p.session_id = u.session_id and p.class_id = u.class_id
         where u.higher) z
 where (z.rn - 1) / 60 < 4
   and not exists (select 1 from exam.exam_seat x where x.session_id = z.session_id and x.exam_date = z.exam_date and x.starts_at = z.starts_at and x.student_id = z.student_id);

-- publish, and make sure nothing is queued to go out
update exam.exam_session x set published_at = now() from _s s where x.id = s.session_id and x.published_at is null;
update comms.notification_outbox set processed_at = now() where processed_at is null and school_id in (select id from qa_t);
commit;
