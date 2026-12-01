-- Self-test for 0443 (Placement G reports: viewers get counts only, batch-wise report, policy decides the opt-out switch, L11 tier).
--   python scripts/dry-run.py supabase/migrations/0443_plc_g_reports.sql scripts/test-0443.sql
do $$
declare
  uh uuid := gen_random_uuid(); uc uuid := gen_random_uuid(); uv uuid := gen_random_uuid(); o1 uuid := gen_random_uuid();
  sa1 bigint; sa2 bigint; sb1 bigint; sb2 bigint; s26 bigint; c1 bigint; p1 bigint; n int; j jsonb; logs int;
begin
  insert into auth.users (id, email, aud, role) select x, 'qa-plcg3-' || substr(x::text, 1, 8) || '@example.com', 'authenticated', 'authenticated' from unnest(array[uh, uc, uv]) x;
  insert into core.organisation (id, name) values (o1, 'Sample — plc G reports');
  insert into core.subscription (org_id, product_code, status) values (o1, 'placement', 'active');
  insert into core.membership (org_id, user_id, role) values (o1, uh, 'owner');
  insert into plc.role_grant (org_id, user_id, role, scope) values (o1, uc, 'coordinator', '{"programmes":["A"]}'), (o1, uv, 'viewer', '{}');
  insert into plc.student (org_id, roll_number, full_name, programme, batch_year, status) values (o1, 'A1', 'Alpha One', 'A', 2027, 'active') returning id into sa1;
  insert into plc.student (org_id, roll_number, full_name, programme, batch_year, status) values (o1, 'A2', 'Alpha Two', 'A', 2027, 'active') returning id into sa2;
  insert into plc.student (org_id, roll_number, full_name, programme, batch_year, status) values (o1, 'B1', 'Beta One', 'B', 2027, 'active') returning id into sb1;
  insert into plc.student (org_id, roll_number, full_name, programme, batch_year, status) values (o1, 'B2', 'Beta Two', 'B', 2027, 'opted_out') returning id into sb2;
  insert into plc.student (org_id, roll_number, full_name, programme, batch_year, status) values (o1, 'O1', 'Old One', 'A', 2026, 'active') returning id into s26;
  insert into plc.company (org_id, name) values (o1, 'Tier Co') returning id into c1;
  -- A1 placed through an offer accepted as "dream" (today's policy would call 600000 regular); B1 placed outside the cell
  insert into plc.offer (org_id, student_id, company_id, kind, title, ctc_total, status, source, accept_check, verified_at)
    values (o1, sa1, c1, 'offer', 'Dev', 600000, 'accepted', 'office', '{"tier": "dream"}', now());
  insert into plc.outcome (org_id, student_id, kind, employer, package_inr) values (o1, sb1, 'placed', 'Elsewhere Ltd', 500000);
  insert into plc.exam_qualification (org_id, student_id, exam, year) values (o1, sb1, 'GATE', 2027);

  -- ---------------------------------------------------------------- gap 3: viewers see counts only
  perform set_config('request.jwt.claims', json_build_object('sub', uv, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from plc.report_unplaced(o1, 2027); if n <> 0 then raise exception 'FAIL 3a: viewer sees % unplaced names', n; end if;
  j := plc.report_unplaced_counts(o1, 2027); if jsonb_array_length(j) = 0 then raise exception 'FAIL 3b: viewer gets no counts'; end if;
  j := plc.naac_52(o1, 2027);
  if jsonb_array_length(j -> 'placed') <> 0 or jsonb_array_length(j -> 'exams') <> 0 then raise exception 'FAIL 3c: viewer sees NAAC names %', j; end if;
  if (j ->> 'placed_count')::int <> 2 or (j ->> 'exam_count')::int <> 1 or not (j ->> 'names_hidden')::boolean then raise exception 'FAIL 3d: viewer counts %', j; end if;
  reset role;
  if exists (select 1 from plc.access_event where org_id = o1 and entity = 'naac_52') then raise exception 'FAIL 3e: logged a names export for counts only'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from plc.report_unplaced(o1, 2027); if n <> 1 then raise exception 'FAIL 3f: coordinator unplaced % (want A2 only)', n; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uh, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from plc.report_unplaced(o1, 2027); if n <> 1 then raise exception 'FAIL 3g: head unplaced %', n; end if;
  j := plc.naac_52(o1, 2027);
  if jsonb_array_length(j -> 'placed') <> 2 or jsonb_array_length(j -> 'exams') <> 1 or (j ->> 'names_hidden')::boolean then raise exception 'FAIL 3h: head NAAC lists %', j; end if;
  reset role;
  if not exists (select 1 from plc.access_event where org_id = o1 and entity = 'naac_52') then raise exception 'FAIL 3i: names export not logged'; end if;

  -- ---------------------------------------------------------------- gap 5: policy decides, report setting is the fallback
  perform set_config('request.jwt.claims', json_build_object('sub', uh, 'role', 'authenticated')::text, true); set local role authenticated;
  perform plc.save_report_config(o1, false, false, null);
  j := plc.report_settings(o1);
  if j ->> 'opted_source' <> 'report' or (j ->> 'exclude_opted_out')::boolean then raise exception 'FAIL 5a: no policy, report setting %', j; end if;
  -- 2027: 4 students, 2 placed, 1 opted out; report setting off: 2 / 4 = 50%
  if ((plc.report_placement(o1, 2027) -> 'total' ->> 'pct')::numeric) <> 50 then raise exception 'FAIL 5b: % with the report setting', plc.report_placement(o1, 2027) -> 'total'; end if;
  p1 := plc.save_policy(o1, null, 'P', 2027, '{"max_offers": 1, "opt_out_excluded_from_denominator": true}'); perform plc.activate_policy(p1);
  j := plc.report_settings(o1);
  if j ->> 'opted_source' <> 'policy' or not (j ->> 'exclude_opted_out')::boolean then raise exception 'FAIL 5c: policy did not decide %', j; end if;
  -- policy on: 2 / (4 - 1) = 66.7%
  if ((plc.report_placement(o1, 2027) -> 'total' ->> 'pct')::numeric) <> 66.7 then raise exception 'FAIL 5d: % with the policy', plc.report_placement(o1, 2027) -> 'total'; end if;
  if (select placement_pct from plc.nirf_outcomes(o1, 2027) where programme = 'B') <> 100 then raise exception 'FAIL 5e: NIRF ignores the policy'; end if;

  -- ---------------------------------------------------------------- L11 and gap 4
  if not exists (select 1 from jsonb_array_elements(plc.report_placement(o1, 2027) -> 'by_tier') t where t ->> 'k' = 'dream') then raise exception 'FAIL L11: tier not from acceptance'; end if;
  j := plc.report_batches(o1, 2025, 2027);
  if jsonb_array_length(j) <> 2 or (j -> 1 ->> 'batch')::int <> 2027 or (j -> 1 ->> 'placed')::int <> 2 or (j -> 0 ->> 'n')::int <> 1 then raise exception 'FAIL 4a: batches %', j; end if;
  begin perform plc.report_batches(o1, 2000, 2027); raise exception 'FAIL 4b: too many batches'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  raise notice 'test-0443 passed';
end $$;
