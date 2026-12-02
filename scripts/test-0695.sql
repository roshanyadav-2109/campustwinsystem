-- Self-test for 0695 (Finance Officer reads own institution's students). Rolled back.
do $$
declare v_fin uuid; v_prof uuid; n int; n_other int; n_enr int;
begin
  select id into v_fin from auth.users where email = 'finance@westbridge.kv.demo';
  select id into v_prof from auth.users where email = 'professor@westbridge.kv.demo';
  if v_fin is null or v_prof is null then raise exception 'SETUP: Westbridge demo logins missing'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_fin, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*), count(*) filter (where school_id <> public.current_school_id()) into n, n_other from public.student;
  select count(*) into n_enr from public.student_enrollment;
  if n = 0 then raise exception 'FAIL: finance officer still reads no students'; end if;
  if n_other > 0 then raise exception 'FAIL: finance officer reads another institution''s students'; end if;
  if n_enr = 0 then raise exception 'FAIL: finance officer reads no enrolments'; end if;
  -- a professor still sees only taught/owned students (no change)
  perform set_config('request.jwt.claims', json_build_object('sub', v_prof, 'role', 'authenticated')::text, true);
  if (select count(*) from public.student) >= n and n > 60 then raise exception 'FAIL: professor now sees every student'; end if;
  reset role;
  raise notice 'test-0695 OK: finance reads %, enrolments %', n, n_enr;
end $$;
