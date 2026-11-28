-- After review of 0205: the examinations department locks a subject's rule explicitly (also at the default); only a
-- whole-course teacher (not a part or batch teacher) may set it, and who set it is kept; a part-only shortage shows the
-- part and its figure; course and part figures use the same shortage rule as hall tickets (short_items, with condoned
-- courses shown as relaxed); the relaxation floor looks at the short part; short_items reads each student's lectures
-- once; changing a subject's parts drops the minimums of parts it no longer has.
begin;

alter table public.subject add column if not exists rule_set_by bigint references public.staff(id) on delete set null,
  add column if not exists rule_set_at timestamptz;
create index if not exists idx_fk_subject_rule_set_by on public.subject (rule_set_by) where rule_set_by is not null;

drop function if exists app.short_items(bigint, bigint[]);
create function app.short_items(p_semester bigint, p_students bigint[], p_condoned boolean default false)
returns table (student_id bigint, subject_id bigint, part text, pct numeric, needs numeric, label text)
language sql stable security definer set search_path = '' as $$
  with s as (
    select sm.id, sm.school_id, sm.starts_on, sc.attendance_minimum smin,
           coalesce(case when sc.attendance_lock_mode in ('cutoff', 'both') then sm.attendance_cutoff end, sm.ends_on) v_end
    from public.semester sm join public.school sc on sc.id = sm.school_id where sm.id = p_semester),
  rec as (
    select a.student_id, a.subject_id, coalesce(a.component, case when sb.components = '{practical}' then 'practical' else 'theory' end) part,
           a.status in ('present', 'late') here, sb.parts_count = 'separately' and cardinality(sb.components) > 1 sep
    from s cross join unnest(p_students) u(sid)
    join public.attendance_record a on a.student_id = u.sid and a.school_id = s.school_id and a.on_date between s.starts_on and s.v_end
    join public.subject sb on sb.id = a.subject_id
    where a.period is not null and a.subject_id is not null),
  agg as (
    select r.student_id, r.subject_id, case when grouping(r.part) = 0 then r.part end part, bool_or(r.sep) sep,
           100.0 * count(*) filter (where r.here) / count(*) raw
    from rec r group by grouping sets ((r.student_id, r.subject_id), (r.student_id, r.subject_id, r.part)))
  select x.student_id, x.subject_id, x.part, round(x.raw, 1), n.needs,
         sb.name || coalesce(' ' || x.part, '') || ' (' || round(x.raw, 1)::float8 || '%'
           || case when n.needs <> s.smin then ', needs ' || n.needs::float8 || '%' else '' end || ')'
  from agg x join public.subject sb on sb.id = x.subject_id cross join s
  cross join lateral (select coalesce(case when x.part is not null then (sb.part_minimum ->> x.part)::numeric end, sb.attendance_minimum, s.smin) needs) n
  where (x.part is null or x.sep) and x.raw < n.needs
    and (p_condoned or not exists (select 1 from public.attendance_condonation cd where cd.semester_id = s.id and cd.student_id = x.student_id and cd.subject_id = x.subject_id))
    and not exists (select 1 from public.course_registration rg join public.programme_course pc on pc.id = rg.programme_course_id
                    where rg.student_id = x.student_id and rg.semester_id = s.id and pc.course_id = sb.course_id and rg.status = 'dropped');
$$;
revoke all on function app.short_items(bigint, bigint[], boolean) from public, anon, authenticated;

create or replace function public.attendance_shortage(p_student bigint, p_semester bigint) returns text
language sql stable security definer set search_path = '' as $$
  select string_agg(label, ', ' order by label) from app.short_items(p_semester, array[p_student]);
$$;

