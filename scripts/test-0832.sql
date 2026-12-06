-- Self-test for 0832 (Management reads its own school only). Every public table the app can read has a management_read rule,
-- and every management_read rule is limited to the person's school: by its own text (school, university or transfer schools),
-- by a restrictive own-school rule on the table, or it admits nothing. Then a Management person of one school, signed in,
-- sees no other school's memberships, no plan request or exit of another school, and no platform owner. Rolled back.
begin;
do $$
declare n int; t text; of uuid := gen_random_uuid(); v_staff bigint; v_school bigint;
begin
  select count(*), string_agg(c.relname, ', ') into n, t from pg_class c join pg_namespace s on s.oid = c.relnamespace
   where s.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity and has_table_privilege('authenticated', c.oid, 'select')
     and not exists (select 1 from pg_policy p where p.polrelid = c.oid and p.polname = 'management_read');
  if n > 0 then raise exception 'FAIL % tables without the Management read rule: %', n, t; end if;

  select count(*), string_agg(c.relname, ', ') into n, t from pg_policy pol join pg_class c on c.oid = pol.polrelid
   where c.relnamespace = 'public'::regnamespace and pol.polname = 'management_read'
     and pg_get_expr(pol.polqual, pol.polrelid) <> 'false'
     and pg_get_expr(pol.polqual, pol.polrelid) !~ '(school_id|from_school|to_school|current_university_id)'
     and not exists (select 1 from pg_policy r where r.polrelid = c.oid and not r.polpermissive
                      and pg_get_expr(r.polqual, r.polrelid) ~ '(school_id|\mid) = \( SELECT (public\.)?current_school_id\(\)');
  if n > 0 then raise exception 'FAIL % Management read rules not limited to the school: %', n, t; end if;

  select m.school_id into v_school from public.person_membership m group by 1 order by count(*) limit 1;
  if v_school is null then select id into v_school from public.school order by id limit 1; end if;
  insert into auth.users (id, email, aud, role) values (of, 'qa-0832-mgmt@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (v_school, 'QA 0832', 'qa-0832-mgmt@example.com', 'management') returning id into v_staff;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (of, 'staff', 'QA 0832', v_school, v_staff);
  perform set_config('request.jwt.claims', json_build_object('sub', of, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  set local role authenticated;
  if not app.is_management() then raise exception 'FAIL the test person is not Management'; end if;
  if exists (select 1 from public.person_membership where school_id <> v_school and user_id <> of) then raise exception 'FAIL Management sees another school''s memberships'; end if;
  if exists (select 1 from public.plan_request where school_id <> v_school) then raise exception 'FAIL Management sees another school''s plan request'; end if;
  if exists (select 1 from public.student_exit where school_id <> v_school) then raise exception 'FAIL Management sees another school''s student exit'; end if;
  if exists (select 1 from public.platform_owner) then raise exception 'FAIL Management sees the platform owner'; end if;
  reset role;
  raise notice 'test-0832 OK: every table has the Management read rule, each limited to the school';
end $$;
rollback;
