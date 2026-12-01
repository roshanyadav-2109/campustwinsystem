-- Self-test for 0373 (Alumni demo). Run through:
--   python scripts/dry-run.py supabase/migrations/0373_alum_demo.sql scripts/test-0373.sql
-- Rolled back. It makes the eight demo logins inside the transaction, rebuilds twice, and checks the guard and the checks the Worker makes.
do $$
declare
  k text; v_res jsonb; v_org uuid; n int; uid uuid; ua uuid; ual uuid;
  keys constant text[] := array['owner', 'admin', 'finance', 'chapter', 'batch', 'moderator', 'viewer', 'alumnus'];
begin
  foreach k in array keys loop
    insert into auth.users (id, email, aud, role) values (gen_random_uuid(), k || '@alum-demo.example.test', 'authenticated', 'authenticated') on conflict do nothing;
  end loop;
  v_res := alum.demo_rebuild();
  if v_res is null then raise exception 'FAIL 1: no rebuild result'; end if;
  if jsonb_array_length(v_res -> 'extensions_failed') <> 0 then raise exception 'FAIL 1: extension failed %', v_res -> 'extensions_failed'; end if;
  v_org := (v_res ->> 'org')::uuid;
  if (select count(*) from alum.member where org_id = v_org and status = 'verified') < 55 then raise exception 'FAIL 1: verified alumni'; end if;
  if (select count(*) from alum.member where org_id = v_org and status = 'pending') < 3 or (select count(*) from alum.member where org_id = v_org and status = 'rejected') <> 1 then raise exception 'FAIL 1: pending / rejected'; end if;
  if (select count(distinct batch_year) from alum.member where org_id = v_org) < 12 then raise exception 'FAIL 1: batches'; end if;
  if (select count(*) from alum.donation where org_id = v_org) < 20 then raise exception 'FAIL 1: donations %', (select count(*) from alum.donation where org_id = v_org); end if;
  if not exists (select 1 from alum.donation where org_id = v_org and receipt_number like '80G/%') then raise exception 'FAIL 1: no 80G receipt'; end if;
  if not exists (select 1 from alum.donation where org_id = v_org and not eligible_80g and not_eligible_why is not null) then raise exception 'FAIL 1: no ineligible donation'; end if;
  if (select count(*) from alum.event where org_id = v_org) < 4 or (select count(*) from alum.job where org_id = v_org) < 3 or (select count(*) from alum.post where org_id = v_org) < 3 then raise exception 'FAIL 1: content'; end if;
  if to_regclass('alum.chapter') is not null and (select count(*) from alum.chapter where org_id = v_org) < 2 then raise notice 'NOTE: no chapters made (package C tables differ)'; end if;
  select id into ua from auth.users where email = 'admin@alum-demo.example.test';
  select id into ual from auth.users where email = 'alumnus@alum-demo.example.test';
  if (select count(*) from alum.role_grant where org_id = v_org) <> 6 then raise exception 'FAIL 1: grants'; end if;
  if not alum.demo_login_ok('owner@alum-demo.example.test') or not alum.demo_login_ok('alumnus@alum-demo.example.test') or alum.demo_login_ok('x@example.com') then raise exception 'FAIL 2: demo_login_ok'; end if;
  if not alum.demo_flag('alumnus@alum-demo.example.test') then raise exception 'FAIL 2: demo_flag'; end if;
  if (select raw_app_meta_data ->> 'demo' from auth.users where id = ual) <> 'true' then raise exception 'FAIL 2: not flagged'; end if;

  -- a second rebuild is clean (same organisation, no duplicates)
  v_res := alum.demo_rebuild();
  if (v_res ->> 'org')::uuid <> v_org or jsonb_array_length(v_res -> 'extensions_failed') <> 0 then raise exception 'FAIL 3: second rebuild %', v_res; end if;
  select count(*) into n from alum.member where org_id = v_org and email = 'alumnus@alum-demo.example.test'; if n <> 1 then raise exception 'FAIL 3: duplicate alumnus'; end if;

  -- the demo guard: a demo login cannot change roles, billing or the organisation, nor its own password
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated', 'email', 'admin@alum-demo.example.test')::text, true);
  set local role authenticated;
  if alum.role(v_org) <> 'admin' then raise exception 'FAIL 4: demo admin has no access'; end if;
  reset role;   -- the guard is a trigger keyed on the JWT email, so it fires for the owner role too
  begin update core.organisation set name = 'x' where id = v_org; raise exception 'FAIL 4: demo changed the organisation';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; if sqlerrm not like '%demo login%' then raise; end if; end;
  begin delete from alum.role_grant where org_id = v_org; raise exception 'FAIL 4: demo removed roles';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin update auth.users set email = 'z@example.com' where id = ua; raise exception 'FAIL 4: demo email changed';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  -- the rebuild refuses to run for a signed-in person
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  begin perform alum.demo_rebuild(); raise exception 'FAIL 4: a person rebuilt the demo';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform set_config('request.jwt.claims', '', true);
  if has_function_privilege('authenticated', 'alum.demo_rebuild()', 'execute') or has_function_privilege('anon', 'alum.demo_login_ok(text)', 'execute') then raise exception 'FAIL 4: grants'; end if;

  -- every alum table with an org_id still has its audit trigger (the demo tables included)
  if exists (select 1 from pg_class c where c.relnamespace = 'alum'::regnamespace and c.relkind = 'r' and not c.relispartition
       -- never in the trail by design: private chat and anonymous survey answers (0370), secret ballots (0379), system logs (0372)
       and c.relname not in ('audit_event', 'access_event', 'series', 'billing_event', 'signup_intent', 'demo_site',
                             'chat_message', 'chat_report', 'survey_response', 'election_ballot', 'api_key_use', 'webhook_delivery') and c.relname not like 'audit_event\_%'
       and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'org_id' and not a.attisdropped)
       and not exists (select 1 from pg_trigger g where g.tgrelid = c.oid and not g.tgisinternal and g.tgname = 'audit_change')) then
    raise exception 'FAIL 5: a table has no audit trigger';
  end if;
  raise notice 'test-0373 OK';
end $$;
