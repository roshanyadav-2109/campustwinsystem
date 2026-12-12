-- 03 higher-ed past results: for every student in year Y>=2 the semesters 1..2Y-2 are registered, examined and published (CIA 40 + ESE 60),
-- about 2 course fails in 100 (backlogs), older fails partly cleared by supplementary attempts, newer fails registered for the supplementary
-- session, and a few revaluation requests. Direct inserts (the publish function needs a signed-in controller); constraints and audit triggers stay on.
create temp table _t on commit drop as
select e.student_id, e.school_id, sec.id section_id, cl.year_no y, cl.programme_id, k,
       sem.id semester_id, sem.ends_on,
       (select s2.id from public.section s2 join public.student_enrollment e2 on e2.section_id = s2.id
         where e2.student_id = e.student_id and e2.academic_year_id = sem.academic_year_id limit 1) past_section
  from public.student_enrollment e
  join public.section sec on sec.id = e.section_id join public.class cl on cl.id = sec.class_id
  join public.academic_year cur on cur.id = e.academic_year_id and cur.is_current
  cross join generate_series(1, 6) k
  join public.academic_year ay on ay.school_id = e.school_id and ay.start_date = make_date(2026 - cl.year_no + ((k + 1) / 2), 4, 1)
  join public.semester sem on sem.academic_year_id = ay.id and sem.kind = case when k % 2 = 1 then 'odd' else 'even' end
 where e.school_id = pg_temp.qa_id() and cl.programme_id is not null and k <= 2 * cl.year_no - 2;

insert into acad.semester_registration (school_id, semester_id, student_id, programme_id, semester_no, section_id, status, registered_at, approved_at)
select t.school_id, t.semester_id, t.student_id, t.programme_id, t.k, t.past_section, 'approved', t.ends_on - 150, t.ends_on - 148 from _t t
on conflict (semester_id, student_id) do nothing;

create temp table _cr on commit drop as
select t.*, pc.id pc_id, pc.course_id, c.credits, c.code,
       -- the student's usual level, then this course
       (55 + pg_temp.hz(t.student_id::text || 'lv', 36)) base,
       (pg_temp.hz(t.student_id::text || c.code || 'f', 1000) < 32) failed
  from _t t join acad.programme_course pc on pc.programme_id = t.programme_id and pc.semester_no = t.k
  join acad.course c on c.id = pc.course_id;

insert into acad.course_registration (school_id, semester_id, student_id, programme_course_id, status, allotted, confirmed_at)
select school_id, semester_id, student_id, pc_id, 'approved', true, ends_on - 148 from _cr
on conflict (semester_id, student_id, programme_course_id) do nothing;

create temp table _res on commit drop as
select r.*,
  case when failed then 22 + pg_temp.hz(r.student_id::text || r.code || 'c', 8) else round((r.base + pg_temp.hz(r.student_id::text || r.code || 'n', 17) - 8)::numeric * 0.4, 0) end cia_raw,
  case when failed then 12 + pg_temp.hz(r.student_id::text || r.code || 'e', 12) else round((r.base + pg_temp.hz(r.student_id::text || r.code || 'm', 17) - 8)::numeric * 0.6, 0) end ese_raw
from _cr r;
update _res set cia_raw = least(cia_raw, 39), ese_raw = least(ese_raw, 59) where not failed;
update _res set cia_raw = greatest(cia_raw, 24), ese_raw = greatest(ese_raw, 25) where not failed;

insert into exam.course_result (school_id, semester_id, student_id, course_id, attempt, credits, cia, cia_max, ese, ese_max, percent, grade, point, passed, published_at, kind, counts)
select r.school_id, r.semester_id, r.student_id, r.course_id, 1, r.credits, r.cia_raw, 40, r.ese_raw, 60, (r.cia_raw + r.ese_raw), g.grade, g.point,
       (g.grade <> 'F' and r.ese_raw >= 24), r.ends_on + 25, 'regular', true
  from _res r join lateral (select grade, point from exam.eval_grade eg where eg.scheme_id = (select eval_scheme_id from public.programme where id = r.programme_id)
                             and eg.min_percent <= (r.cia_raw + r.ese_raw) order by eg.min_percent desc limit 1) g on true
on conflict (semester_id, student_id, course_id, attempt) do nothing;
-- an end-semester score below 40% of the paper is a fail whatever the total
update exam.course_result cr set grade = 'F', point = 0, passed = false
 where cr.school_id = pg_temp.qa_id() and cr.attempt = 1 and cr.ese < 24 and cr.grade <> 'F';

insert into exam.semester_result (school_id, semester_id, student_id, semester_no, credits_registered, credits_earned, sgpa, backlogs, published_at, published_as, verify_token)
select cr.school_id, cr.semester_id, cr.student_id, t.k, sum(cr.credits), coalesce(sum(cr.credits) filter (where cr.passed), 0),
       round(sum(cr.credits * cr.point) / nullif(sum(cr.credits), 0), 2), count(*) filter (where not cr.passed), min(cr.published_at), case when (select exam_mode from public.school where id = cr.school_id) = 'own' then 'Controller of Examinations' else 'Imported from the university' end,
       md5(cr.semester_id::text || ':' || cr.student_id::text)
  from exam.course_result cr join (select distinct student_id, semester_id, k from _t) t on t.student_id = cr.student_id and t.semester_id = cr.semester_id
 where cr.school_id = pg_temp.qa_id() and cr.attempt = 1
 group by cr.school_id, cr.semester_id, cr.student_id, t.k
