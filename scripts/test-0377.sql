-- Self-test for 0377 (demo giving hook). python scripts/dry-run.py supabase/migrations/0377_alum_demo_giving.sql scripts/test-0377.sql
-- Runs the hook on the live demo organisation inside the rolled-back transaction (needs the demo to exist).
do $$
declare o uuid; u jsonb; n int; j jsonb;
begin
  select org_id into o from alum.demo_site where one;
  if o is null then raise notice 'NOTE: no demo site here'; return; end if;
  select jsonb_build_object('admin', (select id from auth.users where lower(email) = 'admin@alum-demo.example.test'), 'finance', (select id from auth.users where lower(email) = 'finance@alum-demo.example.test'),
                            'alumnus', (select id from auth.users where lower(email) = 'alumnus@alum-demo.example.test')) into u;
  if has_function_privilege('authenticated', 'alum.demo_extend_d(uuid,jsonb)', 'execute') then raise exception 'FAIL 1: hook callable by users'; end if;
  -- the hook expects a fresh demo (it is run by alum.demo_rebuild after the wipe); the restored demo already ran it once,
  -- so rebuild the demo (which wipes and runs every hook, this one included) instead of calling the hook a second time
  j := alum.demo_rebuild();
  o := (select org_id from alum.demo_site where one);
  if j::text like '%demo_extend_d%' then raise exception 'FAIL 1: hook failed in the rebuild: %', j; end if;
  if (select count(*) from alum.issuing_entity where org_id = o and confirmed_at is not null) <> 1 then raise exception 'FAIL 2: entity'; end if;
  if (select count(*) from alum.membership where org_id = o and receipt_number like 'MEM/%') <> 8 then raise exception 'FAIL 3: dues'; end if;
  if alum.public_campaign('demo-scholarship') is null then raise exception 'FAIL 4: public page'; end if;
  if (select count(*) from alum.pledge where org_id = o) <> 1 then raise exception 'FAIL 5: pledge'; end if;
end $$;
