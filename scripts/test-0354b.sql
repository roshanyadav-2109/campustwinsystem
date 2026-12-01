-- Self-test for 0354b: the demo content builds on a throwaway organisation; the ICC case is hidden from admins.
do $$
declare o uuid := gen_random_uuid(); u jsonb; ids uuid[] := array[gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid()]; n int;
begin
  insert into auth.users (id, email, aud, role) select x, 'qa-demo-d-' || i || '@example.com', 'authenticated', 'authenticated' from unnest(ids) with ordinality t(x, i);
  insert into core.organisation (id, name) values (o, 'Sample — desk D demo');
  insert into core.subscription (org_id, product_code, status) values (o, 'desk', 'active');
  insert into core.membership (org_id, user_id, role, status) values (o, ids[1], 'owner', 'active');
  insert into desk.role_grant (org_id, user_id, role) values (o, ids[2], 'desk_admin'), (o, ids[3], 'agent'), (o, ids[4], 'committee_member'), (o, ids[5], 'ombudsperson');
  insert into desk.settings (org_id, display_name) values (o, 'Sample');
  u := jsonb_build_object('owner', ids[1], 'admin', ids[2], 'agent', ids[3], 'committee', ids[4], 'ombudsperson', ids[5]);
  update auth.users set email = 'chair-' || id || '@example.test' where id = ids[4];
  perform desk.demo_extend_d(o, u);
  if not exists (select 1 from desk.mail_outbox where org_id = o and template_key = 'committee_notice' and status = 'not_sent') then raise exception 'FAIL: no committee notice recorded'; end if;
  if exists (select 1 from desk.mail_outbox m join desk.ticket t on t.id = m.ticket_id where m.org_id = o and t.confidential and m.payload <> '{}'::jsonb) then raise exception 'FAIL: confidential notice carries content'; end if;
  if (select count(*) from desk.ticket where org_id = o and workflow_id is not null) <> 4 then raise exception 'FAIL: cases'; end if;
  if (select count(*) from desk.ticket_stage where org_id = o and step_key = 'ombudsperson_appeal' and completed_at is null) <> 1 then raise exception 'FAIL: appeal'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', ids[5], 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from desk.ticket where org_id = o; if n <> 1 then raise exception 'FAIL: ombudsperson sees % (want only the appealed case)', n; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ids[2], 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from desk.ticket where org_id = o and confidential; if n <> 0 then raise exception 'FAIL: admin sees ICC'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ids[4], 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from desk.ticket where org_id = o; if n <> 4 then raise exception 'FAIL: committee sees %', n; end if;
  reset role;
end $$;