on conflict (semester_id, student_id) do nothing;

-- supplementary attempts: fails of the older semesters (k <= 2Y-4) are cleared in 6 cases out of 10, on the next regular supplementary date
insert into exam.course_result (school_id, semester_id, student_id, course_id, attempt, credits, cia, cia_max, ese, ese_max, percent, grade, point, passed, published_at, kind, counts)
select cr.school_id, cr.semester_id, cr.student_id, cr.course_id, 2, cr.credits, cr.cia, cr.cia_max, 26 + pg_temp.hz(cr.student_id::text || cr.course_id::text || 's', 12), 60,
       cr.cia + 26 + pg_temp.hz(cr.student_id::text || cr.course_id::text || 's', 12), 'P', 4, true, s.ends_on + 330, 'supplementary', true
  from exam.course_result cr join public.semester s on s.id = cr.semester_id
  join (select distinct student_id, y from _t) t on t.student_id = cr.student_id
 where cr.school_id = pg_temp.qa_id() and cr.attempt = 1 and not cr.passed
   and (select semester_no from exam.semester_result sr where sr.semester_id = cr.semester_id and sr.student_id = cr.student_id) <= 2 * t.y - 4
   and pg_temp.hz(cr.student_id::text || cr.course_id::text || 'sc', 10) < 6
on conflict (semester_id, student_id, course_id, attempt) do nothing;

-- the supplementary session of the current year, and registrations for the newer fails
insert into exam.exam_session (school_id, academic_year_id, name, term, assessment_type_id, kind, for_semester_id, registration_closes, paper_max, self_registration, needs_registration, exam_fee, fee_per_course)
select q.id, ay.id, 'Supplementary Examination, January 2027', 3, t.id, 'supplementary', null, '2027-01-02', 60, true, true, 300, 500
  from qa_s q join public.academic_year ay on ay.school_id = q.id and ay.is_current join exam.assessment_type t on t.school_id = q.id and t.code = 'annual'
 where q.higher on conflict (school_id, academic_year_id, name) do nothing;
insert into exam.supp_registration (school_id, session_id, student_id, course_id, semester_id, attempt, cia, cia_max, ese_max, status)
select cr.school_id, s.id, cr.student_id, cr.course_id, cr.semester_id, 2, cr.cia, cr.cia_max, 60, 'registered'
  from exam.course_result cr
  join exam.exam_session s on s.school_id = cr.school_id and s.kind = 'supplementary' and s.name = 'Supplementary Examination, January 2027'
 where cr.school_id = pg_temp.qa_id() and cr.attempt = 1 and not cr.passed
   and not exists (select 1 from exam.course_result z where z.semester_id = cr.semester_id and z.student_id = cr.student_id and z.course_id = cr.course_id and z.attempt = 2)
   and (select semester_no from exam.semester_result sr where sr.semester_id = cr.semester_id and sr.student_id = cr.student_id) > 2 * (select y from _t where _t.student_id = cr.student_id limit 1) - 4
on conflict (session_id, student_id, course_id) do nothing;

-- revaluation requests on the latest published semester: about 1 in 40 results
insert into exam.reval_request (school_id, result_id, student_id, kind, status, old_ese, new_ese, old_grade, new_grade, note, course_id, semester_id, created_at, decided_at)
select cr.school_id, cr.id, cr.student_id, case pg_temp.hz(cr.id::text || 'k', 3) when 0 then 'retotalling' when 1 then 'photocopy' else 'revaluation' end,
       (array['requested','forwarded','revised','no_change','rejected'])[1 + pg_temp.hz(cr.id::text || 'st', 5)],
       cr.ese, case when pg_temp.hz(cr.id::text || 'st', 5) = 2 then cr.ese + 4 end, cr.grade, case when pg_temp.hz(cr.id::text || 'st', 5) = 2 then 'B' end,
       'Marks look lower than expected in the answer script', cr.course_id, cr.semester_id, cr.published_at + interval '3 days',
       case when pg_temp.hz(cr.id::text || 'st', 5) >= 2 then cr.published_at + interval '12 days' end
  from exam.course_result cr join exam.semester_result sr on sr.semester_id = cr.semester_id and sr.student_id = cr.student_id
 where cr.school_id = pg_temp.qa_id() and cr.attempt = 1 and pg_temp.hz(cr.id::text || 'rv', 40) = 0
   and sr.semester_no = (select max(semester_no) from exam.semester_result x where x.student_id = cr.student_id)
   and not exists (select 1 from exam.reval_request r where r.result_id = cr.id);

select public.refresh_cgpa(array(select distinct student_id from _t));
-- nothing is mailed: whatever the triggers queued for this campus is marked as handled
update comms.notification_outbox set processed_at = now(), sent = 0, error = 'qa-fill: seeded data, not sent' where school_id = pg_temp.qa_id() and processed_at is null;