-- per course: short by the same rule as hall tickets; "why" names the short course or part and its figure
drop function if exists public.course_attendance(bigint, bigint);
create function public.course_attendance(p_section bigint default null, p_student bigint default null)
returns table (student_id bigint, student_name text, subject_id bigint, subject text, held int, attended int, percent numeric, short boolean, condoned boolean, needs numeric, why text)
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); s public.semester; v_min numeric; v_end date; v_mine_only boolean := false; v_studs bigint[];
begin
  select * into s from public.semester where school_id = v_school and is_current;
  if s.id is null then return; end if;
  if p_student is not null then
    if not (coalesce(app.is_admin_scope(), false) or app.owns_student(p_student) or app.my_staff_id() is not null) then raise exception 'Not allowed'; end if;
  elsif p_section is null and exists (select 1 from app.my_positions_now() p join public.position_title t on t.id = p.title_id where t.access_type in ('dean', 'dept_head', 'programme_coord')) then
    v_mine_only := not coalesce(app.is_admin_scope(), false); -- Deans, HoDs and coordinators see the summary of their own area (owner)
  elsif p_section is null or not (coalesce(app.is_admin_scope(), false) or coalesce(p_section in (select app.my_scope_sections()), false) or coalesce(app.ct_of_section(p_section, s.academic_year_id), false) or coalesce(app.teaches_section(p_section, s.academic_year_id), false)) then
    raise exception 'Not allowed';
  end if;
  select attendance_minimum, coalesce(case when attendance_lock_mode in ('cutoff', 'both') then s.attendance_cutoff end, s.ends_on) into v_min, v_end from public.school where id = v_school;
  v_studs := array(select distinct a.student_id from public.attendance_record a
    where a.school_id = v_school and a.period is not null and a.subject_id is not null and a.on_date between s.starts_on and v_end
      and (p_section is null or a.section_id = p_section) and (p_student is null or a.student_id = p_student)
      and (not v_mine_only or a.student_id in (select app.my_dept_students())));
  return query
  with si as (select x.student_id sid, x.subject_id sub, string_agg(x.label, ', ' order by x.part nulls first) why
              from app.short_items(s.id, v_studs, true) x group by 1, 2)
  select a.student_id, st.full_name, a.subject_id, sb.name,
    count(*)::int, count(*) filter (where a.status in ('present', 'late'))::int,
    round(100.0 * count(*) filter (where a.status in ('present', 'late')) / count(*), 1),
    max(si.why) is not null,
    exists (select 1 from public.attendance_condonation c where c.semester_id = s.id and c.student_id = a.student_id and c.subject_id = a.subject_id),
    coalesce(sb.attendance_minimum, v_min), max(si.why)
  from public.attendance_record a
  join public.student st on st.id = a.student_id join public.subject sb on sb.id = a.subject_id
  left join si on si.sid = a.student_id and si.sub = a.subject_id
  where a.school_id = v_school and a.period is not null and a.subject_id is not null
    and a.on_date between s.starts_on and v_end
    and a.student_id = any(v_studs) and (p_section is null or a.section_id = p_section)
  group by a.student_id, st.full_name, a.subject_id, sb.id, sb.name
  order by st.full_name, sb.name;
end $$;
revoke all on function public.course_attendance(bigint, bigint) from public, anon;
grant execute on function public.course_attendance(bigint, bigint) to authenticated;

drop function if exists public.course_attendance_parts(bigint, bigint);
create function public.course_attendance_parts(p_section bigint default null, p_student bigint default null)
returns table (student_id bigint, subject_id bigint, component text, held int, attended int, percent numeric, short boolean, needs numeric)
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); s public.semester; v_min numeric; v_end date; v_mine_only boolean := false; v_studs bigint[];
begin
  select * into s from public.semester where school_id = v_school and is_current;
  if s.id is null then return; end if;
  if p_student is not null then
    if not (coalesce(app.is_admin_scope(), false) or app.owns_student(p_student) or app.my_staff_id() is not null) then raise exception 'Not allowed'; end if;
  elsif p_section is null and exists (select 1 from app.my_positions_now() p join public.position_title t on t.id = p.title_id where t.access_type in ('dean', 'dept_head', 'programme_coord')) then
    v_mine_only := not coalesce(app.is_admin_scope(), false); -- Deans, HoDs and coordinators see the summary of their own area (owner)
  elsif p_section is null or not (coalesce(app.is_admin_scope(), false) or coalesce(p_section in (select app.my_scope_sections()), false) or coalesce(app.ct_of_section(p_section, s.academic_year_id), false) or coalesce(app.teaches_section(p_section, s.academic_year_id), false)) then
    raise exception 'Not allowed';
  end if;
  select attendance_minimum, coalesce(case when attendance_lock_mode in ('cutoff', 'both') then s.attendance_cutoff end, s.ends_on) into v_min, v_end from public.school where id = v_school;
  v_studs := array(select distinct a.student_id from public.attendance_record a
    where a.school_id = v_school and a.period is not null and a.subject_id is not null and a.on_date between s.starts_on and v_end
      and (p_section is null or a.section_id = p_section) and (p_student is null or a.student_id = p_student)
      and (not v_mine_only or a.student_id in (select app.my_dept_students())));
  return query
  with si as (select x.student_id sid, x.subject_id sub, x.part from app.short_items(s.id, v_studs, true) x where x.part is not null),
  base as (
    select a.student_id, a.subject_id, coalesce(a.component, case when sb.components = '{practical}' then 'practical' else 'theory' end) comp, a.status in ('present', 'late') here
    from public.attendance_record a join public.subject sb on sb.id = a.subject_id
    where a.school_id = v_school and a.period is not null and a.subject_id is not null
      and a.on_date between s.starts_on and v_end
      and a.student_id = any(v_studs) and (p_section is null or a.section_id = p_section))
  select b.student_id, b.subject_id, b.comp,
    count(*)::int, count(*) filter (where b.here)::int,
    round(100.0 * count(*) filter (where b.here) / count(*), 1),
    exists (select 1 from si where si.sid = b.student_id and si.sub = b.subject_id and si.part = b.comp),
    coalesce((sb.part_minimum ->> b.comp)::numeric, sb.attendance_minimum, v_min)
  from base b join public.subject sb on sb.id = b.subject_id
  group by b.student_id, b.subject_id, b.comp, sb.id
  order by 1, 2, 3;
