-- The investor demo's switcher list (sandbox.demo_switch, made by after-seed.sql; eternity-plans/investor-demo.md): for each
-- edition (University = Vidyanidhi University Jaipur campus, College = Vidyanidhi College of Science Udaipur, which runs its own
-- exams, School = Vidyanidhi Public School Jaipur), each product and each role, the demo account it signs in as and where it
-- lands. Run by demo.sh after demo-logins.sql (seed, or `demo.sh logins`). DEMO DATABASE ONLY.
-- Like demo-logins.sql: only .test QA addresses are written here; anyone else (the VC, the IT coordinator, an office login on
-- a real domain) is looked up, so no personal address is kept in the repository. A row whose login does not exist is left out.
\set ON_ERROR_STOP on
begin;

-- the institution's organisation in a product (each product has its own, named like the institution, in the same account)
create or replace function pg_temp.org_of(p_slug text, p_product text) returns uuid language sql stable as $$
  select o2.id from public.school sc join core.organisation o on o.id = sc.org_id
    join core.organisation o2 on o2.account_id = o.account_id and o2.name = sc.name
    join core.subscription s on s.org_id = o2.id and s.product_code = p_product
  where sc.slug = p_slug order by (o2.id = o.id) desc, o2.created_at limit 1 $$;

-- 1. An exam cell login at the university campus and the college (1004: in colleges and universities the exam cell is its own
--    office), made the way Settings > Roles and positions makes it, if the copy has none yet.
do $ec$
declare r record; v_school bigint; v_staff bigint; v_title bigint; v_uid uuid;
begin
  if to_regprocedure('public.exam_cell_account_create(text, text)') is null then return; end if;
  for r in select * from (values ('qa-vnu-jaipur', 'examcell@qa-vnu-jaipur.qa.campustwin.test'),
                                 ('qa-vcs-udaipur', 'examcell@qa-vcs-udaipur.qa.campustwin.test')) t(slug, email) loop
    select id into v_school from public.school where slug = r.slug;
    continue when v_school is null;
    continue when exists (select 1 from public.staff_position sp join public.position_title t on t.id = sp.title_id
                          join public.staff st on st.id = sp.staff_id join auth.users u on lower(u.email) = lower(st.email)
                          where sp.school_id = v_school and t.access_type = 'exams_head' and sp.ends_on is null);
    select id into v_title from public.position_title where school_id = v_school and lower(name) = 'exam cell';
    if v_title is null then
      insert into public.position_title (school_id, name, access_type, scope_level, active, sort) values (v_school, 'Exam Cell', 'exams_head', 'campus', true, 15) returning id into v_title;
    end if;
    select id into v_staff from public.staff where school_id = v_school and lower(email) = r.email;
    if v_staff is null then
      insert into public.staff (school_id, full_name, email, role) values (v_school, 'Exam Cell', r.email, 'support') returning id into v_staff;
    end if;
    if not exists (select 1 from public.staff_position where staff_id = v_staff and title_id = v_title and ends_on is null) then
      insert into public.staff_position (school_id, staff_id, title_id) values (v_school, v_staff, v_title);
    end if;
    select id into v_uid from auth.users where lower(email) = r.email;
    if v_uid is null then
      insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
      values (gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', r.email, now(),
              '{"provider":"email","providers":["email"]}'::jsonb, jsonb_build_object('full_name', 'Exam Cell'), now(), now()) returning id into v_uid;
    end if;
    update auth.users set confirmation_token = coalesce(confirmation_token, ''), recovery_token = coalesce(recovery_token, ''),
           email_change_token_new = coalesce(email_change_token_new, ''), email_change = coalesce(email_change, ''),
           email_change_token_current = coalesce(email_change_token_current, ''), phone_change = coalesce(phone_change, ''),
           phone_change_token = coalesce(phone_change_token, ''), reauthentication_token = coalesce(reauthentication_token, '')
     where id = v_uid;
    insert into public.profile (id, role, full_name, school_id, staff_id) values (v_uid, 'staff', 'Exam Cell', v_school, v_staff)
    on conflict (id) do update set role = 'staff', school_id = excluded.school_id, staff_id = excluded.staff_id;
  end loop;
end $ec$;

