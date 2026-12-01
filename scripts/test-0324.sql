-- Self-test for 0324 (Finance roles, audit trail, approvals). Run through:
--   python scripts/dry-run.py supabase/migrations/0324_fin_roles_audit_approvals.sql scripts/test-0324.sql
-- (add 0325 / 0326 migrations before the test to test the whole foundation). Rolled back; any failure raises 'FAIL ...'.
-- Real sessions: request.jwt.claims + role authenticated, so row security and grants apply.
do $$
declare
  uo uuid := gen_random_uuid(); uh uuid := gen_random_uuid(); u_acc uuid := gen_random_uuid(); uc uuid := gen_random_uuid();
  up uuid := gen_random_uuid(); uu uuid := gen_random_uuid(); uv uuid := gen_random_uuid(); ux uuid := gen_random_uuid();
  up2 uuid := gen_random_uuid(); un uuid := gen_random_uuid();
  o1 uuid := gen_random_uuid(); o2 uuid := gen_random_uuid(); m uuid;
  n int; r text; id1 bigint; id2 bigint; acc bigint; t record; missing text;
begin
  insert into auth.users (id, email, aud, role) values
    (uo, 'qa-fin0-owner@example.com', 'authenticated', 'authenticated'), (uh, 'qa-fin0-head@example.com', 'authenticated', 'authenticated'),
    (u_acc, 'qa-fin0-acc@example.com', 'authenticated', 'authenticated'), (uc, 'qa-fin0-cash@example.com', 'authenticated', 'authenticated'),
    (up, 'qa-fin0-appr@example.com', 'authenticated', 'authenticated'), (uu, 'qa-fin0-aud@example.com', 'authenticated', 'authenticated'),
    (uv, 'qa-fin0-view@example.com', 'authenticated', 'authenticated'), (ux, 'qa-fin0-other@example.com', 'authenticated', 'authenticated'),
    (up2, 'qa-fin0-appr2@example.com', 'authenticated', 'authenticated'), (un, 'qa-fin0-new@example.com', 'authenticated', 'authenticated');
  insert into core.organisation (id, name) values (o1, 'Sample — fin A'), (o2, 'Sample — fin A other');
  insert into core.subscription (org_id, product_code, status) values (o1, 'finance', 'active'), (o2, 'finance', 'active');
  insert into core.membership (org_id, user_id, role, status) values (o1, uo, 'owner', 'active');
  insert into fin.role_grant (org_id, user_id, role) values
    (o1, uh, 'finance_head'), (o1, u_acc, 'accountant'), (o1, uc, 'cashier'), (o1, up, 'approver'), (o1, up2, 'approver'), (o1, uu, 'auditor'), (o1, uv, 'viewer');
  insert into fin.settings (org_id, legal_name) values (o1, 'Sample — fin A');
  insert into fin.account (org_id, code, name, root_type) values (o1, '1000', 'Assets', 'asset');   -- before the trail is looked at

  -- ------------------------------------------------------------ 1. a trail trigger on EVERY fin table
  select string_agg(c.relname, ', ') into missing
  from pg_class c
  where c.relnamespace = 'fin'::regnamespace and c.relkind in ('r', 'p') and not c.relispartition
    and c.relname not in ('audit_event', 'billing_event')
    -- global reference tables (no organisation, read-only for every signed-in user, changed only by migrations): tax package E
    and c.relname not in ('state_ref', 'gst_rate_ref', 'tax_param', 'tds_section_ref', 'tds_flag_ref', 'tds_flag_meaning', 'tds_rate_ref', 'api_idem')  -- api_idem: 24-hour idempotency answers, not business data
    and not exists (select 1 from pg_trigger g where g.tgrelid = c.oid and not g.tgisinternal and g.tgname in ('audit_change', 'audit_batch'));
  if missing is not null then raise exception 'FAIL 1: no audit trigger on fin table(s): %', missing; end if;
  -- the trail itself and billing history are append-only
  select count(*) into n from pg_trigger g where g.tgrelid = 'fin.audit_event'::regclass and g.tgname = 'audit_event_no_change';
  if n <> 1 then raise exception 'FAIL 1: audit_event not protected'; end if;
  -- no function that drops the trigger, and users cannot call the attach helper
  if has_function_privilege('authenticated', 'fin.audit_attach(regclass)', 'execute') then raise exception 'FAIL 1: attach callable by users'; end if;
  if has_function_privilege('authenticated', 'fin._log(uuid,text,text,text,text,text,jsonb,jsonb,jsonb,jsonb)', 'execute') then raise exception 'FAIL 1: _log callable by users'; end if;
  if has_table_privilege('authenticated', 'fin.audit_event', 'insert') or has_table_privilege('authenticated', 'fin.audit_event', 'update')
     or has_table_privilege('authenticated', 'fin.audit_event', 'delete') then raise exception 'FAIL 1: users can write the trail'; end if;
  -- a new table is picked up by the event trigger (when the database allows one)
  if exists (select 1 from pg_event_trigger where evtname = 'fin_autoattach') then
    create table fin._probe_0324 (id bigint generated always as identity primary key, org_id uuid not null references core.organisation(id) on delete cascade, x int);
    if not exists (select 1 from pg_trigger g where g.tgrelid = 'fin._probe_0324'::regclass and g.tgname = 'audit_change') then
      raise exception 'FAIL 1: event trigger did not attach the trail to a new table';
    end if;
    drop table fin._probe_0324;
  else
    raise notice 'NOTE: no event trigger here; new tables need fin.audit_attach by hand';
  end if;

  -- ------------------------------------------------------------ 2. roles
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if fin.role(o1) <> 'admin' or not fin.has_role(o1, 'owner') or not fin.has_role(o1, 'finance_head') then raise exception 'FAIL 2: owner'; end if;
  if fin.role(o2) is not null then raise exception 'FAIL 2: owner sees another organisation'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uh, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if fin.role(o1) <> 'admin' or fin.has_role(o1, 'owner') or not fin.has_role(o1, 'approver') or not fin.has_role(o1, 'cashier') then raise exception 'FAIL 2: finance head'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u_acc, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if fin.role(o1) <> 'accountant' or fin.has_role(o1, 'approver') or fin.has_role(o1, 'finance_head') then raise exception 'FAIL 2: accountant'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if fin.role(o1) is not null or not fin.has_role(o1, 'cashier') or fin.has_role(o1, 'accountant') then raise exception 'FAIL 2: cashier'; end if;
  if not exists (select 1 from fin.my_orgs() x where x = o1) then raise exception 'FAIL 2: cashier cannot open the organisation'; end if;
  select count(*) into n from fin.account; if n <> 0 then raise exception 'FAIL 2: cashier reads the ledger masters'; end if;
  reset role;
  foreach r in array array['approver', 'auditor', 'viewer'] loop
    perform set_config('request.jwt.claims', json_build_object('sub', case r when 'approver' then up when 'auditor' then uu else uv end, 'role', 'authenticated')::text, true);
    set local role authenticated;
    if fin.role(o1) <> 'viewer' then raise exception 'FAIL 2: % must read only', r; end if;
    select count(*) into n from fin.account; if n <> 1 then raise exception 'FAIL 2: % reads %', r, n; end if;
    begin insert into fin.account (org_id, code, name, root_type) values (o1, '9999', 'x', 'asset'); raise exception 'FAIL 2: % wrote an account', r;
    exception when insufficient_privilege or others then if sqlerrm like 'FAIL%' then raise; end if; end;
    reset role;
  end loop;
  perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if fin.role(o1) is not null or fin.has_role(o1, 'viewer') then raise exception 'FAIL 2: outsider has a role'; end if;
  select count(*) into n from fin.account; if n <> 0 then raise exception 'FAIL 2: outsider reads accounts'; end if;
  reset role;

  -- give and take away
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform fin.grant_role(o1, 'qa-fin0-new@example.com', 'accountant');
  if (select count(*) from fin.role_grant where org_id = o1 and user_id = un and role = 'accountant') <> 1 then raise exception 'FAIL 2: grant'; end if;
  perform fin.grant_role(o1, 'qa-fin0-new@example.com', 'finance_head');   -- the owner may
  perform fin.revoke_role(o1, un, 'finance_head');
  begin perform fin.grant_role(o1, 'qa-fin0-nobody@example.com', 'viewer'); raise exception 'FAIL 2: no-login accepted';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; if sqlerrm <> 'NO_LOGIN' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uh, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform fin.grant_role(o1, 'qa-fin0-new@example.com', 'finance_head'); raise exception 'FAIL 2: head made a head';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform fin.grant_role(o1, 'qa-fin0-new@example.com', 'cashier');
  if (select count(*) from fin.list_roles(o1)) < 8 then raise exception 'FAIL 2: list_roles'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u_acc, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform fin.grant_role(o1, 'qa-fin0-new@example.com', 'viewer'); raise exception 'FAIL 2: accountant granted a role';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  -- the last head cannot be removed (owner counts, so remove the owner's rival grants first: owner stays)
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform fin.revoke_role(o1, uh, 'finance_head');   -- the owner is still a head, so this is fine
  reset role;

  -- ------------------------------------------------------------ 3. audit trail
  perform set_config('request.jwt.claims', json_build_object('sub', u_acc, 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into fin.party (org_id, name, kind) values (o1, 'Test vendor', 'vendor');
  update fin.party set name = 'Test vendor 2' where org_id = o1 and name = 'Test vendor';
  delete from fin.party where org_id = o1 and name = 'Test vendor 2';
  begin perform count(*) from fin.audit_event; if (select count(*) from fin.audit_event) <> 0 then raise exception 'FAIL 3: accountant reads the trail'; end if; end;
  reset role;
  select count(*) into n from fin.audit_event where org_id = o1 and entity = 'party' and action = 'added' and actor_id = u_acc;
  if n <> 1 then raise exception 'FAIL 3: insert not logged (%)', n; end if;
  select count(*) into n from fin.audit_event where org_id = o1 and entity = 'party' and action = 'changed'
    and diff -> 'name' = '["Test vendor", "Test vendor 2"]'::jsonb and old_data ->> 'name' = 'Test vendor' and new_data ->> 'name' = 'Test vendor 2';
  if n <> 1 then raise exception 'FAIL 3: update not logged with old and new'; end if;
  select count(*) into n from fin.audit_event where org_id = o1 and entity = 'party' and action = 'removed' and old_data ->> 'name' = 'Test vendor 2';
  if n <> 1 then raise exception 'FAIL 3: delete not logged'; end if;
  select count(*) into n from fin.audit_event where org_id = o1 and entity = 'role_grant' and action = 'added';
  if n < 2 then raise exception 'FAIL 3: role changes not logged'; end if;
  -- nobody edits or deletes the trail (not even the database owner outside the retention job)
  begin update fin.audit_event set label = 'x' where org_id = o1; raise exception 'FAIL 3: trail edited';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin delete from fin.audit_event where org_id = o1; raise exception 'FAIL 3: trail deleted';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  -- readers: owner, head, auditor; not viewer, accountant, cashier, other organisation
  foreach r in array array['owner', 'auditor', 'viewer', 'accountant', 'cashier', 'other'] loop
    perform set_config('request.jwt.claims', json_build_object('sub', case r when 'owner' then uo when 'auditor' then uu when 'viewer' then uv
      when 'accountant' then u_acc when 'cashier' then uc else ux end, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select count(*) into n from fin.audit_event;
    if (r in ('owner', 'auditor') and n = 0) or (r not in ('owner', 'auditor') and n > 0) then raise exception 'FAIL 3: % sees % trail rows', r, n; end if;
    reset role;
  end loop;
  -- masked credentials
  update fin.settings set legal_name = 'Sample — fin A2' where org_id = o1;
  select count(*) into n from fin.audit_event where entity = 'settings' and action = 'changed' and diff ? 'legal_name';
  if n <> 1 then raise exception 'FAIL 3: settings change'; end if;
  -- a view is logged once per ten minutes
  perform set_config('request.jwt.claims', json_build_object('sub', uu, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform fin.audit_event(o1, 'view', 'viewed', 'audit', null, 'Audit trail');
  perform fin.audit_event(o1, 'view', 'viewed', 'audit', null, 'Audit trail');
  begin perform fin.audit_event(o1, 'change', 'x', 'x'); raise exception 'FAIL 3: hand-written change'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  select count(*) into n from fin.audit_event where kind = 'view' and entity = 'audit'; if n <> 1 then raise exception 'FAIL 3: views (%)', n; end if;

  -- ------------------------------------------------------------ 4. approvals
  perform set_config('request.jwt.claims', json_build_object('sub', u_acc, 'role', 'authenticated')::text, true);
  /* 0339: approval_request is closed to signed-in users, so this section runs as the database (the checks inside the functions still use the claims) */
  if fin.approval_request(o1, 'payment', 'V-1', 40000, 'Pay vendor') is not null then raise exception 'FAIL 4: small payment needs approval'; end if;
  id1 := fin.approval_request(o1, 'payment', 'V-2', 60000, 'Pay vendor big');
  if id1 is null then raise exception 'FAIL 4: big payment needs approval'; end if;
  if fin.approval_request(o1, 'payment', 'V-2', 60000, 'Pay vendor big') is distinct from id1 then raise exception 'FAIL 4: second ask must return the same request'; end if;
  begin perform fin.approval_decide(id1, true); raise exception 'FAIL 4: accountant approved';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  
  -- a maker who is also an approver cannot approve their own
  perform set_config('request.jwt.claims', json_build_object('sub', up, 'role', 'authenticated')::text, true);
  /* 0339: approval_request is closed to signed-in users, so this section runs as the database (the checks inside the functions still use the claims) */
  id2 := fin.approval_request(o1, 'refund', 'R-1', 500, 'Refund');
  if id2 is null then raise exception 'FAIL 4: refund always needs approval'; end if;
  begin perform fin.approval_decide(id2, true); raise exception 'FAIL 4: maker approved own request';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  
  begin update fin.approval set status = 'approved', checker_id = maker_id where id = id2; raise exception 'FAIL 4: database let a maker be the checker';
  exception when check_violation then null; when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform set_config('request.jwt.claims', json_build_object('sub', up2, 'role', 'authenticated')::text, true);
  /* 0339: approval_request is closed to signed-in users, so this section runs as the database (the checks inside the functions still use the claims) */
  begin perform fin.approval_decide(id2, false); raise exception 'FAIL 4: rejection without reason';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform fin.approval_decide(id2, false, 'Not a valid refund');
  perform fin.approval_decide(id1, true);
  begin perform fin.approval_decide(id1, true); raise exception 'FAIL 4: decided twice'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  
  perform set_config('request.jwt.claims', json_build_object('sub', u_acc, 'role', 'authenticated')::text, true);
  /* 0339: approval_request is closed to signed-in users, so this section runs as the database (the checks inside the functions still use the claims) */
  if fin.approval_request(o1, 'payment', 'V-2', 60000, 'Pay vendor big') is not null then raise exception 'FAIL 4: approved request is not a go-ahead'; end if;
  if (select status from fin.approval where id = id1) <> 'used' then raise exception 'FAIL 4: approval not used up'; end if;
  if fin.approval_request(o1, 'payment', 'V-2', 60000, 'Pay vendor big') is null then raise exception 'FAIL 4: a used approval cannot be reused'; end if;
  -- amount grown after approval needs a new approval
  id1 := fin.approval_request(o1, 'payment', 'V-3', 60000, 'Pay vendor');
  
  perform set_config('request.jwt.claims', json_build_object('sub', up, 'role', 'authenticated')::text, true);
  /* 0339: approval_request is closed to signed-in users, so this section runs as the database (the checks inside the functions still use the claims) */
  perform fin.approval_decide(id1, true);
  
  perform set_config('request.jwt.claims', json_build_object('sub', u_acc, 'role', 'authenticated')::text, true);
  /* 0339: approval_request is closed to signed-in users, so this section runs as the database (the checks inside the functions still use the claims) */
  if fin.approval_request(o1, 'payment', 'V-3', 90000, 'Pay vendor bigger') is null then raise exception 'FAIL 4: grown amount must need a new approval'; end if;
  -- year close and period unlock need a finance head, not an approver
  id2 := fin.approval_request(o1, 'year_close', 'FY2025-26', null, 'Close year');
  
  perform set_config('request.jwt.claims', json_build_object('sub', up, 'role', 'authenticated')::text, true);
  /* 0339: approval_request is closed to signed-in users, so this section runs as the database (the checks inside the functions still use the claims) */
  begin perform fin.approval_decide(id2, true); raise exception 'FAIL 4: approver closed the year'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true);
  /* 0339: approval_request is closed to signed-in users, so this section runs as the database (the checks inside the functions still use the claims) */
  perform fin.approval_decide(id2, true);
  
  -- policy: owner sets it; accountant cannot; threshold change takes effect
  perform set_config('request.jwt.claims', json_build_object('sub', u_acc, 'role', 'authenticated')::text, true);
  /* 0339: approval_request is closed to signed-in users, so this section runs as the database (the checks inside the functions still use the claims) */
  begin perform fin.approval_policy_set(o1, 'payment', true, 1000, 'approver'); raise exception 'FAIL 4: accountant set policy';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true);
  /* 0339: approval_request is closed to signed-in users, so this section runs as the database (the checks inside the functions still use the claims) */
  perform fin.approval_policy_set(o1, 'payment', true, 1000, 'finance_head');
  perform fin.approval_policy_set(o1, 'journal', true, null, 'approver');
  if not fin.approval_needed(o1, 'payment', 1500) or fin.approval_needed(o1, 'payment', 900) then raise exception 'FAIL 4: threshold'; end if;
  if not fin.approval_needed(o1, 'journal', 1) then raise exception 'FAIL 4: journal switched on'; end if;
  perform fin.approval_policy_set(o1, 'refund', false, null, 'approver');
  if fin.approval_needed(o1, 'refund', 1) then raise exception 'FAIL 4: owner switched refunds off'; end if;
  
  perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated')::text, true);
  /* 0339: approval_request is closed to signed-in users, so this section runs as the database (the checks inside the functions still use the claims) */
  begin perform fin.approval_request(o1, 'refund', 'R-9', 1); raise exception 'FAIL 4: outsider asked'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  set local role authenticated;
  select count(*) into n from fin.approval; if n <> 0 then raise exception 'FAIL 4: outsider reads approvals'; end if;
  reset role;
  
  select count(*) into n from fin.audit_event where entity = 'approval_policy' and action in ('added', 'changed'); if n < 3 then raise exception 'FAIL 4: policy changes not logged'; end if;
  select count(*) into n from fin.audit_event where kind = 'approval' and action = 'approved'; if n < 2 then raise exception 'FAIL 4: approvals not in the trail'; end if;
end $$;
