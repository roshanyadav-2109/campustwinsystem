-- Self-test for 1079 (contact_tree: the hierarchy chart). Rolled back by the runner; any failure raises.
do $$
declare
  ut uuid := gen_random_uuid(); ux uuid := gen_random_uuid();
  sc bigint; st_p bigint; st_t bigint; dep bigint; ttl bigint; j jsonb;
begin
  insert into auth.users (id, email, aud, role) values
    (ut, 'qa1079-teacher@example.com', 'authenticated', 'authenticated'),
    (ux, 'qa1079-nobody@example.com', 'authenticated', 'authenticated');
  insert into public.school (name, slug, is_sample, institution_type) values ('QA 1079 College', 'qa-1079-' || substr(md5(random()::text), 1, 8), true, 'college')
  returning id into sc;
  insert into public.staff (school_id, full_name, email, role) values (sc, 'QA 1079 Head', 'qa1079-head@example.com', 'principal') returning id into st_p;
  insert into public.staff (school_id, full_name, email, role) values (sc, 'QA 1079 Teacher', 'qa1079-teacher@example.com', 'subject_teacher') returning id into st_t;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (ut, 'staff', 'QA 1079 Teacher', sc, st_t);
  insert into public.department (school_id, code, name) values (sc, 'Q1079', 'QA 1079 Department') returning id into dep;
  insert into public.position_title (school_id, name, access_type, scope_level) values (sc, 'QA 1079 HoD', 'dept_head', 'department') returning id into ttl;
  insert into public.staff_position (school_id, staff_id, title_id, department_id) values (sc, st_t, ttl, dep);

  perform set_config('request.jwt.claims', json_build_object('sub', ut, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  set local role authenticated;
  j := public.contact_tree();
  if j is null or (j->>'he')::boolean is not true then raise exception 'FAIL 1: no chart for staff: %', j; end if;
  if jsonb_array_length(j->'people') <> 2 then raise exception 'FAIL 2: people: %', j->'people'; end if;
  if not exists (select 1 from jsonb_array_elements(j->'posts') p where p->>'k' = 'dept_head' and (p->>'d')::bigint = dep and (p->>'s')::bigint = st_t) then
    raise exception 'FAIL 3: the HoD post is missing: %', j->'posts'; end if;
  if not exists (select 1 from jsonb_array_elements(j->'posts') p where p->>'k' = 'principal' and (p->>'s')::bigint = st_p) then
    raise exception 'FAIL 4: the principal is missing: %', j->'posts'; end if;

  -- someone who belongs to no institution gets nothing
  perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  if public.contact_tree() is not null then raise exception 'FAIL 5: a stranger got a chart'; end if;
  reset role;
  if has_function_privilege('anon', 'public.contact_tree()', 'execute') then raise exception 'FAIL 6: anon may call contact_tree'; end if;
end $$;
