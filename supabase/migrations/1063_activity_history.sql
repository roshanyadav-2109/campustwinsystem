-- 1063 Activity (owner, 25 Dec 2026): every person sees their own history of actions from their first sign-in, and people
-- higher up see the people below them. Actions only: sign-ins (and failed sign-ins of their own account), sign-outs,
-- changes, submissions, downloads, exports, refusals. Page views never show. IP, browser and country show on sign-in rows
-- only. Who sees whom (never upward or sideways outside their area):
--   everyone            their own history
--   class teacher       the students of the sections they are class teacher of (this year)
--   HoD / dean          the teachers and students of their department(s) (colleges and universities)
--   principal, head, management, IT coordinator, main admin   everyone in the institution (this campus)
--   parents             only their own (never their child's)
-- The office's Access log (Settings) is unchanged.
-- Retention: sign-ins and actions are kept while the person is at the institution and for a year after they leave
-- (today's months-based clean-up now only removes them for people gone over a year, page views, and rows with no person).
-- Nothing is deleted by this migration. Self-test (dry run, rolled back): scripts/test-1063.sql
begin;

-- own history across every campus, and a person's history on this campus, both read newest first
create index if not exists access_event_person_at on audit.access_event (actor_id, at desc, id desc) where actor_id is not null;
-- the nightly clean-up of rows with no person (failed sign-ins for unknown emails, system changes)
create index if not exists access_event_no_person on audit.access_event (school_id, at) where actor_id is null;

-- homework submissions were not in the log: a student's "Submitted homework" and the teacher's check now are
do $$ begin
  if to_regclass('acad.homework_submission') is not null then
    drop trigger if exists trg_log_change on acad.homework_submission;
    create trigger trg_log_change after insert or update or delete on acad.homework_submission
      for each row execute function public.log_change('Homework submission');
  end if;
end $$;

-- ------------------------------------------------------------ who the caller may look at
-- The people (sign-in accounts) on the caller's campus whose activity the caller may open. Self not included.
create or replace function app.activity_people_set()
returns table (user_id uuid, role text, student_id bigint, staff_id bigint, guardian_id bigint)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_me uuid := auth.uid(); v_school bigint := public.current_school_id();
  v_all boolean; v_staff bigint; v_year bigint; v_depts bigint[];
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if v_me is null or v_school is null then return; end if;
  v_all := coalesce(app.is_main_admin_here(), false) or coalesce(app.is_erp_coordinator(), false)
        or coalesce(app.my_staff_role()::text in ('principal', 'management'), false) or coalesce(app.is_head(), false);
  v_staff := app.my_staff_id();
  v_year := app.current_year_id();
  -- departments the caller heads (HoD) or is dean over; empty outside colleges and universities
  v_depts := case when v_all or v_staff is null then '{}'::bigint[]
                  else array(select app.my_headed_departments() union select app.my_dean_departments()) end;
  return query
    select distinct m.user_id, m.role, m.student_id, m.staff_id, m.guardian_id
      from public.person_membership m
     where m.school_id = v_school and m.user_id <> v_me
       and (v_all
         -- class teacher: students of their sections this year
         or (m.role = 'student' and v_staff is not null and m.student_id in (
               select e.student_id from public.student_enrollment e
                 join public.teacher_allotment ta on ta.section_id = e.section_id
                where ta.staff_id = v_staff and ta.is_class_teacher and ta.academic_year_id = v_year and e.academic_year_id = v_year))
         -- HoD / dean: students of the department's programmes this year
         or (m.role = 'student' and cardinality(v_depts) > 0 and m.student_id in (
               select e.student_id from public.student_enrollment e
                 join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id
                 join public.programme g on g.id = c.programme_id
                where e.academic_year_id = v_year and g.department_id = any(v_depts)))
         -- HoD / dean: teachers placed in the department, or teaching its sections this year
         or (m.role = 'staff' and cardinality(v_depts) > 0 and (
               m.staff_id in (select sp.staff_id from public.staff_position sp
                               where sp.school_id = v_school and sp.department_id = any(v_depts)
                                 and sp.starts_on <= v_today and (sp.ends_on is null or sp.ends_on >= v_today))
            or m.staff_id in (select ta.staff_id from public.teacher_allotment ta
                                join public.section sec on sec.id = ta.section_id join public.class c on c.id = sec.class_id
                                join public.programme g on g.id = c.programme_id
                               where ta.academic_year_id = v_year and g.department_id = any(v_depts)))));
end $$;
revoke all on function app.activity_people_set() from public, anon, authenticated;

-- ------------------------------------------------------------ a person's history
-- p_person null = the caller's own history (every campus); otherwise a person the caller may see (this campus only).
create or replace function public.activity_of(p_person uuid default null, p_before timestamptz default null,
                                              p_before_id bigint default null, p_limit int default 100)
returns table (id bigint, at timestamptz, kind text, action text, entity text, label text, fields text[], detail jsonb,
               ok boolean, ip text, ua text, country text, device text, about text)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_me uuid := auth.uid(); v_who uuid; v_school bigint; v_email text; v_schools bigint[];
  v_lim int := least(greatest(coalesce(p_limit, 100), 1), 500);
begin
  if v_me is null then raise exception 'Sign in to see activity' using errcode = '42501'; end if;
  v_who := coalesce(p_person, v_me);
  if v_who <> v_me then
    v_school := public.current_school_id();
    if v_school is null or not exists (select 1 from app.activity_people_set() s where s.user_id = v_who) then
      raise exception 'You cannot see this person''s activity' using errcode = '42501';
    end if;
    v_schools := array[v_school];
  else
    v_schools := array(select m.school_id from public.person_membership m where m.user_id = v_me);
  end if;
  select lower(u.email::text) into v_email from auth.users u where u.id = v_who;
  return query
    with ev as (
      (select e.* from audit.access_event e
        where e.actor_id = v_who and e.kind <> 'view'
          and (v_school is null or e.school_id = v_school)
          and (p_before is null or e.at < p_before or (p_before_id is not null and e.at = p_before and e.id < p_before_id))
        order by e.at desc, e.id desc limit v_lim)
      union all
      -- failed sign-ins of their own account before the account was known (logged by email, no person)
      (select e.* from audit.access_event e
        where v_email is not null and e.actor_id is null and e.kind = 'sign_in_failed' and not e.ok and e.email = v_email
          and e.school_id = any(v_schools)
          and (p_before is null or e.at < p_before or (p_before_id is not null and e.at = p_before and e.id < p_before_id))
        order by e.at desc, e.id desc limit v_lim))
    select ev.id, ev.at, ev.kind, ev.action, ev.entity, ev.label,
           case when jsonb_typeof(ev.diff) = 'object' then array(select jsonb_object_keys(ev.diff)) else '{}'::text[] end,
           -- only harmless parts of the detail: row counts and refusal reasons, never values
           nullif(jsonb_strip_nulls(jsonb_build_object('rows', ev.detail -> 'rows', 'reason', ev.detail ->> 'reason')), '{}'::jsonb),
           ev.ok,
           case when ev.kind in ('sign_in', 'sign_in_failed') then host(ev.ip) end,
           case when ev.kind in ('sign_in', 'sign_in_failed') then ev.ua end,
           case when ev.kind in ('sign_in', 'sign_in_failed') then ev.country end,
           case when ev.kind in ('sign_in', 'sign_in_failed') then ev.device end,
           -- the homework a submission belongs to, for "Submitted homework: <title>"
           case when ev.entity = 'Homework submission' and ev.entity_id ~ '^[0-9]{1,18}$' then
             (select h.title from acad.homework_submission s join acad.homework h on h.id = s.homework_id where s.id = ev.entity_id::bigint) end
      from ev
     order by ev.at desc, ev.id desc
     limit v_lim;
end $$;
revoke all on function public.activity_of(uuid, timestamptz, bigint, int) from public, anon;
grant execute on function public.activity_of(uuid, timestamptz, bigint, int) to authenticated;

-- ------------------------------------------------------------ the person picker
-- Each person once, with the group they are filtered by: their class this year (students), their department (staff in
-- colleges), Staff, Parents, or Former students.
create or replace function app.activity_people_rows()
returns table (user_id uuid, name text, who text, grp text, grp_label text, code text)
language sql stable security definer set search_path = '' as $$
  with ps as (select * from app.activity_people_set()),
  y as (select app.current_year_id() id),
  r as (
    select ps.user_id, st.full_name name, 'staff' who,
           coalesce('d' || d.id, 'staff') grp, coalesce(d.name, 'Staff') grp_label, st.employee_code code, 0 pick
      from ps join public.staff st on st.id = ps.staff_id
      left join lateral (select dd.id, dd.name from public.staff_position sp join public.department dd on dd.id = sp.department_id
                          where sp.staff_id = st.id and sp.starts_on <= (now() at time zone 'Asia/Kolkata')::date
                            and (sp.ends_on is null or sp.ends_on >= (now() at time zone 'Asia/Kolkata')::date)
                          order by sp.id limit 1) d on true
     where ps.role = 'staff'
    union all
    select ps.user_id, su.full_name, 'student',
           coalesce('c' || c.id, 'left'), coalesce(c.name, 'Former students'), su.admission_no, 1
      from ps join public.student su on su.id = ps.student_id
      left join lateral (select cc.id, cc.name from public.student_enrollment e join public.section sec on sec.id = e.section_id
                           join public.class cc on cc.id = sec.class_id
                          where e.student_id = su.id and e.academic_year_id = (select y.id from y) limit 1) c on true
     where ps.role = 'student'
    union all
    select ps.user_id, g.full_name, 'parent', 'parents', 'Parents', null, 2
      from ps join public.guardian g on g.id = ps.guardian_id
     where ps.role = 'guardian')
  select distinct on (r.user_id) r.user_id, coalesce(nullif(r.name, ''), 'Unnamed'), r.who, r.grp, r.grp_label, r.code
    from r order by r.user_id, r.pick;
$$;
revoke all on function app.activity_people_rows() from public, anon, authenticated;

-- p_person: one person (the page's title when their history is open). The four-argument draft existed on the sandbox only.
drop function if exists public.activity_people(text, text, int, int);
create or replace function public.activity_people(p_q text default null, p_group text default null,
                                                  p_limit int default 50, p_offset int default 0, p_person uuid default null)
returns table (user_id uuid, name text, who text, grp text, grp_label text, total bigint)
language sql stable security definer set search_path = '' as $$
  select p.user_id, p.name, p.who, p.grp, p.grp_label, count(*) over ()
    from app.activity_people_rows() p
   where (p_group is null or p.grp = p_group) and (p_person is null or p.user_id = p_person)
     and (nullif(btrim(p_q), '') is null or p.name ilike '%' || btrim(p_q) || '%' or p.code ilike btrim(p_q) || '%')
   order by p.name, p.user_id
   limit least(greatest(coalesce(p_limit, 50), 1), 200) offset greatest(coalesce(p_offset, 0), 0);
$$;

-- The groups to filter the picker by. Empty = the caller sees only their own history (no picker).
create or replace function public.activity_groups()
returns table (grp text, grp_label text, n bigint)
language sql stable security definer set search_path = '' as $$
  select p.grp, p.grp_label, count(*) from app.activity_people_rows() p
   group by p.grp, p.grp_label
   order by case p.grp when 'staff' then 1 when 'parents' then 2 when 'left' then 3 else 0 end, p.grp_label;
$$;
revoke all on function public.activity_people(text, text, int, int, uuid), public.activity_groups() from public, anon;
grant execute on function public.activity_people(text, text, int, int, uuid), public.activity_groups() to authenticated;

-- ------------------------------------------------------------ retention
-- Still at the institution, or left less than a year ago. Unknown leaving dates count as still here (keep more, never less).
create or replace function app.activity_present(p_user uuid, p_school bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.person_membership m
      left join public.staff st on m.role = 'staff' and st.id = m.staff_id
      left join public.student su on m.role = 'student' and su.id = m.student_id
     where m.user_id = p_user and m.school_id = p_school
       and case m.role
             when 'staff' then st.left_on is null or st.left_on > current_date - 365
             when 'student' then su.left_on is null or su.left_on > current_date - 365
             -- a parent stays while any of their children does
             when 'guardian' then exists (select 1 from public.guardian_student gs join public.student c on c.id = gs.student_id
                                            where gs.guardian_id = m.guardian_id and (c.left_on is null or c.left_on > current_date - 365))
             else true end);
$$;
revoke all on function app.activity_present(uuid, bigint) from public, anon, authenticated;

-- Nightly job (live definition from 0532, retention changed). A row goes only when today's months rule would remove it AND
-- it is a page view, has no person, or belongs to someone gone over a year. So this keeps more than before, never less.
create or replace function public.run_access_log() returns text
language plpgsql security definer set search_path = '' as $$
declare v_rows int; v_del int := 0; v_n int; r record; v_old regclass; v_gone uuid[];
begin
  perform app.access_ensure_partitions();
  v_rows := public.access_rollup((now() at time zone 'Asia/Kolkata')::date - 1);
  perform set_config('access.purge', 'on', true);
  for r in select s.id, coalesce(st.keep_changes_months, 24) kc, coalesce(st.keep_views_months, 12) kv
             from public.school s left join audit.access_log_setting st on st.school_id = s.id loop
    -- page views and rows with no person: today's rule
    with gone as (
      delete from audit.access_event e
       where (e.id, e.at) in (
         (select x.id, x.at from audit.access_event x
           where x.school_id = r.id and x.kind = 'view' and x.at < now() - interval '3 months' and x.at < now() - make_interval(months => r.kv)
           limit 5000)
         union all
         (select x.id, x.at from audit.access_event x
           where x.school_id = r.id and x.actor_id is null and x.at < now() - interval '3 months'
             and ((x.kind in ('view', 'sign_in', 'sign_out', 'refused') and x.at < now() - make_interval(months => r.kv))
               or x.at < now() - make_interval(months => r.kc))
           limit 5000))
      returning 1)
    select count(*) into v_n from gone;
    v_del := v_del + v_n;
    -- people gone over a year: their accounts here no longer count, or (account removed) nothing from them for a year
    v_gone := array(
      select m.user_id from public.person_membership m where m.school_id = r.id group by m.user_id
      having not app.activity_present(m.user_id, r.id)
      union
      select a.actor_id from audit.access_daily a
       where a.school_id = r.id and a.actor_id is not null
         and not exists (select 1 from public.person_membership m where m.user_id = a.actor_id and m.school_id = r.id)
       group by a.actor_id having max(a.day) < current_date - 365);
    if cardinality(v_gone) > 0 then
      with gone as (
        delete from audit.access_event e
         where (e.id, e.at) in (select x.id, x.at from audit.access_event x
                           where x.school_id = r.id and x.actor_id = any(v_gone) and x.at < now() - interval '3 months'
                             and ((x.kind in ('view', 'sign_in', 'sign_out', 'refused') and x.at < now() - make_interval(months => r.kv))
                               or x.at < now() - make_interval(months => r.kc))
                           limit 5000)
        returning 1)
      select count(*) into v_n from gone;
      v_del := v_del + v_n;
    end if;
  end loop;
  -- whole months older than 7 years are dropped only once nobody still kept has a row in them
  -- (partitions sit in audit or public, see access_ensure_partitions)
  for v_old in select c.oid::regclass from pg_inherits i join pg_class c on c.oid = i.inhrelid
                where i.inhparent = 'audit.access_event'::regclass and c.relname ~ '^access_event_[0-9]{4}_[0-9]{2}$'
                  and to_date(substr(c.relname, 14), 'YYYY_MM') < (now() - interval '7 years')::date loop
    execute format('select count(*) from (select distinct x.actor_id, x.school_id from %s x where x.actor_id is not null and x.kind <> ''view'') p
                     where app.activity_present(p.actor_id, p.school_id)', v_old) into v_n;
    if v_n = 0 then execute format('drop table %s', v_old); end if;
  end loop;
  delete from audit.access_daily where day < (now() - interval '7 years')::date;
  return format('rolled up %s, removed %s', v_rows, v_del);
end $$;
revoke all on function public.run_access_log() from public, anon, authenticated;
grant execute on function public.run_access_log() to service_role;

commit;