-- 2. A student who can open Placement: the placement office's record of a final-year student linked to their CampusTwin login
--    (what "Claim your record" does), at the university campus and the college.
do $plc$
declare r record; v_org uuid; v_sid bigint; v_uid uuid;
begin
  if to_regclass('plc.student') is null then return; end if;
  for r in select * from (values ('qa-vnu-jaipur'), ('qa-vcs-udaipur')) t(slug) loop
    v_org := pg_temp.org_of(r.slug, 'placement');
    continue when v_org is null or exists (select 1 from plc.student where org_id = v_org and user_id is not null and erased_at is null);
    select p.id, u.id into v_sid, v_uid from plc.student p join auth.users u on lower(u.email) = lower(p.email)
      where p.org_id = v_org and p.erased_at is null and p.status = 'active' and u.email like '%.test'
      order by (select count(*) from plc.application a where a.student_id = p.id) desc, p.cgpa desc nulls last, p.email limit 1;
    if v_sid is not null and not exists (select 1 from plc.student where org_id = v_org and user_id = v_uid) then
      update plc.student set user_id = v_uid, linked_at = now() where id = v_sid;
    end if;
  end loop;
end $plc$;

-- 3. The list.
-- a position holder at the institution (access type, or a title name pattern)
create or replace function pg_temp.holder(p_slug text, p_access text, p_title text default null) returns text language sql stable as $$
  select u.email from public.staff_position sp join public.position_title t on t.id = sp.title_id join public.staff st on st.id = sp.staff_id
    join public.school s on s.id = sp.school_id join auth.users u on lower(u.email) = lower(st.email)
  where s.slug = p_slug and sp.ends_on is null and (p_access is null or t.access_type::text = p_access) and (p_title is null or t.name ilike p_title)
  order by (u.email like '%.test') desc, sp.id limit 1 $$;
create or replace function pg_temp.staff_of(p_slug text, p_role text) returns text language sql stable as $$
  select u.email from public.staff st join public.school s on s.id = st.school_id join auth.users u on lower(u.email) = lower(st.email)
  where s.slug = p_slug and st.role::text = p_role and st.left_on is null order by (u.email like '%.test') desc, st.id limit 1 $$;
-- a senior student: most published semesters, a backlog first (Results, backlogs and transcripts all have something to show)
create or replace function pg_temp.senior(p_slug text) returns text language sql stable as $$
  select u.email from public.profile p join public.school s on s.id = p.school_id join auth.users u on u.id = p.id
    join public.student st on st.school_id = s.id and lower(st.email) = lower(u.email)
  where s.slug = p_slug and p.role = 'student' and u.email like '%.test'
  order by (select count(*) from exam.semester_result r where r.student_id = st.id) desc,
           (select coalesce(max(r.backlogs), 0) from exam.semester_result r where r.student_id = st.id) desc, u.email limit 1 $$;
-- the parent with the most children at the institution
create or replace function pg_temp.parent_of(p_slug text) returns text language sql stable as $$
  select u.email from public.profile p join public.school s on s.id = p.school_id join auth.users u on u.id = p.id
    join public.guardian g on g.school_id = s.id and lower(g.email) = lower(u.email) join public.guardian_student gs on gs.guardian_id = g.id
  where s.slug = p_slug and p.role = 'guardian' and u.email like '%.test'
  group by u.email order by count(distinct gs.student_id) desc, u.email limit 1 $$;
