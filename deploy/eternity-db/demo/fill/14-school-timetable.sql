-- DEMO fill 14: the Jaipur school has a weekly timetable (it had none, so "today's lessons" were empty for students, parents and teachers).
-- Periods of the day, then lessons for every section Monday to Saturday from its own teacher allotments: no teacher in two sections at the same
-- period (ten teachers cannot staff 24 sections at once, so the sections with a login - the ones shown in the demo - are filled first and
-- fullest, the others get the lessons that remain). Re-runnable: the weekly timetable is left alone once it exists.
-- Demo database only; the QA school only.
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
  select s.id, (select a.id from public.academic_year a where a.school_id = s.id and a.is_current) ay
    from public.school s where s.slug = 'qa-vps-jaipur';

insert into acad.timetable_period (school_id, period_no, label, start_time, end_time, is_break)
select t.id, p.n, p.l, p.s::time, p.e::time, p.b
  from qa_t t cross join (values (1,'Period 1','08:30','09:15',false),(2,'Period 2','09:15','10:00',false),(3,'Period 3','10:00','10:45',false),
                                 (4,'Lunch','10:45','11:15',true),(5,'Period 4','11:15','12:00',false),(6,'Period 5','12:00','12:45',false),(7,'Period 6','12:45','13:30',false)) p(n,l,s,e,b)
 where not exists (select 1 from acad.timetable_period z where z.school_id = t.id and z.period_no = p.n);

do $$
declare t record; sec record; al record; v_dw int; v_pn int; picked boolean; cnt int;
begin
  select * into t from qa_t;
  if exists (select 1 from acad.timetable_slot where school_id = t.id and academic_year_id = t.ay) then return; end if;
  create temp table _busy (staff_id bigint, dw int, pn int, primary key (staff_id, dw, pn)) on commit drop;
  create temp table _load (section_id bigint, subject_id bigint, n int default 0, primary key (section_id, subject_id)) on commit drop;
  create temp table _day (section_id bigint, dw int, subject_id bigint, primary key (section_id, dw, subject_id)) on commit drop;
  insert into _load (section_id, subject_id)
    select distinct ta.section_id, ta.subject_id from public.teacher_allotment ta where ta.school_id = t.id and ta.academic_year_id = t.ay and ta.subject_id is not null;
  -- sections with a student login first, then the rest
  for sec in
    select s.id, row_number() over (order by (exists (select 1 from public.student_enrollment e join public.profile p on p.student_id = e.student_id
                                                       where e.section_id = s.id and e.academic_year_id = t.ay)) desc, s.id) rn
      from public.section s where s.school_id = t.id order by 2
  loop
    for v_pn in select unnest(array[1,2,3,5,6,7]) loop
      for v_dw in 1..6 loop
        picked := false;
        select a.staff_id, a.subject_id into al
          from public.teacher_allotment a join _load l on l.section_id = a.section_id and l.subject_id = a.subject_id
         where a.section_id = sec.id and a.academic_year_id = t.ay and a.subject_id is not null
           and not exists (select 1 from _busy b where b.staff_id = a.staff_id and b.dw = v_dw and b.pn = v_pn)
           and not exists (select 1 from _day d where d.section_id = a.section_id and d.dw = v_dw and d.subject_id = a.subject_id)
         order by l.n, ((a.subject_id + v_dw + v_pn) % 7), a.subject_id limit 1;
        if found then
          insert into acad.timetable_slot (school_id, academic_year_id, section_id, day_of_week, period_no, subject_id, staff_id, room)
          values (t.id, t.ay, sec.id, v_dw, v_pn, al.subject_id, al.staff_id, 'Room ' || (100 + sec.id % 30));
          insert into _busy values (al.staff_id, v_dw, v_pn);
          insert into _day values (sec.id, v_dw, al.subject_id);
          update _load set n = n + 1 where section_id = sec.id and subject_id = al.subject_id;
        end if;
      end loop;
    end loop;
  end loop;
  select count(*) into cnt from acad.timetable_slot where school_id = t.id;
  raise notice 'school timetable: % lessons', cnt;
end $$;
commit;
