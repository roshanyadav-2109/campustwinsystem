-- Self-test for 0585 (the combo demo survives the nightly Finance demo rebuild). Rolled-back dry run; raises on failure.
-- The demo site row is moved to a test organisation for the length of the transaction.
do $$
declare
  s1 bigint; a1 uuid; f uuid := gen_random_uuid(); g uuid := gen_random_uuid(); ev bigint; ev2 bigint; old_demo uuid;
begin
  -- 0874 switched Basic auto-provisioning on; this link test is not about Basic, so it is switched off inside this rolled-back transaction
  update core.fin_basic_config set auto_provision = false where id; update core.ops_basic_config set auto_provision = false where id;
  select org_id into old_demo from fin.demo_site limit 1;
  insert into public.school (name, slug, is_sample) values ('Sample - QA 0585', 'sample-qa-0585', true) returning id into s1;
  a1 := core.account_of_school(s1);
  insert into core.subscription (org_id, product_code, status)
  select s.org_id, 'campustwin', 'active' from public.school s where s.id = s1
     and not exists (select 1 from core.subscription x where x.org_id = s.org_id and x.product_code = 'campustwin' and core.sub_live(x.status));
  insert into core.organisation (id, name, account_id) values (f, 'QA 0585 Demo Books', a1);
  insert into core.organisation (id, name) values (g, 'QA 0585 Plain Books');
  insert into core.subscription (org_id, product_code, status) values (f, 'finance', 'active'), (g, 'finance', 'active');
  update fin.demo_site set org_id = f where org_id = old_demo;
  if not found then insert into fin.demo_site (org_id) values (f); end if;

  -- link off: nothing happens
  perform fin.demo_extend_zlink(f, '{}');
  if exists (select 1 from core.link_fin_route where account_id = a1) then raise exception 'FAIL: routes with the link off'; end if;

  insert into core.link_setting (account_id, link_key, enabled) values (a1, 'ops_finance_purchases', true);
  ev := core.emit_link_event_school(s1, 'ops', 'library.fine_paid', '{"issue_id": -1}', 'library.fine_paid:qa-0585');
  perform core.link_dispatch(200);
  if (select status from core.link_event where id = ev) <> 'done' then raise exception 'FAIL: event not done first'; end if;
  -- an old event (over 120 days since 0587; 30 before) is left alone
  ev2 := core.emit_link_event_school(s1, 'ops', 'library.fine_paid', '{"issue_id": -2}', 'library.fine_paid:qa-0585-old');
  perform core.link_dispatch(200);
  update core.link_event set created_at = now() - interval '130 days' where id = ev2;

  perform fin.demo_extend_zlink(f, '{}');
  if (select org_id from core.link_fin_route where account_id = a1 and source_ref = 'school:' || s1) is distinct from f then raise exception 'FAIL: route to the demo books'; end if;
  if (select status from core.link_event where id = ev) <> 'pending' then raise exception 'FAIL: recent event not replayed'; end if;
  if (select status from core.link_event where id = ev2) <> 'done' then raise exception 'FAIL: old event replayed'; end if;
  perform core.link_dispatch(200);
  if (select status from core.link_event where id = ev) <> 'done' then raise exception 'FAIL: replay not delivered'; end if;

  -- not a demo: nothing happens
  perform fin.demo_extend_zlink(g, '{}');
  if exists (select 1 from core.link_fin_route where org_id = g) then raise exception 'FAIL: acted on non-demo books'; end if;
  raise notice 'test-0585 OK';
end $$;
