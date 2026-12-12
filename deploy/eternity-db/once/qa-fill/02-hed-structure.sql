-- 02 higher-ed structure (colleges and university campuses only): assessment types, evaluation scheme (CIA 40 + ESE 60, UGC 10-point),
-- past academic years and semesters, courses for the even semesters, subjects for every course (+ class links, teachers), past enrolments.
do $$ begin if not (select higher from qa_s) then raise notice 'school campus: nothing to do'; end if; end $$;

insert into exam.assessment_type (school_id, code, name, is_numeric, weightage)
select q.id, x.c, x.n, true, x.w from qa_s q, (values ('periodic_test','Internal test',20),('half_yearly','Mid-semester exam',20),('annual','End-semester exam',60)) x(c,n,w)
 where q.higher on conflict (school_id, code) do nothing;

insert into exam.eval_scheme (school_id, name, ese_min_percent, pass_percent, fail_counts_in_gpa)
select q.id, 'Standard (CIA 40 + ESE 60)', 40, 40, true from qa_s q where q.higher on conflict (school_id, name) do nothing;
insert into exam.eval_component (school_id, scheme_id, part, name, assessment_type_id, rule, weight)
select q.id, es.id, x.part, x.nm, t.id, x.rule, x.w
  from qa_s q join exam.eval_scheme es on es.school_id = q.id and es.name = 'Standard (CIA 40 + ESE 60)'
  cross join (values ('cia','Internal tests','periodic_test','average',20),('cia','Mid-semester exam','half_yearly','sum',20),('ese','End-semester exam','annual','sum',60)) x(part,nm,code,rule,w)
  join exam.assessment_type t on t.school_id = q.id and t.code = x.code
 where q.higher and not exists (select 1 from exam.eval_component c where c.scheme_id = es.id);
insert into exam.eval_grade (school_id, scheme_id, min_percent, grade, point)
select q.id, es.id, g.m, g.g, g.p from qa_s q join exam.eval_scheme es on es.school_id = q.id and es.name = 'Standard (CIA 40 + ESE 60)'
  cross join (values (90,'O',10),(80,'A+',9),(70,'A',8),(60,'B+',7),(50,'B',6),(45,'C',5),(40,'P',4),(0,'F',0)) g(m,g,p)
 where q.higher and not exists (select 1 from exam.eval_grade c where c.scheme_id = es.id);
update public.programme p set eval_scheme_id = (select id from exam.eval_scheme where school_id = p.school_id and name = 'Standard (CIA 40 + ESE 60)')
 where p.school_id = pg_temp.qa_id() and p.eval_scheme_id is null;

-- past academic years (3) and their odd / even semesters; the existing 2026-27 odd semester stays the current one
insert into public.academic_year (school_id, name, start_date, end_date, is_current)
select q.id, (y || '-' || right((y + 1)::text, 2)), make_date(y, 4, 1), make_date(y + 1, 3, 31), false
  from qa_s q cross join generate_series(2023, 2025) y where q.higher on conflict (school_id, name) do nothing;
insert into public.semester (school_id, academic_year_id, kind, starts_on, ends_on, is_current)
select q.id, ay.id, k.kind, case k.kind when 'odd' then make_date(extract(year from ay.start_date)::int, 7, 15) else make_date(extract(year from ay.start_date)::int + 1, 1, 5) end,
       case k.kind when 'odd' then make_date(extract(year from ay.start_date)::int, 12, 20) else make_date(extract(year from ay.start_date)::int + 1, 5, 25) end, false
  from qa_s q join public.academic_year ay on ay.school_id = q.id and not ay.is_current and ay.start_date < '2026-04-01'
  cross join (values ('odd'),('even')) k(kind)
 where q.higher on conflict (academic_year_id, kind) do nothing;
-- the even semester of the current year (starts January)
insert into public.semester (school_id, academic_year_id, kind, starts_on, ends_on, is_current)
select q.id, ay.id, 'even', '2027-01-05', '2027-05-25', false from qa_s q join public.academic_year ay on ay.school_id = q.id and ay.is_current where q.higher
 on conflict (academic_year_id, kind) do nothing;

