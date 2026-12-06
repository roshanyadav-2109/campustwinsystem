-- 0843: who the reader is, worked out once per request instead of hundreds of times.
--
-- Measured on the sandbox (6 Dec 2026), a student reading exam.v_student_subject_trend (72 marks): 452 ms, of which ~400 ms
-- is the identity helpers called again and again by the row rules of every table the view touches:
-- second_step_pending 576 calls, current_membership 293, requested_school_id 293, current_school_id 169, my_staff_id 114.
-- Each answer depends only on the request (the token's claims, the school header) and on seven tables. Now each helper keeps
-- its answer for the rest of the transaction (one PostgREST request = one transaction) under a key made of every input it
-- reads from the request: request.jwt.claims, request.jwt.claim, request.jwt.claim.sub, request.headers (whole text), and a
-- generation number that any write to the tables the helpers read moves on (statement triggers below: profile,
-- person_membership, school, support_grant, support_officer, support_assignment, core.second_step_done). So:
--   - another token, another school header or another sign-in inside the same transaction -> worked out again;
--   - a change to membership, campus, second step or support access inside the transaction -> worked out again;
--   - the bodies are the live ones, unchanged; the memo only skips repeating them.
-- Kept in transaction-local settings (set_config(..., true)): gone at commit or rollback, rolled back with a failed
-- savepoint, never seen by another request on the same connection. PostgREST does not let a request set app.* settings.
-- One difference by design: a change committed by ANOTHER transaction while this request runs is seen from the next request,
-- not halfway through this one (a request answers as of its first identity check).
-- scripts/test-0843.sql compares old and new answers for staff, students, parents, a pending and a done second step, a
-- member and a non-member school header, a token without a user, none, and changes inside the transaction.
-- Undo: data/migrations/revert/0843_revert.sql on the server (the five functions as they were; triggers dropped).

-- The key: every request input the helpers read, and the generation. Built-in functions only, so no search_path is set
-- (that keeps it cheap: it can be inlined).
create or replace function app.id_key() returns text
language sql stable as $$
  select md5(coalesce(current_setting('request.jwt.claims', true), '') || chr(1) ||
             coalesce(current_setting('request.jwt.claim', true), '') || chr(1) ||
             coalesce(current_setting('request.jwt.claim.sub', true), '') || chr(1) ||
             coalesce(current_setting('request.headers', true), '') || chr(1) ||
             coalesce(current_setting('app.id_gen', true), ''));
$$;
-- owned by postgres, as the five helpers that call it (whoever applies this)
alter function app.id_key() owner to postgres;
revoke all on function app.id_key() from public, anon, authenticated, service_role;

-- A write to any table the helpers read moves the generation on (statement level: once per statement, whatever its size).
create or replace function app.id_gen_bump() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform set_config('app.id_gen', (coalesce(nullif(current_setting('app.id_gen', true), ''), '0')::bigint + 1)::text, true);
  return null;
end $$;
alter function app.id_gen_bump() owner to postgres;
revoke all on function app.id_gen_bump() from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['public.profile', 'public.person_membership', 'public.school', 'public.support_grant',
                           'public.support_officer', 'public.support_assignment', 'core.second_step_done'] loop
    execute format('drop trigger if exists id_gen_bump on %s', t);
    execute format('create trigger id_gen_bump after insert or update or delete on %s for each statement execute function app.id_gen_bump()', t);
    execute format('drop trigger if exists id_gen_bump_truncate on %s', t);
    execute format('create trigger id_gen_bump_truncate after truncate on %s for each statement execute function app.id_gen_bump()', t);
  end loop;
end $$;

-- second_step_pending: the body as live, once per key.
create or replace function app.second_step_pending() returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare k text := app.id_key(); memo text := current_setting('app.m_ssp', true); v boolean;
begin
  if memo is not null and length(memo) > 33 and left(memo, 32) = k then return substr(memo, 34)::boolean; end if;
  select case
    when j is null then false
    when j ->> 'aal' = 'aal2' then false
    when j -> 'app_metadata' ->> 'demo' = 'true' then false
    when jsonb_typeof(j -> 'amr') <> 'array' then false
    when not exists (select 1 from jsonb_array_elements(j -> 'amr') a where a ->> 'method' = 'password') then false
    else not exists (select 1 from core.second_step_done d where d.session_id = nullif(j ->> 'session_id', '')::uuid)
  end into v
  from (select auth.jwt() as j) x;
  perform set_config('app.m_ssp', k || ':' || v::text, true);
  return v;
end $$;

-- requested_school_id: the body as live, once per key ('' = none).
create or replace function public.requested_school_id() returns bigint
language plpgsql stable security definer set search_path = '' as $$
declare k text := app.id_key(); memo text := current_setting('app.m_req', true); v bigint;
begin
  if memo is not null and length(memo) > 32 and left(memo, 32) = k then return nullif(substr(memo, 34), '')::bigint; end if;
  select s.id into v from public.school s
  where s.slug = nullif(current_setting('request.headers', true)::json ->> 'x-campustwin-school', '')
    and exists (select 1 from public.person_membership m where m.user_id = auth.uid() and m.school_id = s.id);
  perform set_config('app.m_req', k || ':' || coalesce(v::text, ''), true);
  return v;
end $$;

-- current_membership: the body as live, once per key; the chosen membership kept by id ('' = none).
create or replace function public.current_membership() returns setof public.person_membership
language plpgsql stable security definer set search_path = '' as $$
declare k text := app.id_key(); memo text := current_setting('app.m_mem', true); v bigint;
begin
  if memo is not null and length(memo) > 32 and left(memo, 32) = k then
    v := nullif(substr(memo, 34), '')::bigint;
  else
    with p as (select school_id, role::text as role from public.profile where id = auth.uid()),
         target as (select coalesce(public.requested_school_id(), (select school_id from p)) as school_id)
    select m2.id into v from public.person_membership m2
    where m2.user_id = auth.uid() and m2.school_id = (select school_id from target) and not app.second_step_pending()
    order by case
      when m2.school_id = (select school_id from p) and m2.role = (select role from p) then 0
      when m2.role = 'staff' then 1 when m2.role = 'guardian' then 2 else 3 end
    limit 1;
    perform set_config('app.m_mem', k || ':' || coalesce(v::text, ''), true);
  end if;
  if v is not null then
    return query select * from public.person_membership x where x.id = v;
  end if;
end $$;

-- current_school_id: the body as live (0840), once per key ('' = none).
create or replace function public.current_school_id() returns bigint
language plpgsql stable security definer set search_path to 'public' as $$
declare k text; memo text; v bigint;
begin
  if auth.uid() is null and coalesce(auth.jwt() ->> 'email', '') = '' then return null; end if;
  k := app.id_key(); memo := current_setting('app.m_csi', true);
  if memo is not null and length(memo) > 32 and left(memo, 32) = k then return nullif(substr(memo, 34), '')::bigint; end if;
  select coalesce(
    (select case
       -- university central admins: their own campus switch, unchanged
       when p.university_id is not null then coalesce(p.active_campus_id, p.school_id)
       else coalesce((select cm.school_id from public.current_membership() cm), coalesce(p.active_campus_id, p.school_id))
     end
     from public.profile p where p.id = auth.uid()),
    (select app.support_school_id() where not exists (select 1 from public.profile p2 where p2.id = auth.uid())))
  into v
  where not app.second_step_pending();
  perform set_config('app.m_csi', k || ':' || coalesce(v::text, ''), true);
  return v;
end $$;

-- my_staff_id: the body as live, once per key ('' = none).
create or replace function app.my_staff_id() returns bigint
language plpgsql stable security definer set search_path = '' as $$
declare k text := app.id_key(); memo text := current_setting('app.m_staff', true); v bigint;
begin
  if memo is not null and length(memo) > 32 and left(memo, 32) = k then return nullif(substr(memo, 34), '')::bigint; end if;
  select coalesce((select cm.staff_id from public.current_membership() cm),
                  (select p.staff_id from public.profile p where p.id = auth.uid() and p.university_id is not null))
  into v
  where not app.second_step_pending();
  perform set_config('app.m_staff', k || ':' || coalesce(v::text, ''), true);
  return v;
end $$;
