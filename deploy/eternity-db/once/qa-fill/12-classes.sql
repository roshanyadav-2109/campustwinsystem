-- 12 schools only: the missing classes I-V and XI-XII with sections A and B, their subjects and teachers, about 30 new students per class
-- (15 per section) with guardians, this year's enrolment and attendance since 1 April. Profiles, last year, marks and fees for them come from
-- re-running 01-profile.sql, 05-school.sql and 06-fees.sql afterwards (all re-runnable). Run order: 12, 01, 05, 06.
do $$ begin if (select higher from qa_s) then raise notice 'higher-ed campus: nothing to do'; end if; end $$;

-- classes (only levels that are missing) and sections
insert into public.class (school_id, name, level, stage)
select pg_temp.qa_id(), x.n, x.l, x.st::public.nep_stage
  from (values ('I',1,'foundational'),('II',2,'foundational'),('III',3,'preparatory'),('IV',4,'preparatory'),('V',5,'preparatory'),('XI',11,'senior'),('XII',12,'senior')) x(n, l, st)
 where not (select higher from qa_s)
   and not exists (select 1 from public.class c where c.school_id = pg_temp.qa_id() and (c.level = x.l or c.name = x.n));
insert into public.section (school_id, class_id, name)
select pg_temp.qa_id(), c.id, s.n from public.class c cross join (values ('A'),('B')) s(n)
 where c.school_id = pg_temp.qa_id() and not (select higher from qa_s) and c.level in (1,2,3,4,5,11,12)
on conflict (class_id, name) do nothing;
-- the same six subjects as the other classes
insert into public.class_subject (school_id, class_id, subject_id)
select pg_temp.qa_id(), c.id, cs.subject_id
  from public.class c cross join (select distinct subject_id from public.class_subject where school_id = pg_temp.qa_id()) cs
 where c.school_id = pg_temp.qa_id() and not (select higher from qa_s) and c.level in (1,2,3,4,5,11,12)
   and not exists (select 1 from public.class_subject z where z.class_id = c.id and z.subject_id = cs.subject_id);

create temp table _cy on commit drop as select id from public.academic_year where school_id = pg_temp.qa_id() and is_current;
-- class teachers for sections without one, then a teacher per subject (the one who already teaches that subject)
insert into public.teacher_allotment (school_id, staff_id, section_id, subject_id, academic_year_id, is_class_teacher)
select pg_temp.qa_id(), t.id, z.section_id, null, (select id from _cy), true
  from (select s.id section_id, row_number() over (order by c.level, s.name) rn
          from public.section s join public.class c on c.id = s.class_id
         where c.school_id = pg_temp.qa_id() and not (select higher from qa_s) and c.level in (1,2,3,4,5,11,12)
           and not exists (select 1 from public.teacher_allotment a where a.section_id = s.id and a.academic_year_id = (select id from _cy) and a.is_class_teacher)) z
  join (select id, row_number() over (order by id) rn, count(*) over () n from public.staff where school_id = pg_temp.qa_id() and role = 'subject_teacher') t
    on t.rn = 1 + ((z.rn - 1) % t.n);
insert into public.teacher_allotment (school_id, staff_id, section_id, subject_id, academic_year_id, is_class_teacher)
select pg_temp.qa_id(), (select min(a.staff_id) from public.teacher_allotment a where a.school_id = pg_temp.qa_id() and a.subject_id = cs.subject_id and a.academic_year_id = (select id from _cy)),
       s.id, cs.subject_id, (select id from _cy), false
  from public.section s join public.class c on c.id = s.class_id join public.class_subject cs on cs.class_id = c.id
 where c.school_id = pg_temp.qa_id() and not (select higher from qa_s) and c.level in (1,2,3,4,5,11,12)
   and not exists (select 1 from public.teacher_allotment a where a.section_id = s.id and a.subject_id = cs.subject_id and a.academic_year_id = (select id from _cy))
   and exists (select 1 from public.teacher_allotment a where a.school_id = pg_temp.qa_id() and a.subject_id = cs.subject_id and a.academic_year_id = (select id from _cy));

-- the new students: 15 per new section
create temp table _ns on commit drop as
select s.id section_id, c.id class_id, c.level, s.name sec, k.k,
       (select split_part(admission_no, '/', 1) from public.student where school_id = pg_temp.qa_id() order by id limit 1) || '/2026/'
         || lpad((1000 + c.level * 40 + case s.name when 'A' then 0 else 20 end + k.k)::text, 4, '0') adm,
       (select split_part(email, '@', 2) from public.student where school_id = pg_temp.qa_id() and email is not null order by id limit 1) dom
  from public.section s join public.class c on c.id = s.class_id cross join generate_series(1, 15) k(k)
 where c.school_id = pg_temp.qa_id() and not (select higher from qa_s) and c.level in (1,2,3,4,5,11,12);
alter table _ns add column gender text, add column fn text, add column ln text;
update _ns set gender = case when pg_temp.hz(adm || 'g', 2) = 0 then 'male' else 'female' end,
  ln = (array['Singhal','Chauhan','Pandey','Mishra','Bhati','Meena','Sharma','Saini','Kumawat','Parihar','Bansal','Goyal','Gupta','Joshi','Rathore','Shekhawat','Agarwal','Jain','Verma','Yadav','Purohit','Khandelwal','Mathur','Soni'])[1 + pg_temp.hz(adm || 'l', 24)];