-- someone holding a product role in the organisation, the institution's own office login first
create or replace function pg_temp.granted(p_schema text, p_org uuid, p_role text, p_slug text) returns text language plpgsql stable as $$
declare v text;
begin
  if p_org is null then return null; end if;
  execute format('select u.email from %I.role_grant g join auth.users u on u.id = g.user_id where g.org_id = $1 and g.role = $2
                  order by (lower(u.email) = lower(coalesce(pg_temp.staff_of($3, ''office''), ''''))) desc, (u.email like ''%%.test'') desc, g.granted_at limit 1', p_schema)
    into v using p_org, p_role, p_slug;
  return v;
end $$;
create or replace function pg_temp.plc_student(p_org uuid) returns text language sql stable as $$
  select u.email from plc.student p join auth.users u on u.id = p.user_id where p.org_id = p_org and p.erased_at is null order by p.linked_at limit 1 $$;
create or replace function pg_temp.main_admin() returns text language sql stable as $$
  select u.email from core.institution_account a join auth.users u on u.id = a.main_admin_user_id
  where a.name like 'Vidyanidhi Education Group%' order by a.created_at limit 1 $$;
create or replace function pg_temp.it_coordinator() returns text language sql stable as $$
  select u.email from core.it_coordinator c join auth.users u on u.id = c.user_id order by c.granted_at limit 1 $$;
create or replace function pg_temp.go(p_org uuid) returns text language sql immutable as $$ select case when p_org is null then '/' else '/go?org=' || p_org end $$;

delete from sandbox.demo_switch;
with e (edition, slug) as (values ('university', 'qa-vnu-jaipur'), ('college', 'qa-vcs-udaipur'), ('school', 'qa-vps-jaipur')),
o as (select e.*, pg_temp.org_of(slug, 'finance') fin, pg_temp.org_of(slug, 'hr') hr, pg_temp.org_of(slug, 'alumni') alum,
             pg_temp.org_of(slug, 'placement') plc,
             (select o.id from core.organisation o join core.subscription s on s.org_id = o.id and s.product_code = 'hr'
               where o.kind = 'trust' and o.name like 'Vidyanidhi Education Group%' limit 1) hr_group from e),
wanted (edition, product, role_key, label, note, email, host, path, sort, is_default) as (
  -- CampusTwin
  select edition, 'campustwin', 'head', case edition when 'university' then 'Vice Chancellor' else 'Principal' end,
         case edition when 'university' then 'Head of the university: every campus, results, approvals' else 'Head of the institution: the whole picture, approvals' end,
         case edition when 'university' then pg_temp.holder(slug, 'head') else pg_temp.staff_of(slug, 'principal') end, slug, '/dashboard', 10, edition = 'university' from o
  union all select edition, 'campustwin', 'registrar', 'Registrar', 'University administration', pg_temp.holder(slug, 'registrar'), slug, '/dashboard', 12, false from o where edition = 'university'
  union all select edition, 'campustwin', 'dean', 'Dean', 'Faculty-wide view', pg_temp.holder(slug, null, 'dean%'), slug, '/dashboard', 14, false from o where edition <> 'school'
  union all select edition, 'campustwin', 'hod', 'Head of Department', 'The department''s classes, faculty, attendance and results',
         case edition when 'university' then 'aditi.jain@qa-vnu-jaipur.qa.campustwin.test' else 'sai.purohit@qa-vcs-udaipur.qa.campustwin.test' end, slug, '/dashboard', 20, false from o where edition <> 'school'
  union all select edition, 'campustwin', 'exam_cell', 'Exam cell', 'Papers, hall tickets, seating, scripts and results', pg_temp.holder(slug, 'exams_head'), slug, '/dashboard', 25, false from o where edition <> 'school'
  union all select edition, 'campustwin', 'faculty', case edition when 'school' then 'Teacher' else 'Faculty' end, 'Timetable, attendance, marks for allotted classes',
         case edition when 'university' then 'pranav.mishra@qa-vnu-jaipur.qa.campustwin.test' when 'college' then 'priya.mishra@qa-vcs-udaipur.qa.campustwin.test'
              else 'bhavna.goyal@qa-vps-jaipur.qa.campustwin.test' end, slug, '/dashboard', 30, false from o
  union all select edition, 'campustwin', 'mentor', case edition when 'school' then 'Class teacher' else 'Faculty mentor' end,
         case edition when 'school' then 'Their own class: attendance, homework, report cards' else 'Mentees: attendance, results, backlogs' end,
         case edition when 'university' then 'kavya.verma@qa-vnu-jaipur.qa.campustwin.test' when 'college' then 'tejas.gupta@qa-vcs-udaipur.qa.campustwin.test'
              else 'garima.chauhan@qa-vps-jaipur.qa.campustwin.test' end, slug, '/dashboard', 32, false from o
  union all select edition, 'campustwin', 'student', 'Student', case edition when 'school' then 'Timetable, homework, marks, fees' else 'A senior: results, backlogs, transcripts, fees' end,
         case edition when 'school' then 'mansi.singhal@qa-vps-jaipur.qa.campustwin.test' else pg_temp.senior(slug) end, slug, '/dashboard', 40, false from o
  union all select edition, 'campustwin', 'parent', 'Parent', 'Each child''s attendance, marks and fees in one place',
         case edition when 'school' then coalesce((select u.email from auth.users u where u.email = 'abhishek.soni@qa-vps-jaipur.qa.campustwin.test'), pg_temp.parent_of(slug)) else pg_temp.parent_of(slug) end,
         slug, '/dashboard', 42, false from o
  union all select edition, 'campustwin', 'office', 'Office', 'Admissions, students, fees, certificates', pg_temp.staff_of(slug, 'office'), slug, '/dashboard', 50, false from o
  -- the IT coordinator has no CampusTwin login of their own: their home is the IT page in Finance (0973)
  union all select edition, 'campustwin', 'it', 'IT coordinator', 'Settings, sign-in help and issues across products (no data; opens in Finance)', pg_temp.it_coordinator(), 'finance',
         case when fin is null then '/it' else pg_temp.go(fin) || '&next=/it' end, 60, false from o
  union all select edition, 'campustwin', 'main_admin', 'Main admin', 'The group account: institutions, products, users (opens in Finance)', pg_temp.main_admin(), 'finance', '/', 70, false from o
  -- Finance
  union all select edition, 'finance', 'group_head', 'Group finance head', 'All the group''s books; opens this institution''s', 'office@vidyanidhi-group.qa.campustwin.test', 'finance', pg_temp.go(fin), 10, false from o
  union all select edition, 'finance', 'accountant', 'Accountant', 'This institution''s books: fees, vouchers, bank', pg_temp.granted('fin', fin, 'accountant', slug), 'finance', pg_temp.go(fin), 20, false from o
  -- HRMS
  union all select edition, 'hr', 'hr_admin', 'HR admin', 'Employees, attendance, leave, payroll and payslips', pg_temp.granted('hr', hr, 'hr_head', slug), 'hrms', pg_temp.go(hr), 10, false from o
  union all select edition, 'hr', 'group_hr', 'Group HR head', 'The group office''s HR', 'office@vidyanidhi-group.qa.campustwin.test', 'hrms', pg_temp.go(hr_group), 15, false from o
  union all select edition, 'hr', 'employee', 'Employee self-service', 'A teacher: payslips, leave, attendance',
         case edition when 'university' then 'pranav.mishra@qa-vnu-jaipur.qa.campustwin.test' when 'college' then 'priya.mishra@qa-vcs-udaipur.qa.campustwin.test'
              else 'garima.chauhan@qa-vps-jaipur.qa.campustwin.test' end, 'hrms', pg_temp.go(hr), 20, false from o
  -- Alumni and Placement (colleges and universities)
  union all select edition, 'alumni', 'alumni_office', 'Alumni office', 'Directory, events, giving, mentoring', pg_temp.granted('alum', alum, 'office_admin', slug), 'alumni', pg_temp.go(alum), 10, false from o where alum is not null
  union all select edition, 'placement', 'tpo', 'Placement officer', 'Companies, drives, applications, offers', pg_temp.granted('plc', plc, 'tpo_head', slug), 'placement', pg_temp.go(plc), 10, false from o where plc is not null
  union all select edition, 'placement', 'student', 'Student', 'Drives open to them, applications, offers', pg_temp.plc_student(plc), 'placement', pg_temp.go(plc), 20, false from o where plc is not null
)
insert into sandbox.demo_switch (edition, product, role_key, label, note, email, host, path, sort, is_default)
select w.edition, w.product, w.role_key, w.label, w.note, w.email, w.host, w.path, w.sort, w.is_default
from wanted w
where w.email is not null and exists (select 1 from auth.users u where lower(u.email) = lower(w.email));

-- Placement and Alumni on the one-click page too (sandbox.demo_login), the college ones of the switcher
delete from sandbox.demo_login where role in ('Placement officer', 'Alumni office');
insert into sandbox.demo_login (sort, role, label, email, host, path)
select case d.role_key when 'tpo' then 96 else 97 end, d.label,
       case d.role_key when 'tpo' then 'Vidyanidhi College of Commerce, Jaipur: drives, companies, offers' else 'Vidyanidhi College of Commerce, Jaipur: members, events, giving' end, d.email, d.host, d.path
from sandbox.demo_switch d where d.edition = 'college' and d.role_key in ('tpo', 'alumni_office') and d.email <> '';
commit;
