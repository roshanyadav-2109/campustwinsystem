-- 1137: a lecture's register filled from the classroom's attendance machine (Digii comparison, row 18). Colleges and universities.
-- Reads only: who the machine saw from 15 minutes before the period to its end. The teacher looks it over and saves as always
-- (mark_lecture, unchanged), so locks, reasons, leave and duty work as before.
create or replace function public.lecture_machine_seen(p_section bigint, p_subject bigint, p_date date, p_period smallint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_year bigint := app.current_year_id(); v_from timestamptz; v_to timestamptz; v_room text; r jsonb;
begin
  if app.my_staff_id() is null or not coalesce(app.not_device(), false) or not coalesce(public.is_higher_ed(public.current_school_id()), false) then return null; end if;
  if not exists (select 1 from public.section where id = p_section and school_id = v_school) then return null; end if;
  if not (coalesce(app.is_office(), false) or coalesce(app.ct_of_section(p_section, v_year), false) or coalesce(app.substitutes_lecture(p_section, p_subject, p_date, p_period), false)
          or exists (select 1 from public.teacher_allotment ta where ta.staff_id = app.my_staff_id() and ta.section_id = p_section and ta.subject_id = p_subject and ta.academic_year_id = v_year)) then return null; end if;
  select (p_date + t.start_time) at time zone 'Asia/Kolkata' - interval '15 minutes', (p_date + t.end_time) at time zone 'Asia/Kolkata' into v_from, v_to
    from acad.timetable_period t where t.school_id = v_school and t.period_no = p_period and not t.is_break;
  if v_from is null or v_from > now() then return null; end if;
  -- the room in the timetable, when a machine is named after it; otherwise any classroom machine of the campus
  select nullif(lower(btrim(s.room)), '') into v_room from acad.timetable_slot s where s.section_id = p_section and s.academic_year_id = v_year and s.day_of_week = extract(isodow from p_date) and s.period_no = p_period;
  if v_room is not null and not exists (select 1 from hr.punch_device d where d.school_id = v_school and d.place_kind = 'classroom' and d.for_students and lower(btrim(d.name)) = v_room) then v_room := null; end if;
  select jsonb_build_object('seen', jsonb_agg(distinct p.student_id), 'at', string_agg(distinct p.device_name, ', ')) into r
    from ops.machine_punch p join public.student_enrollment e on e.student_id = p.student_id and e.section_id = p_section and e.academic_year_id = v_year and e.status = 'active'
   where p.school_id = v_school and p.place_kind = 'classroom' and p.punched_at between v_from and v_to and (v_room is null or lower(btrim(p.device_name)) = v_room);
  return case when r -> 'seen' = 'null'::jsonb then null else r end;
end $$;
revoke all on function public.lecture_machine_seen(bigint, bigint, date, smallint) from public, anon;
grant execute on function public.lecture_machine_seen(bigint, bigint, date, smallint) to authenticated;
create index if not exists machine_punch_classroom_idx on ops.machine_punch (school_id, punched_at) where place_kind = 'classroom';
notify pgrst, 'reload schema';
