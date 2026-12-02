-- Self-test for 0800 (go-live checklist). Rolled back by scripts/dry-run.py; raises 'FAIL ...' on a failure.
do $$
declare j jsonb; j2 jsonb; n int; v_y bigint;
begin
  -- 1. the demo school's office: every step present, states match the data
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', '4ff11e18-4eb3-4dcf-a142-27e3e072968c', 'role', 'authenticated', 'email', 'office@kv.demo')::text, true);
  j := public.golive_checklist();
  if j is null then raise exception 'FAIL office got no checklist'; end if;
  if (j ->> 'higher_ed')::boolean then raise exception 'FAIL snm is a school'; end if;
  if not (j ? 'year' and j ? 'details' and j ? 'classes' and j ? 'subjects' and j ? 'staff' and j ? 'students' and j ? 'fees' and j ? 'timetable' and j ? 'sign_in') then
    raise exception 'FAIL missing steps %', j;
  end if;
  if not (j -> 'year' ->> 'done')::boolean or not (j -> 'classes' ->> 'done')::boolean or not (j -> 'students' ->> 'done')::boolean then
    raise exception 'FAIL demo school should have a year, classes and students %', j;
  end if;
  perform set_config('role', 'postgres', true);
  select count(*) into n from public.student_enrollment e join public.student st on st.id = e.student_id
   where e.school_id = 1 and e.academic_year_id = (select id from public.academic_year where school_id = 1 and is_current) and app.student_on_roll(st.status);
  if (j -> 'students' ->> 'count')::int <> n then raise exception 'FAIL student count % <> %', j -> 'students', n; end if;

  -- 2. dismiss and show again (works from a demo login: the school row's demo guard is not touched)
  perform set_config('role', 'authenticated', true);
  perform public.golive_dismiss(false);
  if not (public.golive_checklist() ->> 'dismissed')::boolean then raise exception 'FAIL not dismissed'; end if;
  perform public.golive_dismiss(true);
  if (public.golive_checklist() ->> 'dismissed')::boolean then raise exception 'FAIL not shown again'; end if;

  -- 3. a teacher gets nothing and cannot dismiss
  perform set_config('request.jwt.claims', json_build_object('sub', '98123cce-9f56-4cad-bcfd-ba801d14fe9a', 'role', 'authenticated', 'email', 'teacher@kv.demo')::text, true);
  if public.golive_checklist() is not null then raise exception 'FAIL teacher sees the checklist'; end if;
  begin
    perform public.golive_dismiss(false);
    raise exception 'FAIL teacher dismissed';
  exception when others then
    if sqlerrm like 'FAIL%' then raise; end if;
  end;
  -- the table itself is closed to signed-in users
  begin
    perform 1 from public.golive_dismissal;
    raise exception 'FAIL table readable';
  exception when insufficient_privilege then null;
  end;

  -- 4. a university campus (Westbridge North) as the ERP coordinator: higher-ed steps
  perform set_config('request.jwt.claims', json_build_object('sub', 'ce0914a1-dfee-4b0a-be17-d2c0a53d195c', 'role', 'authenticated', 'email', 'erp@westbridge.kv.demo')::text, true);
  j2 := public.golive_checklist();
  if j2 is null or not (j2 ->> 'higher_ed')::boolean then raise exception 'FAIL westbridge %', j2; end if;
  if not (j2 -> 'sign_in' ? 'students') or (j2 -> 'sign_in' ? 'parents') then raise exception 'FAIL higher-ed sign-in step %', j2 -> 'sign_in'; end if;
  if not (j2 -> 'subjects' ->> 'done')::boolean then raise exception 'FAIL westbridge has courses %', j2 -> 'subjects'; end if;

  -- 5. no year open (a brand-new institution): no error, year step not done, year-keyed steps not done
  perform set_config('role', 'postgres', true);
  select id into v_y from public.academic_year where school_id = 1 and is_current;
  update public.academic_year set is_current = false where id = v_y;
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', '4ff11e18-4eb3-4dcf-a142-27e3e072968c', 'role', 'authenticated', 'email', 'office@kv.demo')::text, true);
  j := public.golive_checklist();
  if (j -> 'year' ->> 'done')::boolean or (j -> 'students' ->> 'done')::boolean or (j -> 'fees' ->> 'done')::boolean then
    raise exception 'FAIL no-year states %', j;
  end if;
  perform set_config('role', 'postgres', true);
  raise notice 'TEST 0800 OK %', j2;
end $$;
