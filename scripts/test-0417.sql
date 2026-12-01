-- Self-test for 0417 (Placement E demo hook): rebuild the demo inside the rolled-back dry run and check E's parts exist.
--   python scripts/dry-run.py supabase/migrations/0417_plc_e_demo.sql scripts/test-0417.sql
do $$
declare r jsonb; o uuid; n int;
begin
  r := plc.demo_rebuild();
  if r is null then raise notice 'demo logins missing: skipped'; return; end if;
  if jsonb_array_length(r -> 'extensions_failed') > 0 then raise exception 'FAIL: demo extensions failed %', r -> 'extensions_failed'; end if;
  o := (r ->> 'org')::uuid;
  select count(*) into n from plc.drive_share where org_id = o and open; if n < 1 then raise exception 'FAIL: no drive opened'; end if;
  select count(*) into n from plc.consent where org_id = o; if n < 5 then raise exception 'FAIL: consents %', n; end if;
  select count(*) into n from plc.training_certificate where org_id = o; if n < 3 then raise exception 'FAIL: certificates %', n; end if;
  select count(*) into n from plc.test_attempt where org_id = o and status = 'submitted'; if n < 10 then raise exception 'FAIL: attempts %', n; end if;
  select count(*) into n from plc.application a join plc.job j on j.id = a.job_id join plc.drive_share s on s.drive_id = j.drive_id and s.open where a.org_id = o and a.status = 'shortlisted';
  if n < 1 then raise exception 'FAIL: recruiter shortlist'; end if;
  raise notice 'test-0417 passed: %', r;
end $$;
