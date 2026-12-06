-- Self-test for 0843 (identity once per request). The five helpers answer exactly as the old ones (kept here as pg_temp
-- copies) on the first call and on the remembered second call, for: 300 signed-in people (staff, students, parents) with and
-- without a school header for a member school and a non-member school; a password session with the second step pending,
-- then done inside the transaction; a central admin switching campus inside the transaction; a support officer with a grant;
-- a membership removed inside the transaction; a token without a user; no token. A student's marks read must cost less.
-- Rolled back.
begin;
set local statement_timeout = 0;
do $$
declare
  r record; v_bad int := 0; v_n int := 0; v_slug_member text; v_slug_other text; v_uid uuid; v_sess uuid; v_school bigint;
  v_off bigint; v_s bigint; t0 timestamptz; v_ms numeric; v_detail text := '';
begin
  -- the old helpers, as live before 0843, calling each other
  create function pg_temp.o_ssp() returns boolean language sql stable security definer set search_path = '' as $f$
    select case
      when j is null then false
      when j ->> 'aal' = 'aal2' then false
      when j -> 'app_metadata' ->> 'demo' = 'true' then false
      when jsonb_typeof(j -> 'amr') <> 'array' then false
      when not exists (select 1 from jsonb_array_elements(j -> 'amr') a where a ->> 'method' = 'password') then false
      else not exists (select 1 from core.second_step_done d where d.session_id = nullif(j ->> 'session_id', '')::uuid)
    end
    from (select auth.jwt() as j) x $f$;
  create function pg_temp.o_req() returns bigint language sql stable security definer set search_path = '' as $f$
    select s.id from public.school s
    where s.slug = nullif(current_setting('request.headers', true)::json ->> 'x-campustwin-school', '')
      and exists (select 1 from public.person_membership m where m.user_id = auth.uid() and m.school_id = s.id) $f$;
  create function pg_temp.o_mem() returns setof public.person_membership language sql stable security definer set search_path = '' as $f$
    with p as (select school_id, role::text as role from public.profile where id = auth.uid()),
         target as (select coalesce(pg_temp.o_req(), (select school_id from p)) as school_id)
    select m.* from public.person_membership m
    where m.user_id = auth.uid() and m.school_id = (select school_id from target) and not pg_temp.o_ssp()
    order by case
      when m.school_id = (select school_id from p) and m.role = (select role from p) then 0
      when m.role = 'staff' then 1 when m.role = 'guardian' then 2 else 3 end
    limit 1 $f$;
  create function pg_temp.o_csi() returns bigint language sql stable security definer set search_path to 'public' as $f$
    select case
      when auth.uid() is null and coalesce(auth.jwt() ->> 'email', '') = '' then null::bigint
      else (
        select coalesce(
          (select case
             when p.university_id is not null then coalesce(p.active_campus_id, p.school_id)
             else coalesce((select m.school_id from pg_temp.o_mem() m), coalesce(p.active_campus_id, p.school_id))
           end
           from public.profile p where p.id = auth.uid()),
          (select app.support_school_id() where not exists (select 1 from public.profile p2 where p2.id = auth.uid())))
        where not pg_temp.o_ssp())
    end $f$;
  create function pg_temp.o_staff() returns bigint language sql stable security definer set search_path = '' as $f$
    select coalesce((select m.staff_id from pg_temp.o_mem() m),
                    (select p.staff_id from public.profile p where p.id = auth.uid() and p.university_id is not null))
    where not pg_temp.o_ssp() $f$;
  -- one comparison: all five, new answer twice (the second from the memo) against the old
  create function pg_temp.same() returns text language plpgsql volatile as $f$
  declare o text; n1 text; n2 text;
  begin
    o  := concat_ws('|', pg_temp.o_ssp(), pg_temp.o_req(), (select id from pg_temp.o_mem()), pg_temp.o_csi(), pg_temp.o_staff());
    n1 := concat_ws('|', app.second_step_pending(), public.requested_school_id(), (select id from public.current_membership()), public.current_school_id(), app.my_staff_id());
    n2 := concat_ws('|', app.second_step_pending(), public.requested_school_id(), (select id from public.current_membership()), public.current_school_id(), app.my_staff_id());
    if o is distinct from n1 or o is distinct from n2 then return format('old %s new %s again %s', o, n1, n2); end if;
    return null;
  end $f$;

  -- 1. signed-in people: no header, a member school's header, another school's header
  for r in (select distinct on (role) user_id, school_id, role from public.person_membership order by role, random())
           union all (select user_id, school_id, role from public.person_membership order by random() limit 300) loop
    select slug into v_slug_member from public.school where id = r.school_id;
    select slug into v_slug_other from public.school s where not exists (select 1 from public.person_membership m where m.user_id = r.user_id and m.school_id = s.id) limit 1;
    perform set_config('request.jwt.claims', json_build_object('sub', r.user_id, 'role', 'authenticated', 'aal', 'aal2')::text, true);
    foreach v_slug_member in array array[null, v_slug_member, v_slug_other] loop
      perform set_config('request.headers', coalesce(json_build_object('x-campustwin-school', v_slug_member)::text, '{}'), true);
      v_n := v_n + 1;
      if pg_temp.same() is not null then v_bad := v_bad + 1; v_detail := left(v_detail || ' [' || r.role || ' ' || pg_temp.same() || ']', 600); end if;
    end loop;
  end loop;
  perform set_config('request.headers', '{}', true);

  -- 2. a password session: second step pending, then done inside the transaction
  select user_id into v_uid from public.person_membership where role = 'staff' order by random() limit 1;
  v_sess := gen_random_uuid();
  perform set_config('request.jwt.claims', json_build_object('sub', v_uid, 'role', 'authenticated', 'aal', 'aal1', 'session_id', v_sess,
            'amr', json_build_array(json_build_object('method', 'password', 'timestamp', 1)))::text, true);
  if app.second_step_pending() is not true then raise exception 'FAIL a password session without the second step is not pending'; end if;
  v_n := v_n + 1; if pg_temp.same() is not null then v_bad := v_bad + 1; v_detail := v_detail || ' [pending ' || pg_temp.same() || ']'; end if;
  insert into auth.sessions (id, user_id, created_at, updated_at) values (v_sess, v_uid, now(), now());
  insert into core.second_step_done (session_id, user_id, method) values (v_sess, v_uid, 'email');
  if app.second_step_pending() is not false then raise exception 'FAIL the second step done inside the transaction was not seen'; end if;
  v_n := v_n + 1; if pg_temp.same() is not null then v_bad := v_bad + 1; v_detail := v_detail || ' [done ' || pg_temp.same() || ']'; end if;

  -- 3. a central admin switching campus inside the transaction
  select id into v_uid from public.profile where university_id is not null limit 1;
  if v_uid is not null then
    perform set_config('request.jwt.claims', json_build_object('sub', v_uid, 'role', 'authenticated', 'aal', 'aal2')::text, true);
    v_n := v_n + 1; if pg_temp.same() is not null then v_bad := v_bad + 1; v_detail := v_detail || ' [central ' || pg_temp.same() || ']'; end if;
    select s.id into v_school from public.school s join public.profile p on p.id = v_uid
     where s.university_id = p.university_id and s.id is distinct from public.current_school_id() limit 1;
    if v_school is not null then
      update public.profile set active_campus_id = v_school where id = v_uid;
      if public.current_school_id() is distinct from v_school then raise exception 'FAIL a campus switch inside the transaction was not seen'; end if;
      v_n := v_n + 1; if pg_temp.same() is not null then v_bad := v_bad + 1; v_detail := v_detail || ' [switched ' || pg_temp.same() || ']'; end if;
    end if;
  end if;

  -- 4. a support officer with a grant for a school (header names the school)
  select id, slug into v_school, v_slug_member from public.school order by id limit 1;
  insert into public.support_officer (email, full_name, active) values ('qa-0843@example.com', 'QA 0843', true) returning id into v_off;
  insert into public.support_assignment (officer_id, school_id) values (v_off, v_school);
  insert into public.support_grant (officer_id, school_id, can_write, expires_at) values (v_off, v_school, true, now() + interval '1 hour');
  perform set_config('request.jwt.claims', json_build_object('sub', gen_random_uuid(), 'email', 'qa-0843@example.com', 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform set_config('request.headers', json_build_object('x-campustwin-school', v_slug_member)::text, true);
  if public.current_school_id() is distinct from v_school then raise exception 'FAIL the support officer does not get the granted school'; end if;
  v_n := v_n + 1; if pg_temp.same() is not null then v_bad := v_bad + 1; v_detail := v_detail || ' [support ' || pg_temp.same() || ']'; end if;
  update public.support_grant set revoked_at = now() where officer_id = v_off;
  if public.current_school_id() is not null then raise exception 'FAIL a grant revoked inside the transaction still answers'; end if;
  perform set_config('request.headers', '{}', true);

  -- 5. a membership removed inside the transaction
  select user_id, student_id into v_uid, v_s from public.person_membership where role = 'student' order by random() limit 1;
  perform set_config('request.jwt.claims', json_build_object('sub', v_uid, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform public.current_school_id();
  delete from public.person_membership where user_id = v_uid;
  v_n := v_n + 1; if pg_temp.same() is not null then v_bad := v_bad + 1; v_detail := v_detail || ' [removed ' || pg_temp.same() || ']'; end if;

  -- 6. a token without a user, and none
  perform set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
  v_n := v_n + 1; if pg_temp.same() is not null then v_bad := v_bad + 1; v_detail := v_detail || ' [service ' || pg_temp.same() || ']'; end if;
  perform set_config('request.jwt.claims', '', true);
  v_n := v_n + 1; if pg_temp.same() is not null then v_bad := v_bad + 1; v_detail := v_detail || ' [none ' || pg_temp.same() || ']'; end if;

  if v_bad > 0 then raise exception 'FAIL % of % cases differ:%', v_bad, v_n, v_detail; end if;
  if has_function_privilege('authenticated', 'app.id_key()', 'execute') or has_function_privilege('authenticated', 'app.id_gen_bump()', 'execute') then
    raise exception 'FAIL the memo helpers are reachable by signed-in people'; end if;
  raise notice 'test-0843 OK: % cases answered as before, first and remembered call', v_n;
end $$;
rollback;

-- a student's marks read, timed (reported, not failed on: the whole suite runs tests side by side; 452 ms before 0843)
begin;
set local statement_timeout = 0;
select set_config('request.jwt.claims', json_build_object('sub', m.user_id, 'role', 'authenticated', 'aal', 'aal2')::text, true) as c, m.student_id as sid
  from public.person_membership m where m.role = 'student' and exists (select 1 from exam.mark k where k.student_id = m.student_id) limit 1 \gset
set local role authenticated;
select clock_timestamp() as t0 \gset
select count(*) as n from exam.v_student_subject_trend where student_id = :sid \gset
reset role;
select round(extract(epoch from clock_timestamp() - :'t0'::timestamptz) * 1000) as ms \gset
\echo test-0843: one student marks read, :n rows, took :ms ms
rollback;
