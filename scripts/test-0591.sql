-- Self-test for 0591 (Placement figures in CampusTwin NIRF / NAAC). Rolled-back dry run; raises on failure.
do $$
declare
  iu uuid := gen_random_uuid(); lu uuid := gen_random_uuid(); tu uuid := gen_random_uuid();
  v_i bigint; v_l bigint; v_t bigint; o_plc uuid; a_m uuid; a_l uuid; s1 bigint; s2 bigint; p jsonb; n int; v_year int;
begin
  a_m := core.account_of_school(11); a_l := core.account_of_school(12);
  insert into auth.users (id, email, aud, role) values (iu, 'qa-nirf-i@example.com', 'authenticated', 'authenticated'),
    (lu, 'qa-nirf-l@example.com', 'authenticated', 'authenticated'), (tu, 'qa-nirf-t@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA NIRF IQAC', 'qa-nirf-i@example.com', 'support') returning id into v_i;
  insert into public.staff (school_id, full_name, email, role) values (12, 'QA NIRF Lakeview IQAC', 'qa-nirf-l@example.com', 'support') returning id into v_l;
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA NIRF Teacher', 'qa-nirf-t@example.com', 'subject_teacher') returning id into v_t;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (iu, 'staff', 'QA NIRF IQAC', 11, v_i), (lu, 'staff', 'QA NIRF Lakeview IQAC', 12, v_l), (tu, 'staff', 'QA NIRF Teacher', 11, v_t);
  insert into public.staff_position (school_id, staff_id, title_id, starts_on)
    select t.school_id, x.sid, t.id, current_date - 1 from (values (11::bigint, v_i), (12::bigint, v_l)) x(sch, sid)
    join public.position_title t on t.school_id = x.sch and t.name = 'IQAC Coordinator';
  get diagnostics n = row_count; if n <> 2 then raise exception 'SETUP IQAC titles missing (%)', n; end if;

  -- a Placement organisation in Meridian's account, with two graduating students: one placed, one in higher studies
  o_plc := plc.signup_organisation('QA NIRF Placement', 'college', 'qa-nirf-i@example.com');
  perform core.account_move_org(o_plc, a_m, 'qa@example.com');
  insert into plc.student (org_id, roll_number, full_name, programme, batch_year, status) values (o_plc, 'QN1', 'QA Placed', 'B.Tech', 2026, 'active') returning id into s1;
  insert into plc.student (org_id, roll_number, full_name, programme, batch_year, status) values (o_plc, 'QN2', 'QA Higher', 'B.Tech', 2026, 'active') returning id into s2;
  insert into plc.outcome (org_id, student_id, kind, employer, package_inr, verified) values (o_plc, s1, 'placed', 'QA Co', 600000, true);
  insert into plc.outcome (org_id, student_id, kind, institution) values (o_plc, s2, 'higher_studies', 'QA University');

  -- off: nothing from Placement
  perform set_config('request.jwt.claims', json_build_object('sub', iu, 'role', 'authenticated')::text, true);
  p := public.accreditation_placement_ctx();
  if p is null or (p ->> 'on')::boolean then raise exception 'FAIL off: %', p; end if;

  -- on
  perform set_config('request.jwt.claims', '', true);
  insert into core.link_setting (account_id, link_key, enabled) values (a_m, 'campustwin_placement_nirf', true);
  perform set_config('request.jwt.claims', json_build_object('sub', iu, 'role', 'authenticated')::text, true);
  p := public.accreditation_placement_ctx();
  if not (p ->> 'on')::boolean or not (p -> 'orgs') ? o_plc::text then raise exception 'FAIL on: %', p; end if;
  v_year := (p ->> 'year')::int;
  if v_year not between 2025 and 2100 then raise exception 'FAIL year %', v_year; end if;

  -- the CampusTwin server then reads Placement's outbound contract with the service role (counts only are shown)
  perform set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
  select count(*) into n from plc.nirf_outcomes(o_plc, 2026) x where x.graduating = 2 and x.placed = 1 and x.higher_studies = 1 and x.median_salary = 600000;
  if n <> 1 then raise exception 'FAIL: nirf_outcomes'; end if;
  p := plc.naac_52(o_plc, 2026);
  if (p ->> 'placed_count')::int <> 1 or (p ->> 'higher_count')::int <> 1 or (p ->> 'outgoing')::int <> 2 then raise exception 'FAIL: naac_52 %', p; end if;

  -- isolation: Lakeview's IQAC (another account) never gets Meridian's Placement
  perform set_config('request.jwt.claims', json_build_object('sub', lu, 'role', 'authenticated')::text, true);
  p := public.accreditation_placement_ctx();
  if p is null or (p ->> 'on')::boolean or coalesce(p -> 'orgs', '[]') ? o_plc::text then raise exception 'FAIL iso: %', p; end if;
  -- roles: a teacher who does not read accreditation gets nothing
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true);
  if public.accreditation_placement_ctx() is not null then raise exception 'FAIL roles: teacher'; end if;
  -- off again
  perform set_config('request.jwt.claims', '', true);
  update core.link_setting set enabled = false where account_id = a_m and link_key = 'campustwin_placement_nirf';
  perform set_config('request.jwt.claims', json_build_object('sub', iu, 'role', 'authenticated')::text, true);
  if (public.accreditation_placement_ctx() ->> 'on')::boolean then raise exception 'FAIL off again'; end if;
  if has_function_privilege('anon', 'public.accreditation_placement_ctx()', 'execute') then raise exception 'FAIL grants'; end if;
  perform set_config('request.jwt.claims', '', true);
  raise notice 'test-0591 OK';
end $$;
