-- Self-test for 0409 (Placement D: reports, outcomes, NIRF and NAAC 5.2). Run (0400-0408 live):
--   python scripts/dry-run.py supabase/migrations/0409_plc_reports_nirf_naac.sql scripts/test-0409.sql
do $$
declare
  uh uuid := gen_random_uuid(); uc uuid := gen_random_uuid(); uv uuid := gen_random_uuid(); ux uuid := gen_random_uuid(); us uuid := gen_random_uuid();
  o1 uuid := gen_random_uuid(); o2 uuid := gen_random_uuid();
  s1 bigint; s2 bigint; s3 bigint; s4 bigint; s5 bigint; s6 bigint; c1 bigint; c2 bigint; f bigint; j jsonb; n int; r record; missing text;
begin
  insert into auth.users (id, email, aud, role) select x2, 'qa-plcd9-' || substr(x2::text, 1, 8) || '@example.com', 'authenticated', 'authenticated'
    from unnest(array[uh, uc, uv, ux, us]) x2;
  insert into core.organisation (id, name) values (o1, 'Sample — plc D reports'), (o2, 'Sample — plc D reports 2');
  insert into core.subscription (org_id, product_code, status) values (o1, 'placement', 'active'), (o2, 'placement', 'active');
  insert into core.membership (org_id, user_id, role) values (o1, uh, 'owner'), (o2, ux, 'owner');
  insert into plc.role_grant (org_id, user_id, role, scope) values (o1, uc, 'coordinator', '{"programmes":["MBA"]}'), (o1, uv, 'viewer', '{}');
  -- 2027 batch: BTech s1 placed 6 LPA verified, s2 placed 10 LPA verified, s3 higher studies, s4 opted out, s5 unplaced; MBA s6 placed 8 LPA unverified
  insert into plc.student (org_id, roll_number, full_name, programme, batch_year, user_id) values (o1, 'B1', 'One', 'BTech', 2027, us) returning id into s1;
  insert into plc.student (org_id, roll_number, full_name, programme, batch_year) values (o1, 'B2', 'Two', 'BTech', 2027) returning id into s2;
  insert into plc.student (org_id, roll_number, full_name, programme, batch_year) values (o1, 'B3', 'Three', 'BTech', 2027) returning id into s3;
  insert into plc.student (org_id, roll_number, full_name, programme, batch_year, status) values (o1, 'B4', 'Four', 'BTech', 2027, 'opted_out') returning id into s4;
  insert into plc.student (org_id, roll_number, full_name, programme, batch_year) values (o1, 'B5', 'Five', 'BTech', 2027) returning id into s5;
  insert into plc.student (org_id, roll_number, full_name, programme, batch_year) values (o1, 'M1', 'Mba One', 'MBA', 2027) returning id into s6;
  insert into plc.student (org_id, roll_number, full_name, programme, batch_year) values (o2, 'Z1', 'Elsewhere', 'BTech', 2027);
  insert into plc.company (org_id, name) values (o1, 'Acme') returning id into c1;
  insert into plc.company (org_id, name) values (o1, 'Globex') returning id into c2;
  insert into plc.offer (org_id, student_id, company_id, kind, title, ctc_total, status, verified_at, offered_on) values
    (o1, s1, c1, 'offer', 'Eng', 600000, 'accepted', now(), current_date), (o1, s2, c2, 'offer', 'Eng', 1000000, 'joined', now(), current_date),
    (o1, s6, c1, 'offer', 'Analyst', 800000, 'accepted', null, current_date), (o1, s5, c1, 'offer', 'Eng', 500000, 'declined', null, current_date),
    (o1, s1, c2, 'offer', 'Eng 2', 700000, 'accepted', now(), current_date);   -- s1 holds two: one-offer exception
  update plc.student set status = 'placed' where id in (s1, s2, s6);

  perform set_config('request.jwt.claims', json_build_object('sub', uh, 'role', 'authenticated')::text, true); set local role authenticated;
  perform plc.save_outcome(o1, s3, 'higher_studies', null, null, 'IIT Bombay', 'MTech', null, true);
  perform plc.save_exam_qualification(o1, s3, 'GATE', null, 2027, 'GATE123', true);
  -- opted out AND in higher studies: must leave the denominator once, not twice
  perform plc.save_outcome(o1, s4, 'higher_studies', null, null, 'Abroad University', 'MS', null, false);
  begin perform plc.save_outcome(o1, s3, 'abroad'); raise exception 'FAIL 0a: bad outcome kind'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;

  -- 1. placement report (head): denominators, median of verified only, one-offer exceptions
  j := plc.report_placement(o1, 2027);
  if (j -> 'total' ->> 'n')::int <> 6 or (j -> 'total' ->> 'placed')::int <> 3 or (j -> 'total' ->> 'higher')::int <> 2 or (j -> 'total' ->> 'opted')::int <> 0 then raise exception 'FAIL 1a: totals %', j -> 'total'; end if;
  -- pct = 3 / (6 - 2 higher - 0 opted: the opted-out student is in higher studies and counted once) = 75
  if (j -> 'total' ->> 'pct')::numeric <> 75 then raise exception 'FAIL 1b: pct %', j -> 'total' ->> 'pct'; end if;
  -- verified best per student: s1 700000, s2 1000000 -> median 850000 (s6 unverified left out)
  if (j -> 'total' ->> 'med')::numeric <> 850000 or (j -> 'total' ->> 'salaries')::int <> 2 then raise exception 'FAIL 1c: median %', j -> 'total'; end if;
  if (j ->> 'one_offer_exception_count')::int <> 1 then raise exception 'FAIL 1d: one-offer exceptions %', j ->> 'one_offer_exception_count'; end if;
  if jsonb_array_length(j -> 'by_programme') <> 2 then raise exception 'FAIL 1e: by programme'; end if;
  if (j -> 'offers' ->> 'unverified_accepted')::int <> 1 then raise exception 'FAIL 1f: unverified count'; end if;
  -- switch: do not subtract higher studies -> 3 / (6 - 0) = 50
  perform plc.save_report_config(o1, false, true, '{"nirf_placed":"Placed (our label)"}');
  j := plc.report_placement(o1, 2027);
  if (j -> 'total' ->> 'pct')::numeric <> 50 then raise exception 'FAIL 1g: config pct %', j -> 'total' ->> 'pct'; end if;
  perform plc.save_report_config(o1, true, true, null);
  if (select labels ->> 'nirf_placed' from plc.report_config where org_id = o1) is null then raise exception 'FAIL 1h: labels lost on null'; end if;

  -- 2. unplaced: only s5 (s3 and s4 higher studies)
  select count(*) into n from plc.report_unplaced(o1, 2027); if n <> 1 then raise exception 'FAIL 2: unplaced %', n; end if;

  -- 3. NIRF: BTech graduating 5, placed 2, higher 1, median 850000
  select * into r from plc.nirf_outcomes(o1, 2027) where programme = 'BTech';
  if r.graduating <> 5 or r.placed <> 2 or r.higher_studies <> 2 or r.median_salary <> 850000 then raise exception 'FAIL 3a: nirf %', r; end if;
  -- 4. NAAC 5.2 (logs an access event)
  j := plc.naac_52(o1, 2027);
  if jsonb_array_length(j -> 'placed') <> 3 or jsonb_array_length(j -> 'higher_studies') <> 2 or jsonb_array_length(j -> 'exams') <> 1 then raise exception 'FAIL 4a: naac %', j; end if;
  reset role;
  if not exists (select 1 from plc.access_event where org_id = o1 and entity = 'naac_52') then raise exception 'FAIL 4b: naac not logged'; end if;

  -- 5. recruiters, drives
  perform set_config('request.jwt.claims', json_build_object('sub', uh, 'role', 'authenticated')::text, true); set local role authenticated;
  j := plc.report_recruiters(o1, 3); if jsonb_array_length(j -> 'rows') <> 2 then raise exception 'FAIL 5a: recruiters %', j; end if;
  j := plc.report_drives(o1, null, null); if jsonb_typeof(j) <> 'array' then raise exception 'FAIL 5b: drives %', j; end if;
  reset role;

  -- 6. coordinator scoped to MBA sees only MBA; viewer sees the whole institution; other org nothing; student nothing
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true); set local role authenticated;
  j := plc.report_placement(o1, 2027); if (j -> 'total' ->> 'n')::int <> 1 then raise exception 'FAIL 6a: coordinator scope %', j -> 'total'; end if;
  begin perform plc.save_outcome(o1, s3, 'none'); raise exception 'FAIL 6b: out-of-scope outcome'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uv, 'role', 'authenticated')::text, true); set local role authenticated;
  j := plc.report_placement(o1, 2027); if (j -> 'total' ->> 'n')::int <> 6 then raise exception 'FAIL 6c: viewer total %', j -> 'total'; end if;
  begin perform plc.save_report_config(o1, true, true, null); raise exception 'FAIL 6d: viewer changed config'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform plc.save_outcome(o1, s5, 'none'); raise exception 'FAIL 6e: viewer wrote outcome'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform plc.report_placement(o1, 2027); raise exception 'FAIL 6f: other org report'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform plc.nirf_outcomes(o1, 2027); raise exception 'FAIL 6g: other org nirf'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  select count(*) into n from plc.outcome; if n <> 0 then raise exception 'FAIL 6h: other org outcomes'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', us, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform plc.report_placement(o1, 2027); raise exception 'FAIL 6i: student report'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  -- 7. the service role (CampusTwin's future NIRF call) gets the whole institution
  perform set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true); set local role service_role;
  select count(*) into n from plc.nirf_outcomes(o1, 2027); if n <> 2 then raise exception 'FAIL 7a: service nirf %', n; end if;
  j := plc.naac_52(o1, 2027);
  reset role;

  -- 8. audit and write guard on the new tables; helpers closed to anon
  select string_agg(t, ', ') into missing from unnest(array['outcome', 'exam_qualification', 'report_config']) t
   where not exists (select 1 from pg_trigger g where g.tgrelid = ('plc.' || t)::regclass and g.tgname = 'audit_change')
      or not exists (select 1 from pg_trigger g where g.tgrelid = ('plc.' || t)::regclass and g.tgname = 'write_guard');
  if missing is not null then raise exception 'FAIL 8a: no audit/write guard on %', missing; end if;
  select string_agg(p.proname, ', ') into missing from pg_proc p where p.pronamespace = 'plc'::regnamespace and p.proname like '\_d\_%'
     and has_function_privilege('anon', p.oid, 'execute');
  if missing is not null then raise exception 'FAIL 8b: anon may run %', missing; end if;
  raise notice 'test-0409 OK';
end $$;