update _ns set fn = case gender when 'male'
  then (array['Aarav','Vivaan','Reyansh','Ayaan','Krish','Ishaan','Arjun','Rudra','Kabir','Dhruv','Yash','Tanish','Lakshya','Parth','Harsh','Nikhil'])[1 + pg_temp.hz(adm || 'f', 16)]
  else (array['Ananya','Diya','Aadhya','Myra','Kiara','Saanvi','Riya','Pari','Navya','Ishita','Tanvi','Aarohi','Mahi','Nitya','Khushi','Anika'])[1 + pg_temp.hz(adm || 'f', 16)] end;

insert into public.student (school_id, admission_no, full_name, dob, gender, email, status)
select pg_temp.qa_id(), n.adm, n.fn || ' ' || n.ln,
       make_date(2026 - 5 - n.level, 1 + pg_temp.hz(n.adm || 'mo', 12), 1 + pg_temp.hz(n.adm || 'dy', 28)),
       n.gender::public.gender_type, lower(n.fn || '.' || n.ln || right(n.adm, 4)) || '@' || n.dom, 'active'
  from _ns n
on conflict (school_id, admission_no) do nothing;

insert into public.student_enrollment (school_id, student_id, academic_year_id, section_id, roll_no, status)
select pg_temp.qa_id(), st.id, (select id from _cy), n.section_id, n.k, 'active'
  from _ns n join public.student st on st.school_id = pg_temp.qa_id() and st.admission_no = n.adm
on conflict (student_id, academic_year_id) do nothing;

-- a parent for each new student (father or mother, same surname); linked as the primary guardian
do $$
declare r record; v_g bigint;
begin
  for r in select st.id sid, n.adm, n.ln, n.dom, st.full_name
             from _ns n join public.student st on st.school_id = pg_temp.qa_id() and st.admission_no = n.adm
            where not exists (select 1 from public.guardian_student gs where gs.student_id = st.id) order by st.id loop
    insert into public.guardian (school_id, full_name, relation, email, phone)
    values (pg_temp.qa_id(),
            case when pg_temp.hz(r.adm || 'rel', 10) < 7
                 then (array['Rajesh','Mahesh','Suresh','Dinesh','Ramesh','Mukesh','Anil','Sanjay','Vikas','Deepak'])[1 + pg_temp.hz(r.adm || 'pn', 10)]
                 else (array['Sunita','Kavita','Rekha','Anita','Seema','Mamta','Poonam','Usha','Neha','Pooja'])[1 + pg_temp.hz(r.adm || 'pn', 10)] end || ' ' || r.ln,
            case when pg_temp.hz(r.adm || 'rel', 10) < 7 then 'Father' else 'Mother' end,
            'parent.' || lower(r.ln) || right(r.adm, 4) || '@' || r.dom,
            '90000' || lpad((10000 + pg_temp.hz(r.adm || 'ph', 89999))::text, 5, '0'))
    returning id into v_g;
    insert into public.guardian_student (school_id, guardian_id, student_id, is_primary) values (pg_temp.qa_id(), v_g, r.sid, true);
  end loop;
end $$;

-- attendance of the new students on the days the other students were marked
create temp table _cday on commit drop as
select distinct a.on_date d from acad.attendance_record a join _cy y on y.id = a.academic_year_id where a.school_id = pg_temp.qa_id();
insert into acad.attendance_record (school_id, student_id, section_id, academic_year_id, on_date, status, marked_by, source)
select pg_temp.qa_id(), e.student_id, e.section_id, e.academic_year_id, d.d,
       case when r.x < p.pct then 'present'::public.attendance_status when r.x < p.pct + (1 - p.pct) * 0.3 then 'leave'::public.attendance_status
            when r.x > 0.99 then 'late'::public.attendance_status else 'absent'::public.attendance_status end,
       (select ta.staff_id from public.teacher_allotment ta where ta.section_id = e.section_id and ta.is_class_teacher limit 1), 'teacher'
  from public.student_enrollment e join _cy y on y.id = e.academic_year_id
  cross join _cday d
  cross join lateral (select case when pg_temp.hz(e.student_id::text || 'low', 14) = 0 then 0.62 + pg_temp.hz(e.student_id::text || 'lp', 12) / 100.0
                                  else 0.84 + pg_temp.hz(e.student_id::text || 'hp', 15) / 100.0 end pct) p
  cross join lateral (select pg_temp.hz(e.student_id::text || d.d::text, 10000) / 10000.0 x) r
 where e.school_id = pg_temp.qa_id() and e.section_id in (select section_id from _ns) and not exists (select 1 from acad.attendance_record z where z.student_id = e.student_id and z.academic_year_id = e.academic_year_id and z.period is null);

-- nothing is mailed; no marks file is written for test data
update comms.notification_outbox set processed_at = now(), sent = 0, error = 'qa-fill: seeded data, not sent' where school_id = pg_temp.qa_id() and processed_at is null;
delete from app.result_file_due where school_id = pg_temp.qa_id();
