-- DEMO fill 10: teaching that makes sense. At Vidyanidhi University Jaipur the CSE faculty were allotted MBA courses (and the other way round),
-- which also gave 36 timetable clashes (one teacher in two sections at the same period). Here every programme is taught by the faculty of its
-- own department; the lectures of one period are taught by different people, so there is no clash. Colleges (Udaipur) get the same department
-- alignment. One extra CSE faculty member joins VNU Jaipur (six CSE sections need six teachers in a period).
-- Re-runnable: the allotment is computed from fixed rules, so a second run changes nothing. Demo database only; QA campuses only.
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
  select id, slug from public.school where slug in ('qa-vnu-jaipur','qa-vcs-udaipur','qa-vps-jaipur');

-- one more CSE faculty member at VNU Jaipur
insert into public.staff (school_id, employee_code, full_name, role, gender, qualification, appointment, joined_on)
select t.id, 'VNUJ-E101', 'Ishaan Mathur', 'subject_teacher', 'male', 'net', 'permanent', date '2025-07-01'
  from qa_t t where t.slug = 'qa-vnu-jaipur'
   and not exists (select 1 from public.staff x where x.school_id = t.id and x.employee_code = 'VNUJ-E101');
insert into public.staff_position (school_id, staff_id, title_id, department_id, starts_on)
select t.id, st.id, (select id from public.position_title where school_id = t.id and name = 'Assistant Professor'),
       (select id from public.department where school_id = t.id and name = 'Computer Science and Engineering'), date '2025-07-01'
  from qa_t t join public.staff st on st.school_id = t.id and st.employee_code = 'VNUJ-E101'
 where not exists (select 1 from public.staff_position p where p.staff_id = st.id);

-- sections of the two higher-ed campuses in a fixed order within their programme; the faculty of each department in a fixed order
create temp table _ay on commit drop as
  select a.school_id, a.id ay from public.academic_year a join qa_t t on t.id = a.school_id where a.is_current and t.slug <> 'qa-vps-jaipur';
create temp table _sec on commit drop as
  select s.id section_id, s.school_id, pr.department_id dept,
         row_number() over (partition by s.school_id, cl.programme_id order by cl.year_no, s.name) - 1 pos
    from public.section s join public.class cl on cl.id = s.class_id join public.programme pr on pr.id = cl.programme_id
   where s.school_id in (select school_id from _ay);
create temp table _pool on commit drop as
  select x.dept, x.staff_id, row_number() over (partition by x.dept order by x.staff_id) - 1 pos, count(*) over (partition by x.dept) n
    from (select distinct sp.department_id dept, st.id staff_id
            from public.staff st join public.staff_position sp on sp.staff_id = st.id and sp.ends_on is null
           where st.school_id in (select school_id from _ay) and st.role = 'subject_teacher' and sp.department_id is not null) x;
do $$ begin
  if exists (select 1 from _sec s where (select n from _pool p where p.dept = s.dept limit 1) < (select count(*) from _sec z where z.school_id = s.school_id and z.dept = s.dept)) then
    raise exception 'demo fill 10: a department has fewer faculty than sections, refusing'; end if;
end $$;

-- who teaches which course of which section now (idx = the course's period, as the timetable has it)
create temp table _map on commit drop as
  select ta.id allot_id, ta.section_id, ta.subject_id, ta.staff_id old_staff, sb.course_id, ay.ay,
         (select min(sl.period_no) from acad.timetable_slot sl where sl.section_id = ta.section_id and sl.subject_id = ta.subject_id and sl.academic_year_id = ay.ay) idx
    from public.teacher_allotment ta join _ay ay on ay.school_id = ta.school_id and ay.ay = ta.academic_year_id
    join public.subject sb on sb.id = ta.subject_id;
alter table _map add column new_staff bigint;
update _map m set new_staff = p.staff_id
  from _sec s, _pool p
 where s.section_id = m.section_id and p.dept = s.dept and p.pos = (s.pos + coalesce(m.idx, 1)) % p.n;
do $$ begin if exists (select 1 from _map where new_staff is null) then raise exception 'demo fill 10: a course has no new teacher'; end if; end $$;

update public.teacher_allotment ta set staff_id = m.new_staff from _map m where ta.id = m.allot_id and ta.staff_id <> m.new_staff;
-- the class teacher (mentor) of a section: the teacher of its first course
update public.teacher_allotment ta set staff_id = f.new_staff
  from (select distinct on (section_id) section_id, new_staff from _map order by section_id, idx, subject_id) f
 where ta.section_id = f.section_id and ta.is_class_teacher and ta.subject_id is null and ta.academic_year_id in (select ay from _ay) and ta.staff_id <> f.new_staff;
update acad.timetable_slot sl set staff_id = m.new_staff from _map m
 where sl.section_id = m.section_id and sl.subject_id = m.subject_id and sl.academic_year_id = m.ay and sl.staff_id is distinct from m.new_staff;
update acad.attendance_record a set marked_by = m.new_staff from _map m
 where a.section_id = m.section_id and a.subject_id = m.subject_id and a.academic_year_id = m.ay and a.marked_by is distinct from m.new_staff;
update exam.assessment x set created_by = m.new_staff from _map m
 where x.section_id = m.section_id and x.subject_id = m.subject_id and x.academic_year_id = m.ay and x.created_by is distinct from m.new_staff;
update acad.homework h set created_by = m.new_staff from _map m
 where h.section_id = m.section_id and h.subject_id = m.subject_id and h.academic_year_id = m.ay and h.created_by is distinct from m.new_staff;
-- course feedback follows the teacher of the student's section
update acad.cfb_due d set staff_id = m.new_staff from _map m
 where d.section_id = m.section_id and d.course_id = m.course_id and d.staff_id is distinct from m.new_staff;
update acad.cfb_answer a set staff_id = m.new_staff from _map m
 where a.course_id = m.course_id and a.staff_id = m.old_staff and m.old_staff <> m.new_staff
   and a.school_id in (select school_id from _ay);
-- mentors (each student's mentor) come from the student's own department
update acad.student_mentor sm set staff_id = p.staff_id
  from public.student_enrollment e join _sec s on s.section_id = e.section_id
  join _pool p on p.dept = s.dept
 where e.student_id = sm.student_id and e.academic_year_id in (select ay from _ay) and e.status = 'active'
   and p.pos = sm.student_id % p.n
   and not exists (select 1 from public.staff_position q where q.staff_id = sm.staff_id and q.department_id = s.dept and q.ends_on is null)
   and sm.school_id in (select school_id from _ay);

-- no teacher in two sections at the same period
do $$ declare n int; begin
  select count(*) into n from (select 1 from acad.timetable_slot where school_id in (select school_id from _ay) and staff_id is not null
                                group by academic_year_id, day_of_week, period_no, staff_id having count(*) > 1) x;
  if n > 0 then raise exception 'demo fill 10: % timetable clashes remain', n; end if;
end $$;
commit;
