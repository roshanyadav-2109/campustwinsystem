-- 1105: outcomes for each topic, and vision and mission (Digii comparison, rows 30 and 33). Colleges and universities only.
-- Also a fault: saving a syllabus in another order kept the topic ids by position, so "covered" moved to a different topic.
-- A topic now keeps its id by its name; a topic renamed in its place keeps it too.

alter table acad.syllabus_topic add column if not exists outcome text check (char_length(outcome) <= 400);
alter table acad.syllabus_topic add column if not exists co_id bigint references acad.course_outcome(id) on delete set null;
create index if not exists syllabus_topic_co_idx on acad.syllabus_topic (co_id) where co_id is not null;

create or replace function public.save_syllabus(p_subject bigint, p_class bigint, p_units jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); u jsonb; t jsonb; i int := 0; j int; v_unit bigint; n int := 0; v_title text; v_id bigint; v_used bigint[] := '{}'; v_old jsonb; v_names text[];
begin
  if not exists (select 1 from public.subject where id = p_subject and school_id = v_school) then raise exception 'Unknown subject'; end if;
  if not (coalesce(app.is_admin_scope(), false) or exists (select 1 from public.teacher_allotment a join public.section s on s.id = a.section_id
            where a.staff_id = app.my_staff_id() and a.subject_id = p_subject and a.academic_year_id = app.current_year_id() and (p_class is null or s.class_id = p_class))) then
    raise exception 'Only a teacher of this subject (or the office) can change its syllabus';
  end if;
  if jsonb_typeof(p_units) <> 'array' or jsonb_array_length(p_units) > 60 then raise exception 'Up to 60 units'; end if;
  perform 1 from public.subject where id = p_subject for update;
  -- the topics as they are: id, name and place
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'title', lower(x.title), 'u', su.seq, 't', x.seq) order by su.seq, x.seq), '[]') into v_old
    from acad.syllabus_topic x join acad.syllabus_unit su on su.id = x.unit_id where su.subject_id = p_subject and su.class_id is not distinct from p_class;
  select coalesce(array_agg(lower(left(trim(tt #>> '{}'), 200))), '{}') into v_names from jsonb_array_elements(p_units) uu cross join lateral jsonb_array_elements(coalesce(uu -> 'topics', '[]'::jsonb)) tt;
  -- out of the way, so that places can be given again
  update acad.syllabus_topic x set seq = -x.id::int where x.id in (select (o ->> 'id')::bigint from jsonb_array_elements(v_old) o);
  for u in select * from jsonb_array_elements(p_units) loop
    i := i + 1;
    if coalesce(trim(u ->> 'title'), '') = '' then raise exception 'Each unit needs a title'; end if;
    insert into acad.syllabus_unit (school_id, subject_id, class_id, seq, title) values (v_school, p_subject, p_class, i, left(trim(u ->> 'title'), 160))
    on conflict (subject_id, coalesce(class_id, 0), seq) do update set title = excluded.title returning id into v_unit;
    j := 0;
    for t in select * from jsonb_array_elements(coalesce(u -> 'topics', '[]'::jsonb)) loop
      v_title := left(trim(t #>> '{}'), 200);
      if coalesce(v_title, '') = '' then continue; end if;
      j := j + 1; n := n + 1;
      if j > 80 then raise exception 'Up to 80 topics in a unit'; end if;
      -- the same name first (nearest place), else the topic that stood here and whose name is gone (renamed)
      select (o ->> 'id')::bigint into v_id from jsonb_array_elements(v_old) o
       where not ((o ->> 'id')::bigint = any(v_used)) and (o ->> 'title' = lower(v_title)
          or ((o ->> 'u')::int = i and (o ->> 't')::int = j and not (o ->> 'title' = any(v_names))))
       order by (o ->> 'title' = lower(v_title)) desc, abs((o ->> 'u')::int - i), abs((o ->> 't')::int - j) limit 1;
      if v_id is null then
        insert into acad.syllabus_topic (school_id, unit_id, seq, title) values (v_school, v_unit, j, v_title);
      else
        update acad.syllabus_topic set unit_id = v_unit, seq = j, title = v_title where id = v_id; v_used := v_used || v_id;
      end if;
    end loop;
  end loop;
  delete from acad.syllabus_topic x where x.id in (select (o ->> 'id')::bigint from jsonb_array_elements(v_old) o) and not (x.id = any(v_used));
  delete from acad.syllabus_unit where subject_id = p_subject and class_id is not distinct from p_class and seq > i;
  return n;
end $$;

/* what a student can do after one topic, and the course outcome it serves. Empty text and no outcome clears it */
create or replace function public.save_topic_outcome(p_topic bigint, p_outcome text, p_co bigint default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); s record; v_text text := nullif(btrim(coalesce(p_outcome, '')), '');
begin
  if not coalesce(app.not_device(), false) then raise exception 'Not from this device'; end if;
  if not coalesce(public.is_higher_ed(v_school), false) then raise exception 'Topic outcomes are for colleges and universities'; end if;
  select u.subject_id, u.class_id, sb.course_id into s from acad.syllabus_topic t join acad.syllabus_unit u on u.id = t.unit_id join public.subject sb on sb.id = u.subject_id
   where t.id = p_topic and t.school_id = v_school;
  if s.subject_id is null then raise exception 'Unknown topic'; end if;
  if not (coalesce(app.is_admin_scope(), false) or exists (select 1 from public.teacher_allotment a join public.section x on x.id = a.section_id
            where a.staff_id = app.my_staff_id() and a.subject_id = s.subject_id and a.academic_year_id = app.current_year_id() and (s.class_id is null or x.class_id = s.class_id))) then
    raise exception 'Only a teacher of this course can write its topic outcomes';
  end if;
  if char_length(v_text) > 400 then raise exception 'Keep the outcome under 400 letters'; end if;
  if p_co is not null and not exists (select 1 from acad.course_outcome co where co.id = p_co and co.course_id = s.course_id and co.school_id = v_school) then raise exception 'That outcome is of another course'; end if;
  update acad.syllabus_topic set outcome = v_text, co_id = p_co where id = p_topic;
end $$;

/* the outcomes of a class's topics, for whoever sees its lessons */
create or replace function public.topic_outcomes(p_section bigint, p_subject bigint)
returns table (topic_id bigint, outcome text, co_id bigint, co_code text)
language sql stable security definer set search_path = '' as $$
  select t.id, t.outcome, t.co_id, co.code from acad.syllabus_unit u join acad.syllabus_topic t on t.unit_id = u.id left join acad.course_outcome co on co.id = t.co_id
   where u.subject_id = p_subject and u.school_id = public.current_school_id() and (t.outcome is not null or t.co_id is not null)
     and (u.class_id is null or u.class_id = (select s.class_id from public.section s where s.id = p_section))
     and (app.can_see_lessons(p_section, p_subject) or app.can_see_lessons(null, p_subject));
$$;

-- vision and mission: one for the institution (department empty) and one for each department
create table if not exists acad.vision_mission (
  id bigint generated always as identity primary key,
  school_id bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  department_id bigint references public.department(id) on delete cascade,
  vision text not null check (char_length(btrim(vision)) between 3 and 1500),
  mission text not null check (char_length(btrim(mission)) between 3 and 3000), -- one statement on each line
  updated_by bigint references public.staff(id) on delete set null,
  updated_at timestamptz not null default now()
);
create unique index if not exists vision_mission_one on acad.vision_mission (school_id, coalesce(department_id, 0));
create index if not exists vision_mission_dept_idx on acad.vision_mission (department_id);
alter table acad.vision_mission enable row level security;
revoke all on acad.vision_mission from public, anon, authenticated;
grant select on acad.vision_mission to authenticated;
grant all on acad.vision_mission to service_role;
create policy tenant_isolation on acad.vision_mission as restrictive for all using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()));
create policy device_block on acad.vision_mission as restrictive for all using ((select app.not_device())) with check ((select app.not_device()));
-- meant to be known by everyone here: students, parents and staff
create policy vm_read on acad.vision_mission for select using (true);

/* the institution's: whoever does accreditation or heads it. A department's: they, or the head of that department */
create or replace function public.can_write_vision(p_department bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(app.not_device(), false) and coalesce(public.is_higher_ed(public.current_school_id()), false) and (coalesce(app.does_accreditation(), false)
    or (p_department is not null and exists (select 1 from public.staff_position p join public.position_title t on t.id = p.title_id
          where p.staff_id = app.my_staff_id() and p.school_id = public.current_school_id() and p.department_id = p_department and t.access_type = 'dept_head'
            and p.starts_on <= (now() at time zone 'Asia/Kolkata')::date and (p.ends_on is null or p.ends_on >= (now() at time zone 'Asia/Kolkata')::date))));
$$;
create or replace function public.save_vision(p_department bigint, p_vision text, p_mission text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v text := nullif(btrim(coalesce(p_vision, '')), ''); m text := nullif(btrim(coalesce(p_mission, '')), '');
begin
  if not public.can_write_vision(p_department) then raise exception 'The IQAC or the head writes this, and a Head of Department for their own department'; end if;
  if p_department is not null and not exists (select 1 from public.department d where d.id = p_department and d.school_id = v_school) then raise exception 'Unknown department'; end if;
  if v is null or m is null then raise exception 'Write both the vision and the mission'; end if;
  if char_length(v) < 3 or char_length(m) < 3 or char_length(v) > 1500 or char_length(m) > 3000 then raise exception 'The vision can have 1,500 letters and the mission 3,000'; end if;
  insert into acad.vision_mission (school_id, department_id, vision, mission, updated_by) values (v_school, p_department, v, m, app.my_staff_id())
  on conflict (school_id, coalesce(department_id, 0)) do update set vision = excluded.vision, mission = excluded.mission, updated_by = excluded.updated_by, updated_at = now();
  perform app.grad_audit(v_school, 'changed', 'Vision and mission', coalesce(p_department, 0), coalesce((select name from public.department where id = p_department), 'Institution'), array['vision', 'mission']);
end $$;

revoke all on function public.save_topic_outcome(bigint, text, bigint), public.topic_outcomes(bigint, bigint), public.can_write_vision(bigint), public.save_vision(bigint, text, text) from public, anon;
grant execute on function public.save_topic_outcome(bigint, text, bigint), public.topic_outcomes(bigint, bigint), public.can_write_vision(bigint), public.save_vision(bigint, text, text) to authenticated;
