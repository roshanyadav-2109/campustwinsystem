-- =============================================================================
-- 0266: "Who to contact" — who handles what at the institution, and how to
-- reach them.
--   * staff_contact_card: what each role holder CHOOSES to show (work email,
--     work phone, office room, hours). Nothing personal is pulled from the staff
--     record. Only the person edits their own card; office and the Head can
--     fill it in for anyone at their institution.
--   * contacts_for_me(): one read-only call that returns the right chain for the
--     caller: a student or parent gets only their own child's chain (class
--     teacher, subject teachers, mentor, HoD, warden, transport, nurse, office,
--     exams, head, ERP coordinator); staff get the whole institution's chart
--     (plus university-level offices at a university). Never another
--     institution.
-- =============================================================================

create table if not exists public.staff_contact_card (
  staff_id    bigint primary key references public.staff(id) on delete cascade,
  school_id   bigint not null references public.school(id) on delete cascade,
  work_email  text check (work_email is null or (char_length(work_email) <= 120 and work_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')),
  work_phone  text check (work_phone is null or (char_length(work_phone) between 6 and 20 and work_phone ~ '^[0-9+()\- ]+$')),
  office_room text check (office_room is null or char_length(office_room) <= 80),
  hours       text check (hours is null or char_length(hours) <= 80),
  updated_by  bigint references public.staff(id) on delete set null,
  updated_at  timestamptz not null default now()
);
create index if not exists idx_contact_card_school on public.staff_contact_card (school_id);
alter table public.staff_contact_card enable row level security;
-- read and written only through the functions below
revoke all on public.staff_contact_card from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Save a contact card: your own, or (office / Head) anyone's at your institution.
-- ---------------------------------------------------------------------------
create or replace function public.save_contact_card(p_staff bigint, p_email text, p_phone text, p_room text, p_hours text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_me bigint := app.my_staff_id();
  v_school bigint := public.current_school_id();
  v_target bigint := coalesce(p_staff, v_me);
  v_email text := nullif(lower(btrim(coalesce(p_email, ''))), '');
  v_phone text := nullif(btrim(coalesce(p_phone, '')), '');
begin
  if v_me is null or v_target is null then raise exception 'Only staff have a contact card.'; end if;
  if not exists (select 1 from public.staff s where s.id = v_target and s.school_id = v_school) then
    raise exception 'That person is not on this institution''s staff.';
  end if;
  if v_target <> v_me and not (coalesce(app.is_office(), false) or coalesce(app.is_management(), false)) then
    raise exception 'You can only change your own contact card.';
  end if;
  if v_email is not null and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Check the email address.'; end if;
  if v_phone is not null and (v_phone !~ '^[0-9+()\- ]+$' or char_length(v_phone) not between 6 and 20) then raise exception 'Check the phone number.'; end if;
  insert into public.staff_contact_card (staff_id, school_id, work_email, work_phone, office_room, hours, updated_by, updated_at)
  values (v_target, v_school, v_email, v_phone, nullif(btrim(coalesce(p_room, '')), ''), nullif(btrim(coalesce(p_hours, '')), ''), v_me, now())
  on conflict (staff_id) do update set work_email = excluded.work_email, work_phone = excluded.work_phone,
    office_room = excluded.office_room, hours = excluded.hours, updated_by = excluded.updated_by, updated_at = now();
end $$;
revoke all on function public.save_contact_card(bigint, text, text, text, text) from public, anon;
grant execute on function public.save_contact_card(bigint, text, text, text, text) to authenticated;

-- The caller's own card (to edit it).
create or replace function public.my_contact_card()
returns table (staff_id bigint, full_name text, work_email text, work_phone text, office_room text, hours text)
language sql stable security definer set search_path = '' as $$
  select s.id, s.full_name, c.work_email, c.work_phone, c.office_room, c.hours
    from public.staff s left join public.staff_contact_card c on c.staff_id = s.id
   where s.id = app.my_staff_id() and s.school_id = public.current_school_id();
$$;
revoke all on function public.my_contact_card() from public, anon;
grant execute on function public.my_contact_card() to authenticated;

-- ---------------------------------------------------------------------------
-- What each position handles, and which group it sits in on the chart.
-- ---------------------------------------------------------------------------
create or replace function app.contact_role_info(p_access text, out grp text, out handles text, out sort int)
language sql immutable as $$
  select g, h, o from (values
    ('governing',       'Leadership',     'Governing body; final decisions',                       1),
    ('head',            'Leadership',     'Head of the institution: academics and administration', 2),
    ('deputy_head',     'Leadership',     'Deputy head: academics and administration',             3),
    ('registrar',       'Administration', 'Records, certificates, transfers',                      10),
    ('finance_head',    'Administration', 'Fees, refunds and accounts',                            11),
    ('office_staff',    'Administration', 'Office work and enquiries',                             14),
    ('erp_coordinator', 'Administration', 'Logins and access problems',                            15),
    ('exams_head',      'Exams',          'Exams, hall tickets and results',                       20),
    ('exams_deputy',    'Exams',          'Exam section',                                          21),
    ('exams_staff',     'Exams',          'Exam section',                                          22),
    ('revaluation',     'Exams',          'Revaluation',                                           23),
    ('dean',            'Academic',       'Faculty matters',                                       30),
    ('dept_head',       'Academic',       'Department matters',                                    31),
    ('programme_coord', 'Academic',       'Programme matters',                                     32),
    ('advisor',         'Academic',       'Class advising',                                        33),
    ('student_affairs', 'Campus life',    'Student welfare, hostel and grievances',                40),
    ('transport_head',  'Transport',      'Bus and transport',                                     50)
  ) v(a, g, h, o) where a = p_access;
$$;

-- ---------------------------------------------------------------------------
-- The whole institution's chart (staff view). One row per role a person holds.
-- ---------------------------------------------------------------------------
create or replace function app.contact_chart(p_school bigint)
returns table (grp text, role text, handles text, person text, staff_id bigint, unit text, campus text, sort int)
language sql stable security definer set search_path = '' as $$
  with sch as (select s.id, s.university_id, public.is_higher_ed(s.id) as he from public.school s where s.id = p_school),
  live as (select st.* from public.staff st where st.left_on is null),
  yr as (select ay.id from public.academic_year ay where ay.school_id = p_school and ay.is_current limit 1)
  -- base roles
  select 'Leadership', 'Head of the institution', 'Overall decisions; matters not settled elsewhere', st.full_name, st.id, null::text, null::text, 0
    from live st where st.school_id = p_school and st.role::text = 'management'
  union all
  select 'Leadership', 'Principal', 'Academics, discipline and grievances', st.full_name, st.id, null, null, 4
    from live st, sch where st.school_id = p_school and st.role::text = 'principal' and not sch.he
  union all
  select 'Administration', 'Office', 'Fees and receipts, admissions, certificates, records', st.full_name, st.id, null, null, 12
    from live st where st.school_id = p_school and st.role::text = 'office'
  union all
  -- ticks
  select 'Transport', 'Transport in-charge', 'Bus and transport', st.full_name, st.id, null, null, 50
    from live st where st.school_id = p_school and st.transport_head
  union all
  select 'Health', 'School nurse', 'Health, medicines and medical records', st.full_name, st.id, null, null, 60
    from live st, sch where st.school_id = p_school and st.medical_officer and not sch.he
  union all
  select 'Administration', 'ERP coordinator', 'Logins and access problems', st.full_name, st.id, null, null, 15
    from live st where st.school_id = p_school and st.erp_coordinator
  union all
  -- positions held here, plus university-level positions held on any campus of the same university
  select i.grp, pt.name, i.handles, st.full_name, st.id,
         coalesce(d.name, pr.name), case when sp.school_id <> p_school then coalesce(nullif(hs.short_name, ''), hs.name) end, i.sort
    from public.staff_position sp
    join public.position_title pt on pt.id = sp.title_id
    join live st on st.id = sp.staff_id
    join public.school hs on hs.id = sp.school_id
    cross join sch
    cross join lateral app.contact_role_info(pt.access_type) i
    left join public.department d on d.id = sp.department_id
    left join public.programme pr on pr.id = sp.programme_id
   where i.grp is not null
     and (sp.ends_on is null or sp.ends_on >= (now() at time zone 'Asia/Kolkata')::date)
     and sp.starts_on <= (now() at time zone 'Asia/Kolkata')::date
     and (sp.school_id = p_school
          or (sch.university_id is not null and pt.scope_level = 'university' and hs.university_id = sch.university_id))
  union all
  -- wardens
  select 'Campus life', 'Warden', 'Hostel, outings and late returns', st.full_name, st.id, h.name, null, 41
    from public.hostel h join live st on st.id = h.warden_staff_id where h.school_id = p_school
  union all
  -- class teachers this year
  select 'Academic', 'Class teacher', 'Attendance, leave and day-to-day concerns', st.full_name, st.id, c.name || ' ' || se.name, null, 35
    from public.teacher_allotment ta
    join yr on yr.id = ta.academic_year_id
    join live st on st.id = ta.staff_id
    join public.section se on se.id = ta.section_id
    join public.class c on c.id = se.class_id
   where ta.is_class_teacher and c.school_id = p_school;
$$;
revoke all on function app.contact_chart(bigint) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- The chain for one student (what a student or their parent sees).
-- ---------------------------------------------------------------------------
create or replace function app.contact_chain(p_school bigint, p_student bigint)
returns table (grp text, role text, handles text, person text, staff_id bigint, unit text, campus text, sort int)
language sql stable security definer set search_path = '' as $$
  with sch as (select s.id, public.is_higher_ed(s.id) as he from public.school s where s.id = p_school),
  yr as (select ay.id from public.academic_year ay where ay.school_id = p_school and ay.is_current limit 1),
  enr as (select e.section_id, c.programme_id from public.student_enrollment e
            join yr on yr.id = e.academic_year_id
            join public.section se on se.id = e.section_id
            join public.class c on c.id = se.class_id
           where e.student_id = p_student and c.school_id = p_school limit 1),
  live as (select st.* from public.staff st where st.left_on is null),
  chart as (select * from app.contact_chart(p_school))
  -- class teacher and subject teachers of the student's own section
  select 'For you', case when ta.is_class_teacher then 'Class teacher' else 'Subject teacher: ' || coalesce(sj.name, 'class') end,
         case when ta.is_class_teacher then 'Attendance, leave and day-to-day concerns' else 'Questions about ' || coalesce(sj.name, 'this subject') end,
         st.full_name, st.id, null::text, null::text, case when ta.is_class_teacher then 1 else 20 end
    from public.teacher_allotment ta
    join yr on yr.id = ta.academic_year_id
    join enr on enr.section_id = ta.section_id
    join live st on st.id = ta.staff_id
    left join public.subject sj on sj.id = ta.subject_id
  union all
  -- mentor
  select 'For you', 'Mentor', 'Guidance and academic progress', st.full_name, st.id, null, null, 2
    from public.student_mentor sm join live st on st.id = sm.staff_id where sm.student_id = p_student and sm.school_id = p_school
  union all
  -- HoD of the student's programme
  select 'For you', ch.role, ch.handles, ch.person, ch.staff_id, ch.unit, ch.campus, 4
    from chart ch
    join public.staff_position sp on sp.staff_id = ch.staff_id
    join public.position_title pt on pt.id = sp.title_id and pt.name = ch.role and pt.access_type = 'dept_head'
    join public.programme pr on pr.department_id = sp.department_id
    join enr on enr.programme_id = pr.id
   where (sp.ends_on is null or sp.ends_on >= (now() at time zone 'Asia/Kolkata')::date)
  union all
  -- warden, only for a student living in a hostel
  select 'For you', 'Warden', 'Hostel, outings and late returns', st.full_name, st.id, h.name, null, 5
    from public.hostel_allocation ha
    join public.hostel_room r on r.id = ha.room_id
    join public.hostel h on h.id = r.hostel_id
    join live st on st.id = h.warden_staff_id
   where ha.student_id = p_student and ha.to_date is null and h.school_id = p_school
  union all
  -- the institution's offices that matter to every student
  select 'Offices', ch.role, ch.handles, ch.person, ch.staff_id, ch.unit, ch.campus,
         case ch.role when 'Office' then 3 else 10 + ch.sort end
    from chart ch, sch
   where ch.role in ('Office', 'Head of the institution', 'Principal', 'ERP coordinator')
      or ch.grp = 'Leadership'
      or (sch.he and ch.handles in ('Exams, hall tickets and results', 'Student welfare, hostel and grievances', 'Fees, refunds and accounts'))
      or (not sch.he and ch.role = 'School nurse')
      or (ch.grp = 'Transport' and exists (select 1 from public.student_transport t where t.student_id = p_student));
$$;
revoke all on function app.contact_chain(bigint, bigint) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- The one call the app makes. for_student is set for a student/parent view
-- (a parent with two children gets each child's chain).
-- ---------------------------------------------------------------------------
create or replace function public.contacts_for_me()
returns table (for_student bigint, student_name text, grp text, role text, handles text, person text, staff_id bigint, unit text, campus text,
               work_email text, work_phone text, office_room text, hours text, sort int)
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
           c.work_email, c.work_phone, c.office_room, c.hours, ch.sort
      from (select distinct x as sid from app.my_owned_students() x) o
      join public.student stu on stu.id = o.sid
      cross join lateral app.contact_chain(v_school, o.sid) ch
      left join public.staff_contact_card c on c.staff_id = ch.staff_id;
end $$;
revoke all on function public.contacts_for_me() from public, anon;
grant execute on function public.contacts_for_me() to authenticated;

-- the institution's general office line, shown when someone has no card
create or replace function public.institution_contact()
returns table (name text, phone text, email text)
language sql stable security definer set search_path = '' as $$
  select s.name, s.phone, s.email from public.school s where s.id = public.current_school_id() and auth.uid() is not null;
$$;
revoke all on function public.institution_contact() from public, anon;
grant execute on function public.institution_contact() to authenticated;
