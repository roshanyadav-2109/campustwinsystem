-- 0291: the database side of 2-step sign-in. A session that signed in with email + password (Supabase "amr" method
-- password) must have passed its second step (aal2 by authenticator code, or a core.second_step_done row for a
-- passkey) before any school data is visible. Google / Microsoft sessions (method oauth) are unaffected; so are demo
-- accounts (app_metadata.demo = true, set by the server only). Done once, in the helpers every row-security policy is
-- built on: while a second step is pending they answer "nobody", so a password used directly against the REST API
-- reads nothing.
begin;

create or replace function app.second_step_pending() returns boolean
language sql stable security definer set search_path = '' as $$
  select case
    when j is null then false
    when j ->> 'aal' = 'aal2' then false
    when j -> 'app_metadata' ->> 'demo' = 'true' then false
    when jsonb_typeof(j -> 'amr') <> 'array' then false
    when not exists (select 1 from jsonb_array_elements(j -> 'amr') a where a ->> 'method' = 'password') then false
    else not exists (select 1 from core.second_step_done d where d.session_id = nullif(j ->> 'session_id', '')::uuid)
  end
  from (select auth.jwt() as j) x
$$;
revoke all on function app.second_step_pending() from public;
grant execute on function app.second_step_pending() to anon, authenticated, service_role;

create or replace function public.current_school_id() returns bigint
language sql stable security definer set search_path to 'public' as $$
  select coalesce(
    (select case
       -- university central admins: their own campus switch, unchanged
       when p.university_id is not null then coalesce(p.active_campus_id, p.school_id)
       else coalesce((select m.school_id from public.current_membership() m), coalesce(p.active_campus_id, p.school_id))
     end
     from public.profile p where p.id = auth.uid()),
    (select app.support_school_id() where not exists (select 1 from public.profile p2 where p2.id = auth.uid())))
  where not app.second_step_pending();
$$;

create or replace function public.current_university_id() returns bigint
language sql stable security definer set search_path to 'public' as $$
  select university_id from public.profile where id = auth.uid() and not app.second_step_pending()
$$;

create or replace function public.university_school_ids() returns setof bigint
language sql stable security definer set search_path to 'public' as $$
  select s.id from public.school s
  where s.university_id is not null
    and s.university_id = (select p.university_id from public.profile p where p.id = auth.uid())
    and not app.second_step_pending()
$$;

create or replace function public.current_membership() returns setof public.person_membership
language sql stable security definer set search_path to '' as $$
  with p as (select school_id, role::text as role from public.profile where id = auth.uid()),
       target as (select coalesce(public.requested_school_id(), (select school_id from p)) as school_id)
  select m.* from public.person_membership m
  where m.user_id = auth.uid() and m.school_id = (select school_id from target) and not app.second_step_pending()
  order by case
    when m.school_id = (select school_id from p) and m.role = (select role from p) then 0
    when m.role = 'staff' then 1 when m.role = 'guardian' then 2 else 3 end
  limit 1;
$$;

create or replace function app.my_role() returns public.profile_role
language sql stable security definer set search_path to '' as $$
  select coalesce((select m.role::public.profile_role from public.current_membership() m), (select p.role from public.profile p where p.id = auth.uid()))
  where not app.second_step_pending();
$$;

create or replace function app.my_staff_id() returns bigint
language sql stable security definer set search_path to '' as $$
  select coalesce((select m.staff_id from public.current_membership() m),
                  (select p.staff_id from public.profile p where p.id = auth.uid() and p.university_id is not null))
  where not app.second_step_pending();
$$;

create or replace function app.me_student() returns bigint
language sql stable security definer set search_path to '' as $$
  select student_id from public.profile where id = auth.uid() and role = 'student' and not app.second_step_pending();
$$;

-- existing demo accounts: marked so the gate lets them through (the sign-in code marks any it creates later)
update auth.users set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"demo": true}'::jsonb
 where email like '%@kv.demo' or email like '%.kv.demo';

notify pgrst, 'reload schema';
commit;

-- logins that already had a password before set-your-password links existed count as having one (links never overwrite)
update auth.users set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"pw_set": true}'::jsonb
 where email like 'qa-%@example.com' or email like '%@hr-demo.example.test' or email like 'off%@gmail.com';
