-- =============================================================================
-- 0762: A staff member's work phone reaches students and parents only when the
-- person ticked "Show my work phone to students" (staff_contact_card.show_phone,
-- 0699). Applies to "Who to contact" (contacts_for_me) and the hierarchy chart
-- (contact_chart). Staff viewing staff are unchanged. The institution office
-- phone (institution_contact) is not touched.
-- Bodies are the LIVE definitions with only the work_phone expression changed.
-- =============================================================================

create or replace function public.contacts_for_me()
returns table (for_student bigint, student_name text, grp text, role text, handles text, person text, staff_id bigint, unit text, campus text,
               work_email text, work_phone text, office_room text, hours text, sort integer)
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id();
begin
  if v_school is null or auth.uid() is null then return; end if;
  if app.my_staff_id() is not null then
    return query
      select null::bigint, null::text, ch.grp, ch.role, ch.handles, ch.person, ch.staff_id, ch.unit, ch.campus,
             c.work_email, c.work_phone, c.office_room, c.hours, ch.sort
        from app.contact_chart(v_school) ch left join public.staff_contact_card c on c.staff_id = ch.staff_id;
    return;
  end if;
  return query
    select o.sid, stu.full_name, ch.grp, ch.role, ch.handles, ch.person, ch.staff_id, ch.unit, ch.campus,
           c.work_email, case when coalesce(c.show_phone, false) then c.work_phone end, c.office_room, c.hours, ch.sort
      from (select distinct x as sid from app.my_owned_students() x) o
      join public.student stu on stu.id = o.sid
      cross join lateral app.contact_chain(v_school, o.sid) ch
      left join public.staff_contact_card c on c.staff_id = ch.staff_id;
end $$;
revoke all on function public.contacts_for_me() from public, anon;
grant execute on function public.contacts_for_me() to authenticated;

create or replace function public.contact_chart()
returns table (tier text, grp text, role text, access text, handles text, person text, staff_id bigint, photo text, dept_id bigint, dept text,
               faculty_unit text, section_id bigint, section text, campus text, campus_id bigint, university_level boolean, sort integer,
               work_email text, work_phone text, office_room text, hours text)
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_staff boolean := app.my_staff_id() is not null;
begin
  if v_school is null or auth.uid() is null then return; end if;
  -- only members of this institution: staff, a student, or a parent of a student here
  if not v_staff and not exists (select 1 from app.my_owned_students() x) then return; end if;
  return query
    select r.tier, r.grp, r.role, r.access, r.handles, r.person, r.staff_id,
           case when r.photo like 'https://%' then r.photo end,
           r.dept_id, r.dept, r.faculty_unit, r.section_id, r.section, r.campus, r.campus_id, r.university_level, r.sort,
           c.work_email, case when v_staff or coalesce(c.show_phone, false) then c.work_phone end, c.office_room, c.hours
      from app.contact_chart_rows(v_school) r
      left join public.staff_contact_card c on c.staff_id = r.staff_id;
end $$;
revoke all on function public.contact_chart() from public, anon;
grant execute on function public.contact_chart() to authenticated;

notify pgrst, 'reload schema';
