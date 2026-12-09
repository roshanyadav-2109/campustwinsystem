-- Self-test for 0584 (Operations assets and repairs <-> Finance). Rolled-back dry run; raises on failure.
do $$
declare
  u uuid := gen_random_uuid(); uv uuid := gen_random_uuid(); cu text; cv text;
  s1 bigint; s2 bigint; a1 uuid; a2 uuid; f uuid := gen_random_uuid(); f2 uuid := gen_random_uuid();
  z1 bigint; z2 bigint; as1 bigint; as2 bigint; as3 bigint; fa bigint; cls bigint; wo bigint; wo2 bigint; l1 bigint; l2 bigint; t text; j jsonb; n int;
  pay bigint; rep bigint;
begin
  -- 0874 switched Basic auto-provisioning on; this link test is not about Basic, so it is switched off inside this rolled-back transaction
  update core.fin_basic_config set auto_provision = false where id; update core.ops_basic_config set auto_provision = false where id;
  insert into auth.users (id, email, instance_id, aud, role) values
    (u, 'own-0584@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (uv, 'view-0584@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  cu := jsonb_build_object('sub', u, 'aal', 'aal2', 'session_id', gen_random_uuid(), 'amr', jsonb_build_array(jsonb_build_object('method', 'totp')))::text;
  cv := jsonb_build_object('sub', uv, 'aal', 'aal2', 'session_id', gen_random_uuid(), 'amr', jsonb_build_array(jsonb_build_object('method', 'totp')))::text;
  insert into public.school (name, slug, is_sample) values ('Sample - QA 0584 One', 'sample-qa-0584-one', true) returning id into s1;
  insert into public.school (name, slug, is_sample) values ('Sample - QA 0584 Two', 'sample-qa-0584-two', true) returning id into s2;
  a1 := core.account_of_school(s1); a2 := core.account_of_school(s2);
  insert into core.subscription (org_id, product_code, status)
  select s.org_id, 'campustwin', 'active' from public.school s where s.id in (s1, s2)
     and not exists (select 1 from core.subscription x where x.org_id = s.org_id and x.product_code = 'campustwin' and core.sub_live(x.status));
  insert into core.organisation (id, name, account_id) values (f, 'QA 0584 Books', a1), (f2, 'QA 0584 Books Two', a2);
  insert into core.subscription (org_id, product_code, status) values (f, 'finance', 'active'), (f2, 'finance', 'active');
  insert into core.membership (org_id, user_id, role, status) values (f, u, 'owner', 'active'), (f2, u, 'owner', 'active');
  insert into fin.role_grant (org_id, user_id, role) values (f, uv, 'viewer');
  perform set_config('request.jwt.claims', cu, true); perform fin.setup(f, '29', null); perform fin.setup(f2, '29', null);
  perform fin.assets_setup(f);
  perform set_config('request.jwt.claims', '', true);
  select id into cls from fin.asset_class where org_id = f order by id limit 1;
  if cls is null then raise exception 'FAIL: no asset class after assets_setup'; end if;
  insert into fin.asset (org_id, tag, name, class_id, cost, in_use_from, serial_no) values (f, 'FIN-7', 'Projector', cls, 50000, current_date - 100, 'SN-777') returning id into fa;
  select payable_account into pay from fin.settings where org_id = f;
  select id into rep from fin.account where org_id = f and code = '5220';

  insert into ops.ops_unit (school_id, kind, name) values (s1, 'asset_store', 'QA Asset Store') returning id into z1;
  insert into ops.ops_unit (school_id, kind, name) values (s2, 'asset_store', 'QA Asset Store Two') returning id into z2;
  -- link off: Operations works alone
  insert into ops.asset (school_id, unit_id, code, name, purchase_value) values (s1, z1, 'OPS-0', 'QA Old Chair', 900) returning id into as3;
  if exists (select 1 from core.link_event where account_id = a1) then raise exception 'FAIL: events with the link off'; end if;

  insert into core.link_setting (account_id, link_key, enabled) values (a1, 'ops_finance_assets', true);
  insert into ops.asset (school_id, unit_id, code, name, purchase_value, serial_no) values (s1, z1, 'OPS-1', 'QA Laptop', 60000, 'LP-1') returning id into as1;
  insert into ops.asset (school_id, unit_id, code, name, serial_no) values (s1, z1, 'OPS-2', 'QA Projector', 'SN-777') returning id into as2;
  insert into ops.asset (school_id, unit_id, code, name, purchase_value) values (s2, z2, 'OPS-9', 'QA Other', 10);
  if exists (select 1 from core.link_event where account_id = a2) then raise exception 'FAIL: account 2 emitted'; end if;
  perform core.link_dispatch(200);
  select id into l1 from core.link_fin_asset where org_id = f and ops_asset_id = as1;
  select id into l2 from core.link_fin_asset where org_id = f and ops_asset_id = as2;
  if (select status || '/' || proposed_cost from core.link_fin_asset where id = l1) <> 'proposed/60000.00' then raise exception 'FAIL: proposal'; end if;
  if (select status || '/' || fin_asset_id from core.link_fin_asset where id = l2) <> 'linked/' || fa then raise exception 'FAIL: matched by serial number'; end if;

  -- the asset draft: a viewer cannot add it; an accountant (here the owner) can, through Finance's own asset rules
  perform set_config('request.jwt.claims', cv, true);
  if fin.link_asset_accept(f, l1, cls, 'FIN-8', 60000, current_date) is null then raise exception 'FAIL: viewer added an asset'; end if;
  j := fin.link_assets(f);
  if jsonb_array_length(j) <> 2 or (j -> 0 -> 'ops' ->> 'location') <> 'QA Asset Store' then raise exception 'FAIL: asset list %', j; end if;
  perform set_config('request.jwt.claims', cu, true);
  if fin.link_asset_accept(f, l1, cls, 'FIN-7', 60000, current_date) is null then raise exception 'FAIL: duplicate tag accepted'; end if;
  t := fin.link_asset_accept(f, l1, cls, 'FIN-8', 60000, current_date);
  if t is not null then raise exception 'FAIL: accept %', t; end if;
  if (select l.status || '/' || a.name || '/' || a.cost from core.link_fin_asset l join fin.asset a on a.id = l.fin_asset_id where l.id = l1) <> 'linked/QA Laptop/60000.00' then
    raise exception 'FAIL: accepted asset';
  end if;
  if fin.link_asset_accept(f, l1, cls, 'FIN-9', 1, current_date) is null then raise exception 'FAIL: accepted twice'; end if;
  if not exists (select 1 from fin.audit_event where org_id = f and entity = 'asset') then raise exception 'FAIL: asset not audited'; end if;
  perform set_config('request.jwt.claims', '', true);

  -- a repair by a vendor: expense, payable to the vendor; a cost change re-posts; reopening reverses
  insert into ops.work_order (school_id, unit_id, asset_id, title, status, vendor) values (s1, z1, as1, 'QA keyboard', 'in_progress', 'QA Fixers') returning id into wo;
  update ops.work_order set status = 'done', finished_at = now(), vendor_cost = 1200, labour_cost = 300 where id = wo;
  perform core.link_dispatch(200);
  if (select coalesce(sum(g.debit), 0) from fin.gl_entry g join fin.voucher x on x.id = g.voucher_id
       where x.org_id = f and x.source_ref like 'ops_finance_assets:work_order:' || wo || ':%' and g.account_id = rep) <> 1200 then
    raise exception 'FAIL: repair expense (labour is skipped by default) %', (select string_agg(kind || ' ' || coalesce(last_error, ''), ' | ') from core.link_event where account_id = a1 and status <> 'done');
  end if;
  if (select name from fin.party p join fin.gl_entry g on g.party_id = p.id join fin.voucher x on x.id = g.voucher_id
       where x.org_id = f and x.source_ref like 'ops_finance_assets:work_order:' || wo || ':%' and g.account_id = pay limit 1) <> 'QA Fixers' then raise exception 'FAIL: vendor'; end if;
  if (select narration from fin.voucher where org_id = f and source_ref like 'ops_finance_assets:work_order:' || wo || ':%' limit 1) not like '%QA Laptop%' then raise exception 'FAIL: narration'; end if;
  update ops.work_order set vendor_cost = 1500 where id = wo;
  perform core.link_dispatch(200);
  if (select coalesce(sum(g.debit - g.credit), 0) from fin.gl_entry g join fin.voucher x on x.id = g.voucher_id
       where x.org_id = f and x.source_ref like 'ops_finance_assets:work_order:' || wo || ':%' and g.account_id = rep) <> 1500 then raise exception 'FAIL: changed cost'; end if;
  update ops.work_order set status = 'in_progress' where id = wo;
  perform core.link_dispatch(200);
  if (select coalesce(sum(g.debit - g.credit), 0) from fin.gl_entry g join fin.voucher x on x.id = g.voucher_id
       where x.org_id = f and x.source_ref like 'ops_finance_assets:work_order:' || wo || ':%' and g.account_id = rep) <> 0 then raise exception 'FAIL: reopen not reversed'; end if;
  -- labour "post" with no ledger mapped: a clear reason
  update core.link_setting set settings = '{"labour": "post"}' where account_id = a1 and link_key = 'ops_finance_assets';
  insert into ops.work_order (school_id, unit_id, title, status) values (s1, z1, 'QA fan', 'in_progress') returning id into wo2;
  update ops.work_order set status = 'done', finished_at = now(), labour_cost = 200 where id = wo2;
  perform core.link_dispatch(200);
  if (select last_error from core.link_event where account_id = a1 and kind = 'workorder.done' and payload ->> 'wo_id' = wo2::text) not like '%In-house repair labour%' then
    raise exception 'FAIL: labour reason';
  end if;

  -- idempotent
  select count(*) into n from core.link_fin_asset where org_id = f;
  perform core.emit_link_event_school(s1, 'ops', 'asset.added', jsonb_build_object('asset_id', as1), 'asset.added:' || as1 || ':again');
  perform core.link_dispatch(200);
  if (select count(*) from core.link_fin_asset where org_id = f) <> n then raise exception 'FAIL: proposed twice'; end if;

  -- Operations sees Finance's part
  if pg_get_functiondef('public.ops_asset_finance(bigint)'::regprocedure) not like '%link_on_school%' then raise exception 'FAIL: ops view'; end if;

  -- locked period: refused with the reason, nothing written
  update fin.settings set books_locked_until = current_date + 1 where org_id = f;   -- IST may already be tomorrow
  insert into ops.work_order (school_id, unit_id, title, status, vendor) values (s1, z1, 'QA lock', 'in_progress', 'QA Fixers') returning id into wo;
  update ops.work_order set status = 'done', finished_at = now(), vendor_cost = 10 where id = wo;
  perform core.link_dispatch(200);
  if (select last_error from core.link_event where account_id = a1 and kind = 'workorder.done' and payload ->> 'wo_id' = wo::text and last_error like '%locked up to%') is null then raise exception 'FAIL: locked period'; end if;
  if exists (select 1 from core.link_fin_voucher where org_id = f and source_kind = 'work_order' and source_id = wo::text) then raise exception 'FAIL: wrote into a locked period'; end if;
  update fin.settings set books_locked_until = null where org_id = f;
  -- isolation and link off
  if exists (select 1 from core.link_fin_asset where org_id = f2) or exists (select 1 from fin.voucher where org_id = f2) then raise exception 'FAIL: other books touched'; end if;
  update core.link_setting set enabled = false where account_id = a1 and link_key = 'ops_finance_assets';
  select count(*) into n from core.link_event where account_id = a1;
  insert into ops.asset (school_id, unit_id, code, name, purchase_value) values (s1, z1, 'OPS-3', 'QA Desk', 100);
  if (select count(*) from core.link_event where account_id = a1) <> n then raise exception 'FAIL: emitted with the link off'; end if;
  raise notice 'test-0584 OK';
end $$;
