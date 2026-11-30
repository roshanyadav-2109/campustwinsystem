-- demo extension smoke test (rolled back)
do $$
declare u uuid := gen_random_uuid(); o uuid := gen_random_uuid(); n int;
begin
  insert into auth.users (id, email, instance_id, aud, role) values (u, 'own-0335b@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  insert into core.organisation (id, name) values (o, 'Sample - 0335b');
  insert into core.subscription (org_id, product_code, status) values (o, 'finance', 'active');
  insert into core.membership (org_id, user_id, role, status) values (o, u, 'owner', 'active');
  perform fin._demo_as(u);
  perform fin.setup(o, '29', null);
  perform fin._demo_as(null);
  perform fin.demo_extend_assets(o, jsonb_build_object('owner', u));
  select count(*) into n from fin.asset where org_id = o;
  if n <> 2 then raise exception 'assets %', n; end if;
  if not exists (select 1 from fin.asset_run where org_id = o and status = 'posted') then raise exception 'no dep run'; end if;
end $$;
