-- =============================================================================
-- 0268: the whole hierarchy chart, for everyone at the institution.
--   contact_chart(): every role holder of the caller's institution (and, at a
--   university, the university-level offices plus the other campuses' offices),
--   with what each one handles and ONLY the work contact card they chose to
--   show (0266 staff_contact_card). Students and parents see the same chart as
--   staff: role structure and names, never personal data (no personal email,
--   phone, address or anything from the staff record beyond name and photo).
--   Never another institution.
-- Tiers the app lays out top-down:
--   top (governing / management) → head (principal, VC, director, deputy) →
--   office (administration, exams, campus life, transport, health) →
--   academic (deans, HoDs, coordinators) → class (school sections: class
--   teacher + subject teachers) / faculty (college departments).
--   campus = another campus of the same university (offices only).
-- =============================================================================

create or replace function app.contact_chart_rows(p_school bigint)
returns table (tier text, grp text, role text, access text, handles text, person text, staff_id bigint, photo text,
               dept_id bigint, dept text, faculty_unit text, section_id bigint, section text,
               campus text, campus_id bigint, university_level boolean, sort int)
language sql stable security definer set search_path = '' as $$
  with sch as (select s.id, s.university_id, public.is_higher_ed(s.id) as he,
                      coalesce(nullif(btrim(s.management_title), ''), 'Management') as mtitle
                 from public.school s where s.id = p_school),
  live as (select st.* from public.staff st where st.left_on is null),
  yr as (select ay.id from public.academic_year ay where ay.school_id = p_school and ay.is_current limit 1),
  today as (select (now() at time zone 'Asia/Kolkata')::date as d),
  pos as (
    select sp.*, pt.name as title, pt.access_type, pt.scope_level, hs.university_id as h_uni,
           coalesce(nullif(hs.short_name, ''), hs.name) as h_name
      from public.staff_position sp
      join public.position_title pt on pt.id = sp.title_id
      join public.school hs on hs.id = sp.school_id
      cross join today
     where sp.starts_on <= today.d and (sp.ends_on is null or sp.ends_on >= today.d)
  )
  -- base roles of this institution
  select 'top', 'Leadership', sch.mtitle, 'management', 'Overall decisions; matters not settled elsewhere', st.full_name, st.id, st.photo_path,
         null::bigint, null::text, null::text, null::bigint, null::text, null::text, null::bigint, false, 0
    from live st, sch where st.school_id = p_school and st.role::text = 'management'
  union all
  select 'head', 'Leadership', 'Principal', 'principal', 'Academics, discipline and grievances', st.full_name, st.id, st.photo_path,
         null, null, null, null, null, null, null, false, 4
    from live st, sch where st.school_id = p_school and st.role::text = 'principal' and not sch.he
  union all
  select 'office', 'Administration', 'Office', 'office', 'Fees and receipts, admissions, certificates, records', st.full_name, st.id, st.photo_path,
         null, null, null, null, null, null, null, false, 12
    from live st where st.school_id = p_school and st.role::text = 'office'
  union all
  select 'office', 'Transport', 'Transport in-charge', 'transport_head', 'Bus routes, pickup and drop, late bus', st.full_name, st.id, st.photo_path,
         null, null, null, null, null, null, null, false, 50
    from live st where st.school_id = p_school and st.transport_head
  union all
  select 'office', 'Health', 'School nurse', 'medical_officer', 'Health, medicines, medical records', st.full_name, st.id, st.photo_path,
         null, null, null, null, null, null, null, false, 60
    from live st, sch where st.school_id = p_school and st.medical_officer and not sch.he
  union all
  select 'office', 'Administration', 'ERP coordinator', 'erp_coordinator', 'Logins, access problems, setup', st.full_name, st.id, st.photo_path,
         null, null, null, null, null, null, null, false, 15
    from live st where st.school_id = p_school and st.erp_coordinator
  union all
  -- positions: held here, university-level ones held on any campus of the same university,
  -- and the offices (not academic posts) of the other campuses
  select case
           when p.school_id <> p_school and p.scope_level <> 'university' then 'campus'
           when p.access_type = 'governing' then 'top'
           when p.access_type in ('head', 'deputy_head') then 'head'
           when i.grp = 'Academic' then 'academic'
           else 'office' end,
         i.grp, p.title, p.access_type, i.handles, st.full_name, st.id, st.photo_path,
         d.id, d.name, au.name, null::bigint, null::text,
         case when p.school_id <> p_school then p.h_name end,
         case when p.school_id <> p_school then p.school_id end,
         (p.scope_level = 'university'), i.sort
    from pos p
    join live st on st.id = p.staff_id
    cross join sch
    cross join lateral app.contact_role_info(p.access_type) i
    left join public.department d on d.id = p.department_id
    left join public.academic_unit au on au.id = coalesce(p.unit_id, d.unit_id)
   where i.grp is not null
     and (p.school_id = p_school
          or (sch.university_id is not null and p.h_uni = sch.university_id
              and (p.scope_level = 'university' or i.grp <> 'Academic')))
  union all
  -- wardens
  select 'office', 'Campus life', 'Warden', 'warden', 'Hostel, outings, late returns', st.full_name, st.id, st.photo_path,
         null, h.name, null, null, null, null, null, false, 41
    from public.hostel h join live st on st.id = h.warden_staff_id where h.school_id = p_school
  union all
  -- schools: every section with its class teacher and subject teachers (this year)
  select 'class', 'Classes',
         case when bool_or(ta.is_class_teacher) then 'Class teacher' else 'Subject teacher' end,
         case when bool_or(ta.is_class_teacher) then 'class_teacher' else 'subject_teacher' end,
         case when bool_or(ta.is_class_teacher) then 'Attendance, leave, day-to-day concerns'
              else coalesce(string_agg(distinct sj.name, ', '), 'Teaching') end,
         st.full_name, st.id, st.photo_path,
         null, null, null, se.id, c.name || ' ' || se.name, null, null, false,
         case when bool_or(ta.is_class_teacher) then 0 else 1 end
    from public.teacher_allotment ta
    join yr on yr.id = ta.academic_year_id
    join live st on st.id = ta.staff_id
    join public.section se on se.id = ta.section_id
    join public.class c on c.id = se.class_id
    left join public.subject sj on sj.id = ta.subject_id
    cross join sch
   where c.school_id = p_school and not sch.he
   group by st.id, st.full_name, st.photo_path, se.id, c.name, se.name
  union all
  -- colleges and universities: faculty by department (the department of the programmes they teach this year)
  select 'faculty', 'Departments', 'Faculty', 'faculty',
         coalesce('Teaching: ' || string_agg(distinct sj.name, ', '), 'Teaching'),
         st.full_name, st.id, st.photo_path,
         d.id, d.name, au.name, null, null, null, null, false, 90
    from public.teacher_allotment ta
    join yr on yr.id = ta.academic_year_id
    join live st on st.id = ta.staff_id
    join public.section se on se.id = ta.section_id
    join public.class c on c.id = se.class_id
    join public.programme pr on pr.id = c.programme_id
    join public.department d on d.id = pr.department_id
    left join public.academic_unit au on au.id = d.unit_id
    left join public.subject sj on sj.id = ta.subject_id
    cross join sch
   where c.school_id = p_school and sch.he
   group by st.id, st.full_name, st.photo_path, d.id, d.name, au.name;
