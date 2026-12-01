-- Self-test for 0595 (link_on_here). Rolled-back dry run; raises on failure.
do $$
declare iu uuid := gen_random_uuid(); lu uuid := gen_random_uuid(); v_i bigint; v_l bigint; o_d uuid;
begin
  insert into auth.users (id, email, aud, role) values (iu, 'qa-here-i@example.com', 'authenticated', 'authenticated'), (lu, 'qa-here-l@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA Here', 'qa-here-i@example.com', 'office') returning id into v_i;
  insert into public.staff (school_id, full_name, email, role) values (12, 'QA Here L', 'qa-here-l@example.com', 'office') returning id into v_l;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (iu, 'staff', 'QA Here', 11, v_i), (lu, 'staff', 'QA Here L', 12, v_l);
  o_d := desk.signup_organisation('QA Here Desk', 'college', 'qa-here-i@example.com');
  perform core.account_move_org(o_d, core.account_of_school(11), 'qa@example.com');
  perform set_config('request.jwt.claims', json_build_object('sub', iu, 'role', 'authenticated')::text, true);
  if cardinality(public.link_on_here(array['desk_campustwin_requests'])) <> 0 then raise exception 'FAIL off'; end if;
  perform set_config('request.jwt.claims', '', true);
  insert into core.link_setting (account_id, link_key, enabled) values (core.account_of_school(11), 'desk_campustwin_requests', true);
  perform set_config('request.jwt.claims', json_build_object('sub', iu, 'role', 'authenticated')::text, true);
  if public.link_on_here(array['desk_campustwin_requests', 'ops_hr_gate_attendance']) <> array['desk_campustwin_requests'] then raise exception 'FAIL on'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', lu, 'role', 'authenticated')::text, true);
  if cardinality(public.link_on_here(array['desk_campustwin_requests'])) <> 0 then raise exception 'FAIL iso'; end if;
  perform set_config('request.jwt.claims', '', true);
  if has_function_privilege('anon', 'public.link_on_here(text[])', 'execute') then raise exception 'FAIL grants'; end if;
  raise notice 'test-0595 OK';
end $$;