end $$;
revoke all on function public.course_attendance_parts(bigint, bigint) from public, anon;
grant execute on function public.course_attendance_parts(bigint, bigint) to authenticated;

-- the rule: a whole-course teacher, or the examinations department, which locks it (or unlocks it) explicitly
drop function if exists public.set_subject_attendance(bigint, text, numeric, jsonb);
create function public.set_subject_attendance(p_subject bigint, p_count text, p_minimum numeric, p_parts jsonb default '{}'::jsonb, p_lock boolean default null) returns void
language plpgsql security definer set search_path = '' as $$
declare sb public.subject; v_exams boolean := coalesce(app.is_admin_scope(), false) or coalesce(app.is_exams(), false); k text; v jsonb;
begin
  select * into sb from public.subject where id = p_subject and school_id = public.current_school_id();
  if sb.id is null then raise exception 'Unknown subject'; end if;
  if not public.is_higher_ed(sb.school_id) then raise exception 'For colleges and universities'; end if;
  if not v_exams then
    if not exists (select 1 from public.teacher_allotment ta where ta.staff_id = app.my_staff_id() and ta.subject_id = p_subject and ta.academic_year_id = app.current_year_id()
                   and ta.component is null and ta.batch is null and not ta.is_class_teacher) then
      raise exception 'Only the course''s teacher or the examinations department can set this';
    end if;
    if sb.minimum_by_exams then raise exception 'The examinations department has set this subject''s rule: ask them to change it'; end if;
  end if;
  if p_count is null or p_count not in ('together', 'separately') then raise exception 'Choose together or separately'; end if;
  if p_count = 'separately' and cardinality(sb.components) < 2 then p_count := 'together'; end if;
  if p_minimum is not null and (p_minimum < 0 or p_minimum > 100) then raise exception 'The minimum is 0 to 100 percent'; end if;
  p_parts := case when p_count = 'separately' then coalesce(p_parts, '{}'::jsonb) else '{}'::jsonb end;
  if jsonb_typeof(p_parts) <> 'object' then raise exception 'Unknown part minimums'; end if;
  for k, v in select * from jsonb_each(p_parts) loop
    if not (k = any(sb.components)) then raise exception 'This subject has no % part', k; end if;
    if jsonb_typeof(v) <> 'number' or (v #>> '{}')::numeric not between 0 and 100 then raise exception 'The minimum for % is 0 to 100 percent', k; end if;
  end loop;
  update public.subject set parts_count = p_count, attendance_minimum = p_minimum, part_minimum = p_parts,
    minimum_by_exams = case when v_exams then coalesce(p_lock, true) else false end, rule_set_by = app.my_staff_id(), rule_set_at = now()
  where id = sb.id;
end $$;
revoke all on function public.set_subject_attendance(bigint, text, numeric, jsonb, boolean) from public, anon;
grant execute on function public.set_subject_attendance(bigint, text, numeric, jsonb, boolean) to authenticated;

-- a subject's parts change: minimums of parts it no longer has go; one part counts together
create or replace function public.set_subject_components(p_subject bigint, p_components text[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(app.is_admin_scope(), false) then raise exception 'Only the office can change a subject''s parts'; end if;
  update public.subject set components = p_components,
    part_minimum = coalesce((select jsonb_object_agg(k, v) from jsonb_each(part_minimum) e(k, v) where k = any(p_components)), '{}'::jsonb),
    parts_count = case when cardinality(p_components) < 2 then 'together' else parts_count end
  where id = p_subject and school_id = public.current_school_id();
  if not found then raise exception 'Unknown subject'; end if;
end $$;

create or replace function public.request_relaxation(p_kind text, p_student bigint, p_subject bigint, p_section bigint, p_date date, p_until date, p_reason text, p_override boolean default false) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); s public.semester; sc public.school; v_id bigint; v_pct numeric; v_chain text[]; v_sec bigint;
begin
  select * into sc from public.school where id = v_school;
  if not public.is_higher_ed(v_school) then raise exception 'For colleges and universities'; end if;
  if app.my_staff_id() is null then raise exception 'Only staff can ask for a relaxation'; end if;
  if p_override and not coalesce(app.is_admin_scope(), false) then raise exception 'Only the office or the principal can approve directly'; end if;
  select * into s from public.semester where school_id = v_school and is_current;
  if s.id is null then raise exception 'No current semester'; end if;
  if char_length(coalesce(trim(p_reason), '')) < 3 then raise exception 'Give the reason'; end if;
  select array_agg(x) into v_chain from jsonb_array_elements_text(coalesce(sc.relax_chain -> p_kind, '["head"]'::jsonb)) x;
  if p_kind = 'unlock' then
    if not (coalesce(app.is_admin_scope(), false) or app.ct_of_section(p_section, s.academic_year_id)
            or exists (select 1 from public.teacher_allotment ta where ta.staff_id = app.my_staff_id() and ta.section_id = p_section and ta.subject_id = p_subject and ta.academic_year_id = s.academic_year_id)) then
      raise exception 'Only the teacher of this course can ask';
    end if;
    if public.lecture_lock_reason(p_section, p_subject, p_date) is null then raise exception 'This day is not locked'; end if;
    insert into public.relaxation_request (kind, semester_id, subject_id, section_id, on_date, reason, chain)
    values ('unlock', s.id, p_subject, p_section, p_date, left(trim(p_reason), 300), v_chain) returning id into v_id;
  elsif p_kind in ('attendance', 'fees') then
    v_sec := public.section_in_semester(p_student, s.id);
    if v_sec is null or not exists (select 1 from public.student where id = p_student and school_id = v_school) then raise exception 'Unknown student'; end if;
    if p_kind = 'attendance' then
      if p_subject is null then raise exception 'Choose the course'; end if;
      if not (coalesce(app.is_admin_scope(), false) or v_sec in (select app.my_scope_sections()) or app.ct_of_section(v_sec, s.academic_year_id)
              or exists (select 1 from public.teacher_allotment ta where ta.staff_id = app.my_staff_id() and ta.section_id = v_sec and ta.subject_id = p_subject and ta.academic_year_id = s.academic_year_id)) then
        raise exception 'Only the course teacher, the class teacher or the office can ask';
      end if;
      select round(100.0 * count(*) filter (where a.status in ('present', 'late')) / nullif(count(*), 0), 1) into v_pct
        from public.attendance_record a where a.student_id = p_student and a.subject_id = p_subject and a.period is not null
         and a.on_date between s.starts_on and coalesce(case when sc.attendance_lock_mode in ('cutoff', 'both') then s.attendance_cutoff end, s.ends_on);
      if v_pct is null or not exists (select 1 from app.short_items(s.id, array[p_student]) si where si.subject_id = p_subject) then raise exception 'Attendance in this course is not short'; end if;
      -- the floor looks at the shortest figure (a short part, or the course)
      select min(si.pct) into v_pct from app.short_items(s.id, array[p_student]) si where si.subject_id = p_subject;
      if sc.condone_floor is not null and v_pct < sc.condone_floor then
        raise exception 'Attendance is % %%, below % %%: it cannot be relaxed', v_pct, sc.condone_floor;
      end if;
    else
      if not coalesce(app.is_admin_scope(), false) then raise exception 'Only the office can ask for a fee extension'; end if;
      if p_until is null or p_until < (now() at time zone 'Asia/Kolkata')::date or p_until > (now() at time zone 'Asia/Kolkata')::date + 120 then
        raise exception 'Give the date by which the fees will be paid (within 120 days)';
      end if;
    end if;
    insert into public.relaxation_request (kind, semester_id, student_id, subject_id, until, reason, chain)
    values (p_kind, s.id, p_student, case when p_kind = 'attendance' then p_subject end, case when p_kind = 'fees' then p_until end, left(trim(p_reason), 300), v_chain)
    returning id into v_id;
  else
    raise exception 'Unknown request';
  end if;
  if p_override then
    insert into public.relaxation_step (school_id, request_id, step_no, as_type, staff_id, decision, note)
    values (v_school, v_id, 1, 'override', app.my_staff_id(), 'approved', 'Approved directly');
    perform public.relax_apply(v_id);
  else
    perform public.relax_notify(v_id);
  end if;
  return v_id;
exception when unique_violation then raise exception 'This request is already waiting for approval';
end $$;

commit;
notify pgrst, 'reload schema';
