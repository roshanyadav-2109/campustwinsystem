-- Self-test for 0250 (access log) on Greenfield (8) and Meridian (11). Rolled back.
begin;
do $$ declare pu uuid := gen_random_uuid(); tu uuid := gen_random_uuid(); ou uuid := gen_random_uuid(); mu uuid := gen_random_uuid();
  v_p bigint; v_t bigint; v_o bigint; v_m bigint; v_g bigint; v_mark bigint; r jsonb; ok boolean; n int; e record; v_before bigint;
begin
  insert into auth.users (id, email, aud, role) values
    (pu, 'qa-al-p@example.com', 'authenticated', 'authenticated'), (tu, 'qa-al-t@example.com', 'authenticated', 'authenticated'),
    (ou, 'qa-al-o@example.com', 'authenticated', 'authenticated'), (mu, 'qa-al-m@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA AL Principal', 'qa-al-p@example.com', 'principal') returning id into v_p;
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA AL Teacher', 'qa-al-t@example.com', 'subject_teacher') returning id into v_t;
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA AL Office', 'qa-al-o@example.com', 'office') returning id into v_o;
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA AL Meridian Principal', 'qa-al-m@example.com', 'principal') returning id into v_m;
  insert into public.profile (id, role, full_name, school_id, staff_id) values
    (pu, 'staff', 'QA AL Principal', 8, v_p), (tu, 'staff', 'QA AL Teacher', 8, v_t), (ou, 'staff', 'QA AL Office', 8, v_o), (mu, 'staff', 'QA AL Meridian Principal', 11, v_m);
  delete from public.access_log_setting where school_id in (8, 11);

  -- the principal changes a parent's phone (masked) and name (shown)
  perform set_config('request.jwt.claims', json_build_object('sub', pu, 'role', 'authenticated')::text, true); set local role authenticated;
  reset role;
  select id into v_g from public.guardian where school_id = 8 order by id limit 1;
  select coalesce(max(id), 0) into v_before from public.access_event;
  perform set_config('request.jwt.claims', json_build_object('sub', pu, 'role', 'authenticated')::text, true);
  update public.guardian set phone = '9000000001', full_name = full_name || ' QA' where id = v_g;
  select * into e from public.access_event where id > v_before and kind = 'change' and entity = 'Parent' order by id desc limit 1;
  if e.id is null then raise exception 'FAIL no change entry'; end if;
  if e.diff -> 'phone' ->> 0 <> '•••' then raise exception 'FAIL phone not masked: %', e.diff; end if;
  if e.secret -> 'phone' ->> 1 <> '9000000001' then raise exception 'FAIL real phone not kept for management: %', e.secret; end if;
  if (e.diff -> 'full_name' ->> 1) not like '% QA' then raise exception 'FAIL name diff missing: %', e.diff; end if;
  if e.actor_id <> pu or e.actor_role <> 'staff' then raise exception 'FAIL actor %/%', e.actor_id, e.actor_role; end if;

  -- a marks sheet edit is one entry for the whole statement
  select coalesce(max(id), 0) into v_before from public.access_event;
  update public.mark set marks_obtained = coalesce(marks_obtained, 0) + 1
   where id in (select id from public.mark where school_id = 8 and marks_obtained is not null order by id limit 3);
  select count(*) into n from public.access_event where id > v_before and entity = 'Marks';
  if n <> 1 then raise exception 'FAIL marks batch gave % entries', n; end if;
  select * into e from public.access_event where id > v_before and entity = 'Marks';
  if (e.detail ->> 'rows')::int <> 3 or jsonb_array_length(e.detail -> 'sample') <> 3 then raise exception 'FAIL marks detail %', e.detail; end if;

  -- exports are logged; a sensitive page counts once per 10 minutes; refusals logged
  set local role authenticated;
  perform public.log_access('export', 'Class list', null, 'class-8a.pdf', '{"rows": 40}'::jsonb);
  perform public.log_access('view', 'Student profile', '123', 'A student');
  perform public.log_access('view', 'Student profile', '123', 'A student');
  perform public.log_access('refused', 'Page', null, '/dashboard/settings/fees');
  reset role;
  if (select count(*) from public.access_event where id > v_before and kind = 'export' and actor_id = pu) <> 1 then raise exception 'FAIL export not logged'; end if;
  if (select count(*) from public.access_event where id > v_before and kind = 'view' and actor_id = pu) <> 1 then raise exception 'FAIL view not de-duplicated'; end if;
  if (select count(*) from public.access_event where id > v_before and kind = 'refused' and not access_event.ok) <> 1 then raise exception 'FAIL refusal not logged'; end if;

  -- five failed sign-ins in an hour for one email: logged, and the heads are alerted once
  for i in 1..6 loop
    perform public.access_log_sign_in('greenfield', null, 'stranger@example.com', false, 'not_registered', '203.0.113.9', 'Mozilla/5.0 (Linux; Android 14) Chrome/120', 'IN', 'google');
  end loop;
  perform public.access_log_sign_in(null, pu, 'qa-al-p@example.com', true, null, '203.0.113.10', 'Mozilla/5.0 (Windows NT 10.0) Chrome/120', 'IN', 'google');
  if (select count(*) from public.access_event where id > v_before and kind = 'sign_in_failed' and email = 'stranger@example.com' and ip = '203.0.113.9') <> 6 then raise exception 'FAIL failed sign-ins'; end if;
  if (select ua from public.access_event where id > v_before and kind = 'sign_in' and actor_id = pu limit 1) <> 'Chrome on Windows' then raise exception 'FAIL browser family'; end if;

  -- append-only
  ok := false; begin update public.access_event set label = 'x' where id = e.id; exception when others then ok := true; end;
  if not ok then raise exception 'FAIL the log could be edited'; end if;

  -- the principal sees it all; reveal needs management
  perform set_config('request.jwt.claims', json_build_object('sub', pu, 'role', 'authenticated')::text, true); set local role authenticated;
  r := public.access_log_me();
  if not (r ->> 'can_view')::boolean or not (r ->> 'can_configure')::boolean then raise exception 'FAIL principal me: %', r; end if;
  if (select count(*) from public.access_events(null, null, null, null, null, 'QA', null, null, null, null, 50)) < 1 then raise exception 'FAIL principal list empty'; end if;
  if (select count(*) from public.access_events(null, null, null, 'sign_in_failed', null, null, null, null, null, null, 50)) < 6 then raise exception 'FAIL kind filter'; end if;
  ok := false; begin perform public.access_reveal(e.id, e.at); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a principal revealed hidden values'; end if;
  r := public.access_insights(null, 7);
  if (r ->> 'failed')::int < 6 or (r ->> 'exports')::int < 1 or jsonb_array_length(r -> 'failed_bursts') < 1 then raise exception 'FAIL insights %', r; end if;
  reset role;

  -- a teacher sees nothing
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true); set local role authenticated;
  if (public.access_log_me() ->> 'can_view')::boolean then raise exception 'FAIL teacher may view'; end if;
  if (select count(*) from public.access_events(null, null, null, null, null, null, null, null, null, null, 50)) <> 0 then raise exception 'FAIL teacher read entries'; end if;
  if (select count(*) from public.access_events(8, null, null, null, null, null, null, null, null, null, 50)) <> 0 then raise exception 'FAIL teacher read by school id'; end if;
  ok := false; begin perform public.access_log_settings_save(true, false, 24, 12); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL teacher changed settings'; end if;
  reset role;

  -- office: only once the institution allows it
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  if (public.access_log_me() ->> 'can_view')::boolean then raise exception 'FAIL office may view by default'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', pu, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.access_log_settings_save(true, false, 24, 12);
  ok := false; begin perform public.access_log_settings_save(true, true, 24, 12); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL principal allowed revealing'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  if not (public.access_log_me() ->> 'can_view')::boolean then raise exception 'FAIL office allowed but cannot view'; end if;
  reset role;

  -- another institution sees nothing of Greenfield
  perform set_config('request.jwt.claims', json_build_object('sub', mu, 'role', 'authenticated')::text, true); set local role authenticated;
  if (select count(*) from public.access_events(8, null, null, null, null, null, null, null, null, null, 50)) <> 0 then raise exception 'FAIL Meridian read Greenfield'; end if;
  if (select count(*) from public.access_events(null, null, null, null, null, 'QA AL Principal', null, null, null, null, 50)) <> 0 then raise exception 'FAIL Meridian sees Greenfield names'; end if;
  reset role;

  -- nightly job runs
  perform public.access_rollup((now() at time zone 'Asia/Kolkata')::date);
  if (select count(*) from public.access_daily where school_id = 8 and day = (now() at time zone 'Asia/Kolkata')::date) < 1 then raise exception 'FAIL roll-up'; end if;
  perform public.run_access_log();

  raise notice 'access log OK';
end $$;
rollback;
