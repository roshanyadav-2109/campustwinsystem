-- Self-test for 0750 (Placement ease of use).  python scripts/dry-run.py supabase/migrations/0750_plc_ease_of_use.sql scripts/test-0750.sql
do $$
declare
  uh uuid := gen_random_uuid(); uv uuid := gen_random_uuid(); us uuid := gen_random_uuid(); uo uuid := gen_random_uuid();
  o1 uuid := gen_random_uuid(); o2 uuid := gen_random_uuid(); c1 bigint; d1 bigint; j1 bigint; sa bigint; sb bigint; a1 bigint; a2 bigint; r jsonb; t jsonb;
begin
  insert into auth.users (id, email, aud, role) select x, 'qa-plc750-' || substr(x::text, 1, 8) || '@example.com', 'authenticated', 'authenticated' from unnest(array[uh, uv, us, uo]) x;
  insert into core.organisation (id, name) values (o1, 'Sample — plc 0750'), (o2, 'Sample — plc 0750 other');
  insert into core.subscription (org_id, product_code, status) values (o1, 'placement', 'active'), (o2, 'placement', 'active');
  insert into core.membership (org_id, user_id, role) values (o1, uh, 'owner'), (o2, uo, 'owner');
  insert into plc.role_grant (org_id, user_id, role, scope) values (o1, uv, 'viewer', '{}');
  insert into plc.student (org_id, roll_number, full_name, programme, batch_year, user_id) values (o1, 'SA', 'A', 'BTech', 2027, us) returning id into sa;
  insert into plc.student (org_id, roll_number, full_name, programme, batch_year) values (o1, 'SB', 'B', 'BTech', 2027) returning id into sb;
  insert into plc.company (org_id, name) values (o1, 'C1') returning id into c1;
  insert into plc.drive (org_id, company_id, title, status, registration_deadline) values (o1, c1, 'D1', 'registration_open', now() + interval '1 day') returning id into d1;
  insert into plc.job (org_id, company_id, drive_id, title, status) values (o1, c1, d1, 'J1', 'open') returning id into j1;
  insert into plc.application (org_id, job_id, student_id, status) values (o1, j1, sa, 'shortlisted') returning id into a1;
  insert into plc.application (org_id, job_id, student_id, status) values (o1, j1, sb, 'shortlisted') returning id into a2;
  insert into plc.round (org_id, drive_id, seq, name, kind, mode, starts_at, status) values (o1, d1, 1, 'HR', 'hr', 'in_person', now() + interval '1 hour', 'scheduled');

  -- a viewer cannot record offers (record_offer's own check), and nothing is written
  perform set_config('request.jwt.claims', json_build_object('sub', uv, 'role', 'authenticated')::text, true); set local role authenticated;
  r := plc.record_offers_bulk(o1, array[a1, a2], 600000, null, null, null, null, null);
  if (r->>'recorded')::int <> 0 or jsonb_array_length(r->'problems') <> 2 then raise exception 'FAIL 1: viewer recorded offers %', r; end if;
  reset role;
  if exists (select 1 from plc.offer where org_id = o1) then raise exception 'FAIL 1b: offer written by a viewer'; end if;

  -- another institution's owner cannot record offers on these applications
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true); set local role authenticated;
  r := plc.record_offers_bulk(o2, array[a1], 600000, null, null, null, null, null);
  if (r->>'recorded')::int <> 0 then raise exception 'FAIL 2: other institution recorded %', r; end if;
  t := plc.office_today(o1);
  if (t->>'offers_waiting')::int <> 0 or jsonb_array_length(t->'rounds_today') + jsonb_array_length(t->'closing_soon') <> 0 then raise exception 'FAIL 2b: other institution sees today %', t; end if;
  reset role;

  -- the head records both at once (a duplicate id counts once); the applications move to offered
  perform set_config('request.jwt.claims', json_build_object('sub', uh, 'role', 'authenticated')::text, true); set local role authenticated;
  r := plc.record_offers_bulk(o1, array[a1, a2, a1], 600000, (now() at time zone 'Asia/Kolkata')::date - 5, (now() at time zone 'Asia/Kolkata')::date - 1, null, 'Bengaluru', null);
  if (r->>'recorded')::int <> 2 then raise exception 'FAIL 3: head bulk %', r; end if;
  reset role;
  if (select count(*) from plc.offer where org_id = o1 and status = 'issued' and title = 'J1' and ctc_total = 600000 and location = 'Bengaluru') <> 2 then raise exception 'FAIL 3b: offers'; end if;
  if (select count(*) from plc.application where org_id = o1 and status = 'offered') <> 2 then raise exception 'FAIL 3c: applications not offered'; end if;
  -- again: each one already has a live offer, reported, nothing new
  perform set_config('request.jwt.claims', json_build_object('sub', uh, 'role', 'authenticated')::text, true); set local role authenticated;
  r := plc.record_offers_bulk(o1, array[a1, a2], 600000, null, null, null, null, null);
  if (r->>'recorded')::int <> 0 or jsonb_array_length(r->'problems') <> 2 then raise exception 'FAIL 4: duplicate %', r; end if;
  t := plc.office_today(o1);
  if (t->>'offers_waiting')::int <> 2 or (t->>'answers_overdue')::int <> 2 or (t->>'jobs_pending')::int <> 0 or jsonb_array_length(t->'closing_soon') <> 1 then raise exception 'FAIL 5: office today %', t; end if;
  reset role;

  -- the student sees only their own counts
  perform set_config('request.jwt.claims', json_build_object('sub', us, 'role', 'authenticated')::text, true); set local role authenticated;
  t := plc.my_today(o1);
  if (t->>'offers_waiting')::int <> 1 then raise exception 'FAIL 6: student today %', t; end if;
  reset role;

  -- not callable without signing in
  if has_function_privilege('anon', 'plc.record_offers_bulk(uuid, bigint[], numeric, date, date, date, text, text)', 'execute')
     or has_function_privilege('anon', 'plc.office_today(uuid)', 'execute') or has_function_privilege('anon', 'plc.my_today(uuid)', 'execute') then
    raise exception 'FAIL 7: anon can execute'; end if;
  raise notice 'test-0750 OK';
end $$;
