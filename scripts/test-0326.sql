-- Self-test for 0326 (Finance demo). Run through:
--   python scripts/dry-run.py supabase/migrations/0326_fin_demo.sql scripts/test-0326.sql      (0324 and 0325 already live)
do $$
declare
  k text; u uuid; ids jsonb := '{}'::jsonb; o uuid; o2 uuid; n int; j jsonb; dr numeric; cr numeric; v_aud uuid; n_ext int;
begin
  foreach k in array array['owner', 'head', 'accountant', 'cashier', 'approver', 'auditor', 'viewer'] loop
    -- the demo logins have fixed addresses: reuse them when they already exist (restored fixture data), else make them
    select id into u from auth.users where email = k || '@fin-demo.example.test';
    if u is null then
      u := gen_random_uuid();
      insert into auth.users (id, email, aud, role) values (u, k || '@fin-demo.example.test', 'authenticated', 'authenticated');
    end if;
    ids := ids || jsonb_build_object(k, u);
  end loop;

  -- an extension function from "another package" runs, and a broken one is reported without stopping the rebuild
  -- (later Finance packages add their own fin.demo_extend_* functions, so count relative to those already there)
  select count(*) into n_ext from pg_proc where pronamespace = 'fin'::regnamespace and proname like 'demo\_extend\_%' and pronargs = 2;
  create function fin.demo_extend_test_ok(p_org uuid, p_users jsonb) returns void language plpgsql as $f$
  begin perform fin._demo_as((p_users ->> 'accountant')::uuid); insert into fin.party (org_id, name) values (p_org, 'Extension party'); end $f$;
  create function fin.demo_extend_test_bad(p_org uuid, p_users jsonb) returns void language plpgsql as $f$
  begin raise exception 'boom'; end $f$;

  j := fin.demo_rebuild();
  o := (j ->> 'org')::uuid;
  if j is null or (j ->> 'posted')::int < 20 then raise exception 'FAIL 1: rebuild result %', j; end if;
  if (j ->> 'extensions_run')::int <> n_ext + 1 or jsonb_array_length(j -> 'extensions_failed') <> 1 or j -> 'extensions_failed' -> 0 ->> 'function' <> 'demo_extend_test_bad' then raise exception 'FAIL 1: extensions %', j; end if;
  if not exists (select 1 from fin.party where org_id = o and name = 'Extension party') then raise exception 'FAIL 1: extension did not run'; end if;
  select sum(debit), sum(credit) into dr, cr from fin.gl_entry where org_id = o;
  if dr is distinct from cr or dr is null or dr = 0 then raise exception 'FAIL 1: demo ledger does not balance (% / %)', dr, cr; end if;
  select count(*) into n from fin.audit_event where org_id = o and entity = 'party' and actor_id = (ids ->> 'accountant')::uuid;
  if n < 8 then raise exception 'FAIL 1: demo changes are not in the trail (%)', n; end if;
  -- only the core demo's own approvals (the fees demo extension adds concession/transfer approvals of its own)
  if (select count(*) from fin.approval where org_id = o and ref like 'DEMO-%' and status = 'pending') <> 1 or (select count(*) from fin.approval where org_id = o and ref like 'DEMO-%' and status = 'approved') <> 1 then
    raise exception 'FAIL 1: demo approvals';
  end if;
  if not fin.demo_login_ok('owner@fin-demo.example.test') or fin.demo_login_ok('qa@example.com') then raise exception 'FAIL 1: demo_login_ok'; end if;
  if not fin.demo_flag('head@fin-demo.example.test') then raise exception 'FAIL 1: demo_flag'; end if;
  if (select raw_app_meta_data ->> 'demo' from auth.users where id = (ids ->> 'head')::uuid) <> 'true' then raise exception 'FAIL 1: flag not written'; end if;
  begin update auth.users set email = 'x@example.test' where id = (ids ->> 'head')::uuid; raise exception 'FAIL 1: demo email changed';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;

  -- rebuilding again reuses the marker, wipes and remakes (no duplicates)
  j := fin.demo_rebuild();
  if (j ->> 'org')::uuid <> o then raise exception 'FAIL 2: org changed'; end if;
  select count(*) into n from core.organisation where name = 'Demo — Eternity Education Trust'; if n <> 1 then raise exception 'FAIL 2: % demo organisations', n; end if;
  select count(*) into n from fin.party where org_id = o and name = 'Extension party'; if n <> 1 then raise exception 'FAIL 2: duplicate parties'; end if;

  -- the guard: demo logins cannot change roles, plan, billing, approval rules or the organisation
  perform set_config('request.jwt.claims', json_build_object('sub', ids ->> 'owner', 'role', 'authenticated', 'email', 'owner@fin-demo.example.test')::text, true);
  set local role authenticated;
  begin insert into fin.role_grant (org_id, user_id, role) values (o, (ids ->> 'viewer')::uuid, 'finance_head'); raise exception 'FAIL 3: demo changed roles';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform fin.grant_role(o, 'viewer@fin-demo.example.test', 'accountant'); raise exception 'FAIL 3: demo granted a role';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform fin.approval_policy_set(o, 'payment', true, 1, 'approver'); raise exception 'FAIL 3: demo changed approval rules';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform fin.choose_plan(o, 'fin_standard'); raise exception 'FAIL 3: demo changed plan';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin update core.organisation set name = 'x' where id = o; raise exception 'FAIL 3: demo renamed the organisation';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  -- but works the books: the owner reads the audit trail and the ledger
  if fin.role(o) <> 'admin' then raise exception 'FAIL 3: demo owner is not admin'; end if;
  select count(*) into n from fin.audit_event; if n < 20 then raise exception 'FAIL 3: demo owner cannot read the trail (%)', n; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ids ->> 'accountant', 'role', 'authenticated', 'email', 'accountant@fin-demo.example.test')::text, true);
  set local role authenticated;
  insert into fin.party (org_id, name) values (o, 'Demo can add parties');
  if fin.role(o) <> 'accountant' then raise exception 'FAIL 3: demo accountant'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ids ->> 'cashier', 'role', 'authenticated', 'email', 'cashier@fin-demo.example.test')::text, true);
  set local role authenticated;
  if not fin.has_role(o, 'cashier') or fin.has_role(o, 'accountant') then raise exception 'FAIL 3: demo cashier'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ids ->> 'auditor', 'role', 'authenticated', 'email', 'auditor@fin-demo.example.test')::text, true);
  set local role authenticated;
  select count(*) into n from fin.audit_event; if n < 20 then raise exception 'FAIL 3: demo auditor cannot read the trail'; end if;
  begin insert into fin.party (org_id, name) values (o, 'Auditor writes'); raise exception 'FAIL 3: auditor wrote'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;

  -- not callable by users
  if has_function_privilege('authenticated', 'fin.demo_rebuild()', 'execute') or has_function_privilege('authenticated', 'fin.demo_flag(text)', 'execute')
     or has_function_privilege('anon', 'fin.demo_login_ok(text)', 'execute') then raise exception 'FAIL 4: grants'; end if;
  -- (nightly job check dropped: the demo rebuild jobs were unscheduled on 7 Dec 2026 when all demo data left live)
  -- a user session cannot run the rebuild
  perform set_config('request.jwt.claims', json_build_object('sub', ids ->> 'owner', 'role', 'authenticated')::text, true);
  begin perform fin.demo_rebuild(); raise exception 'FAIL 4: rebuild by a session'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform set_config('request.jwt.claims', '', true);

  -- removal leaves nothing behind
  perform fin.demo_remove();
  if exists (select 1 from core.organisation where id = o) or exists (select 1 from fin.account where org_id = o) or exists (select 1 from fin.audit_event where org_id = o) then
    raise exception 'FAIL 5: demo not removed';
  end if;
end $$;
