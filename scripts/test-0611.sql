-- Self-test for 0611 (verified-only NIRF counts; leavers out of the graduating batch). Rolled-back dry run; raises on failure.
do $$
declare o uuid; s1 bigint; s2 bigint; s3 bigint; s4 bigint; s5 bigint; c bigint; r record;
begin
  o := (select org_id from plc.student order by id limit 1);
  if o is null then raise notice 'no placement org: skipped'; return; end if;
  insert into plc.company (org_id, name) values (o, 'QA 611 Co') returning id into c;
  insert into plc.student (org_id, full_name, roll_number, programme, batch_year, status) values
    (o, 'QA611 Verified', 'QA611-1', 'QA611 Prog', 2031, 'active') returning id into s1;
  insert into plc.student (org_id, full_name, roll_number, programme, batch_year, status) values
    (o, 'QA611 Unverified', 'QA611-2', 'QA611 Prog', 2031, 'active') returning id into s2;
  insert into plc.student (org_id, full_name, roll_number, programme, batch_year, status, status_reason) values
    (o, 'QA611 Left', 'QA611-3', 'QA611 Prog', 2031, 'opted_out', 'Left the institution (CampusTwin)') returning id into s3;
  insert into plc.student (org_id, full_name, roll_number, programme, batch_year, status) values
    (o, 'QA611 Higher', 'QA611-4', 'QA611 Prog', 2031, 'active') returning id into s4;
  insert into plc.student (org_id, full_name, roll_number, programme, batch_year, status) values
    (o, 'QA611 Declined', 'QA611-5', 'QA611 Prog', 2031, 'active') returning id into s5;
  insert into plc.offer (org_id, student_id, company_id, kind, title, ctc_total, status, verified_at) values
    (o, s1, c, 'offer', 'QA', 600000, 'accepted', now()),
    (o, s1, c, 'offer', 'QA', 900000, 'accepted', now()),       -- two offers: counted once, best package
    (o, s2, c, 'offer', 'QA', 500000, 'accepted', null),         -- not verified
    (o, s3, c, 'offer', 'QA', 700000, 'accepted', now()),        -- left the institution
    (o, s5, c, 'offer', 'QA', 800000, 'declined', now());        -- declined
  insert into plc.outcome (org_id, student_id, kind, institution, verified) values (o, s4, 'higher_studies', 'QA Univ', true);
  perform set_config('request.jwt.claims', '{"role": "service_role"}', true);
  select * into r from plc.link_nirf_counts(o, 2031) x where x.programme = 'QA611 Prog';
  perform set_config('request.jwt.claims', '', true);
  if r.graduating <> 4 then raise exception 'FAIL graduating %', r.graduating; end if;
  if r.left_excluded <> 1 then raise exception 'FAIL left %', r.left_excluded; end if;
  if r.placed <> 1 or r.placed_unverified <> 1 then raise exception 'FAIL placed % / %', r.placed, r.placed_unverified; end if;
  if r.higher_studies <> 1 then raise exception 'FAIL higher %', r.higher_studies; end if;
  if r.median_salary <> 900000 then raise exception 'FAIL median %', r.median_salary; end if;
  -- signed-in people cannot call it
  if has_function_privilege('authenticated', 'plc.link_nirf_counts(uuid, integer)', 'execute') then raise exception 'FAIL grants'; end if;
  raise notice 'test-0611 OK';
end $$;
