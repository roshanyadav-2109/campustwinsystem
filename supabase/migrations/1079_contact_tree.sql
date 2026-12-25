-- =============================================================================
-- 1079: "Who to contact" > Hierarchy as a multi-level organisation chart.
--   contact_tree(): ONE call with everything the chart is derived from (roles,
--   positions and their scopes, teaching allocation, departments, operations
--   units, product access), as one jsonb value so large institutions are never
--   cut off at the API's row limit. No "reports to" data is entered anywhere.
--   Visibility as before: staff see the institution; a student or parent gets
--   ONLY the people in their own child's chain (app.contact_chain) with name,
--   picture and gender (their phones still come from contacts_for_me, 0762).
--   Phones and emails come only from the contact card. Never another
--   institution (university: its university-level posts and each other
--   campus's head and offices).
-- =============================================================================

create or replace function public.contact_tree()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_school bigint := public.current_school_id();
  v_he boolean; v_uni bigint; v_org uuid; v_orgs uuid[]; v_mtitle text; v_year bigint; v_today date := (now() at time zone 'Asia/Kolkata')::date;
  j jsonb;
begin
  if v_school is null or auth.uid() is null then return null; end if;

  if app.my_staff_id() is null then
    if not exists (select 1 from app.my_owned_students() x) then return null; end if;
    select jsonb_build_object('mine', true, 'people', coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
             'id', st.id, 'n', st.full_name, 'g', st.gender, 'p', case when st.photo_path like 'https://%' then st.photo_path end))), '[]'))
      into j
      from public.staff st
     where st.left_on is null
       and st.id in (select ch.staff_id from app.my_owned_students() o(sid) cross join lateral app.contact_chain(v_school, o.sid) ch);
    return j;
  end if;

  select public.is_higher_ed(s.id), s.university_id, s.org_id, coalesce(nullif(btrim(s.management_title), ''), 'Management')
    into v_he, v_uni, v_org, v_mtitle from public.school s where s.id = v_school;
  -- HR, Accounts and Admissions may keep their own organisation under the same account
  select coalesce(array_agg(o.id), '{}') into v_orgs from core.organisation o
   where o.id = v_org or o.account_id = (select x.account_id from core.organisation x where x.id = v_org);
  -- colleges and universities: the current semester's year; schools: the current year
  select coalesce(
           case when v_he then (select sm.academic_year_id from public.semester sm where sm.school_id = v_school and sm.is_current limit 1) end,
           (select ay.id from public.academic_year ay where ay.school_id = v_school and ay.is_current limit 1))
    into v_year;

  with pos as (
    select sp.staff_id s, pt.access_type k, pt.name t, sp.department_id d, coalesce(sp.unit_id, dp.unit_id) u, sp.programme_id g,
           (pt.scope_level = 'university') uni,
           case when sp.school_id <> v_school and pt.scope_level <> 'university' then sp.school_id end c,
           case when sp.school_id <> v_school and pt.scope_level <> 'university' then coalesce(nullif(hs.short_name, ''), hs.name) end n,
           pt.sort o
      from public.staff_position sp
      join public.position_title pt on pt.id = sp.title_id
      join public.school hs on hs.id = sp.school_id
      left join public.department dp on dp.id = sp.department_id
     where sp.starts_on <= v_today and (sp.ends_on is null or sp.ends_on >= v_today)
       and pt.access_type not in ('confidential', 'evaluator', 'moderator', 'exam_centre', 'service')
       and (sp.school_id = v_school
            or (v_uni is not null and hs.university_id = v_uni
                and (pt.scope_level = 'university' or pt.access_type in ('head', 'deputy_head', 'registrar', 'exams_head', 'finance_head', 'student_affairs'))))
  ),
  here as (select st.id, st.role::text r, st.transport_head, st.medical_officer, st.erp_coordinator
             from public.staff st where st.school_id = v_school and st.left_on is null),
  -- the roles held without a position
  flags as (
    select h.id s, x.k, null::text t, null::bigint d, null::bigint u, null::bigint g, false uni, null::bigint c, null::text n, 500 o
      from here h
      cross join lateral (values
        (case h.r when 'management' then 'management' when 'principal' then 'principal' when 'office' then 'office' when 'transport' then 'driver' end),
        (case when h.transport_head then 'transport_head' end),
        (case when h.medical_officer then 'medical_officer' end),
        (case when h.erp_coordinator then 'erp_coordinator' end)) x(k)
     where x.k is not null
    union all
    select h.warden_staff_id, 'warden', null, null, null, null, false, null, h.name, 500 from ops.hostel h
     where h.school_id = v_school and h.warden_staff_id is not null
    union all
    select us.staff_id, 'unit', ou.kind, null, null, null, us.unit_role = 'head', null, ou.name, 500
      from ops.ops_unit_staff us join ops.ops_unit ou on ou.id = us.unit_id
     where us.school_id = v_school and ou.active and us.unit_role <> 'viewer' and not us.legacy
       and us.starts_on <= v_today and (us.ends_on is null or us.ends_on >= v_today)
    union all
    select g.staff_id, 'ops_head', g.role, null, null, null, false, null, null, 500 from ops.ops_role_grant g
     where g.school_id = v_school and g.starts_on <= v_today and (g.ends_on is null or g.ends_on >= v_today)
    union all
    select pm.staff_id, a.k, a.role, null, null, null, false, null, null, 500
      from (select 'admissions'::text k, rg.role::text role, rg.user_id from adm.role_grant rg where rg.org_id = any(v_orgs)
            union all select 'accounts', rg.role::text, rg.user_id from fin.role_grant rg where rg.org_id = any(v_orgs)
            union all select 'hr', rg.role::text, rg.user_id from hr.role_grant rg where rg.org_id = any(v_orgs)) a
      join public.person_membership pm on pm.user_id = a.user_id and pm.school_id = v_school and pm.staff_id is not null
  ),
  -- other campuses without a head position: the person who signs in as its principal
  campus_heads as (
    select st.id s, 'campus_principal'::text k, null::text t, null::bigint d, null::bigint u, null::bigint g, false uni, sc.id c,
           coalesce(nullif(sc.short_name, ''), sc.name) n, 500 o
      from public.school sc join public.staff st on st.school_id = sc.id and st.role::text = 'principal' and st.left_on is null
     where v_uni is not null and sc.university_id = v_uni and sc.id <> v_school
       and not exists (select 1 from pos p where p.c = sc.id and p.k = 'head')
  ),
  posts as (
    select p.* from pos p join public.staff st on st.id = p.s and st.left_on is null
    union all select f.* from flags f where f.s in (select id from here)
    union all select * from campus_heads
  ),
  -- this year's teaching, one row per person
  ta as (
    select t.staff_id s, t.section_id, t.is_class_teacher ct, sj.name subject, c.name || ' ' || se.name label, c.level, c.stage::text stage,
           coalesce(pr.department_id, co.department_id) dept
      from public.teacher_allotment t
      join public.section se on se.id = t.section_id
      join public.class c on c.id = se.class_id and c.school_id = v_school
      left join public.programme pr on pr.id = c.programme_id
      left join public.subject sj on sj.id = t.subject_id
      left join acad.course co on co.id = sj.course_id
     where t.academic_year_id = v_year and t.staff_id in (select id from here)
  ),
  teach as (
    select a.s,
           mode() within group (order by a.dept) d,
           (select jsonb_agg(jsonb_build_object('l', x.label, 'o', x.level, 's', x.stage) order by x.level, x.label)
              from (select distinct b.label, b.level, b.stage from ta b where b.s = a.s and b.ct) x) ct,
           (select jsonb_agg(y.subject order by y.n desc, y.subject)
              from (select b.subject, count(*) n from ta b where b.s = a.s and b.subject is not null group by b.subject) y) sub,
           (select jsonb_agg(z.label order by z.level, z.label)
              from (select distinct b.label, b.level from ta b where b.s = a.s and b.subject is not null) z) secs
      from ta a group by a.s
  ),
  ids as (select id from here union select s from posts),
  desg as (
    select distinct on (i.id) i.id, coalesce(l.hr_designation, hd.name) name
      from ids i
      join public.staff st on st.id = i.id
      left join core.link_staff l on l.staff_id = st.id and not coalesce(l.exited, false)
      left join hr.employee e on e.org_id = any(v_orgs) and st.email is not null and lower(e.email) = lower(st.email)
      left join hr.designation hd on hd.id = e.designation_id
     order by i.id, l.hr_designation nulls last, hd.name nulls last
  )
  select jsonb_build_object(
    'he', v_he,
    'mtitle', v_mtitle,
    'people', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
                 'id', st.id, 'n', st.full_name, 'g', st.gender, 'p', case when st.photo_path like 'https://%' then st.photo_path end,
                 'd', ds.name, 'ph', cc.work_phone, 'here', case when st.school_id = v_school then true end)) order by st.full_name, st.id), '[]')
                 from ids i join public.staff st on st.id = i.id
                 left join public.staff_contact_card cc on cc.staff_id = st.id
                 left join desg ds on ds.id = st.id),
    'posts', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
                 's', p.s, 'k', p.k, 't', p.t, 'd', p.d, 'u', p.u, 'g', p.g, 'uni', case when p.uni then true end, 'c', p.c, 'n', p.n))
                 order by p.o, p.t, p.s), '[]') from posts p),
    'teach', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('s', t.s, 'd', t.d, 'ct', t.ct, 'sub', t.sub, 'secs', t.secs))), '[]') from teach t),
    'units', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'parent', a.parent_id, 'name', a.name) order by a.name), '[]')
                from public.academic_unit a where a.school_id = v_school),
    'depts', (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'unit', d.unit_id, 'name', d.name) order by d.name), '[]')
                from public.department d where d.school_id = v_school),
    'programmes', (select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'dept', g.department_id, 'name', g.name) order by g.name), '[]')
                from public.programme g where g.school_id = v_school)
  ) into j;
  return j;
end $$;
revoke all on function public.contact_tree() from public, anon;
grant execute on function public.contact_tree() to authenticated;

notify pgrst, 'reload schema';