$$;
revoke all on function app.contact_chart_rows(bigint) from public, anon, authenticated;

-- The one call the app makes: anyone signed in at the institution (staff, student or parent).
create or replace function public.contact_chart()
returns table (tier text, grp text, role text, access text, handles text, person text, staff_id bigint, photo text,
               dept_id bigint, dept text, faculty_unit text, section_id bigint, section text,
               campus text, campus_id bigint, university_level boolean, sort int,
               work_email text, work_phone text, office_room text, hours text)
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id();
begin
  if v_school is null or auth.uid() is null then return; end if;
  -- only members of this institution: staff, a student, or a parent of a student here
  if app.my_staff_id() is null and not exists (select 1 from app.my_owned_students() x) then return; end if;
  return query
    select r.tier, r.grp, r.role, r.access, r.handles, r.person, r.staff_id,
           case when r.photo like 'https://%' then r.photo end,
           r.dept_id, r.dept, r.faculty_unit, r.section_id, r.section, r.campus, r.campus_id, r.university_level, r.sort,
           c.work_email, c.work_phone, c.office_room, c.hours
      from app.contact_chart_rows(v_school) r
      left join public.staff_contact_card c on c.staff_id = r.staff_id;
end $$;
revoke all on function public.contact_chart() from public, anon;
grant execute on function public.contact_chart() to authenticated;