-- courses for the semesters that have none yet (2, 4, 6, 8): one core (4 credits), one lab (2), one communication (2)
insert into acad.course (school_id, department_id, code, name, kind, lecture, tutorial, practical, credits)
select q.id, p.department_id, p.code || (sn * 100 + k.n)::text,
       case k.n when 1 then initcap(d.name) || ' Core ' else case k.n when 2 then 'Laboratory ' else 'Professional Communication ' end end || (array['I','II','III','IV','V','VI','VII','VIII'])[sn],
       k.kind, k.l, k.t, k.pr, k.cr
  from qa_s q join public.programme p on p.school_id = q.id join public.department d on d.id = p.department_id
  cross join generate_series(1, 8) sn
  cross join (values (1,'core',3,1,0,4),(2,'lab',0,0,4,2),(3,'aec',2,0,0,2)) k(n,kind,l,t,pr,cr)
 where q.higher and sn <= p.semesters
   and not exists (select 1 from acad.programme_course pc where pc.programme_id = p.id and pc.semester_no = sn)
on conflict do nothing;
insert into acad.programme_course (school_id, programme_id, course_id, semester_no)
select q.id, p.id, c.id, sn
  from qa_s q join public.programme p on p.school_id = q.id cross join generate_series(1, 8) sn
  join acad.course c on c.school_id = q.id and c.code ~ ('^' || p.code || (sn * 100 + 1)::text || '$|^' || p.code || (sn * 100 + 2)::text || '$|^' || p.code || (sn * 100 + 3)::text || '$')
 where q.higher and sn <= p.semesters
   and not exists (select 1 from acad.programme_course x where x.programme_id = p.id and x.course_id = c.id);

-- one subject per course (the unit attendance, tests and homework hang on) and its class link
insert into public.subject (school_id, name, code, course_id, components)
select c.school_id, c.name, c.code, c.id, case when c.kind = 'lab' then array['practical'] when c.kind = 'core' then array['theory','tutorial'] else array['theory'] end
  from acad.course c where c.school_id = pg_temp.qa_id()
on conflict (school_id, code) do nothing;
insert into public.class_subject (class_id, subject_id, school_id)
select distinct cl.id, sb.id, cl.school_id
  from public.class cl join acad.programme_course pc on pc.programme_id = cl.programme_id and pc.semester_no = 2 * cl.year_no - 1
  join public.subject sb on sb.course_id = pc.course_id
 where cl.school_id = pg_temp.qa_id()
   and not exists (select 1 from public.class_subject x where x.class_id = cl.id and x.subject_id = sb.id);

-- teachers: every section's current-semester subjects are taught by the campus's subject teachers in turn
insert into public.teacher_allotment (school_id, staff_id, section_id, subject_id, academic_year_id, is_class_teacher, component)
select s.school_id, t.id, s.id, sb.id, ay.id, false, 'theory'
  from public.section s join public.class cl on cl.id = s.class_id
  join public.academic_year ay on ay.school_id = s.school_id and ay.is_current
  join acad.programme_course pc on pc.programme_id = cl.programme_id and pc.semester_no = 2 * cl.year_no - 1
  join public.subject sb on sb.course_id = pc.course_id
  join lateral (select id from (select id, row_number() over (order by id) rn, count(*) over () n from public.staff where school_id = s.school_id and role = 'subject_teacher') z
                where rn = 1 + (s.id + sb.id) % n limit 1) t on true
 where s.school_id = pg_temp.qa_id()
   and not exists (select 1 from public.teacher_allotment x where x.section_id = s.id and x.subject_id = sb.id and x.academic_year_id = ay.id);

-- past enrolments: a student now in year Y was in year Y-1, Y-2 ... in earlier years, in the same section letter
insert into public.student_enrollment (school_id, student_id, academic_year_id, section_id, roll_no, status)
select e.school_id, e.student_id, ay.id, sec2.id, e.roll_no, 'promoted'
  from public.student_enrollment e
  join public.section sec on sec.id = e.section_id join public.class cl on cl.id = sec.class_id
  join public.academic_year cur on cur.id = e.academic_year_id and cur.is_current
  cross join generate_series(1, 3) back
  join public.academic_year ay on ay.school_id = e.school_id and ay.start_date = make_date(2026 - back, 4, 1)
  join public.class cl2 on cl2.programme_id = cl.programme_id and cl2.year_no = cl.year_no - back
  join lateral (select id from public.section where class_id = cl2.id order by (name = sec.name) desc, id limit 1) sec2 on true
 where e.school_id = pg_temp.qa_id() and cl.year_no - back >= 1
on conflict (student_id, academic_year_id) do nothing;
