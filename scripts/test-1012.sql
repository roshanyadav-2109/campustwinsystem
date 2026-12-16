-- Self-test for 1012: the department overview answers null for a person without a department post. Rolled back.
begin;
do $$
declare t uuid := gen_random_uuid(); v_t bigint; r jsonb; hod uuid;
begin
  insert into auth.users (id, email, aud, role) values (t, 'qa1012-t@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (14, 'QA 1012 Teacher', 'qa1012-t@example.com', 'subject_teacher') returning id into v_t;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (t, 'staff', 'QA 1012 Teacher', 14, v_t);
  perform set_config('request.jwt.claims', json_build_object('sub', t, 'role', 'authenticated')::text, true); set local role authenticated;
  r := public.he_department_detail();
  reset role;
  if r is not null then raise exception 'FAIL 1012: a plain teacher got a department overview: %', left(r::text, 200); end if;
  if has_function_privilege('anon', 'public.he_department_detail()', 'execute') then raise exception 'FAIL 1012: anon may run it'; end if;
  -- a real Head of Department (if the data has one): the call must run and give the expected shape
  select pr.id into hod from public.profile pr join public.staff_position sp on sp.staff_id = pr.staff_id join public.position_title pt on pt.id = sp.title_id
   where pt.access_type = 'dept_head' and (sp.ends_on is null or sp.ends_on >= current_date) limit 1;
  if hod is not null then
    perform set_config('request.jwt.claims', json_build_object('sub', hod, 'role', 'authenticated')::text, true); set local role authenticated;
    r := public.he_department_detail();
    reset role;
    if r is not null and not (r ? 'short' and r ? 'teaching' and r ? 'minimum') then raise exception 'FAIL 1012: odd shape %', left(r::text, 200); end if;
  end if;
  raise notice 'test-1012 OK';
end $$;
rollback;
