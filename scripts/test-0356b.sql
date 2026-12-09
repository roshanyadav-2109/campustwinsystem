-- Self-test for 0356b (run after 0356 is in the database):
--   python scripts/dry-run.py supabase/migrations/0356b_desk_e_review_fixes.sql scripts/test-0356.sql scripts/test-0356b.sql   (rolled back)
create temp table t356b (k text primary key, v text);
create function pg_temp.gb(kk text) returns text language sql as $$ select v from t356b where k = kk $$;
-- pg_temp.as_user and pg_temp.api as in scripts/test-0356.sql, made here too so this test also runs on its own (the suite runs each file alone)
create or replace function pg_temp.as_user(u uuid) returns void language sql as
$$ select set_config('request.jwt.claims', jsonb_build_object('sub', u, 'aal', 'aal2', 'session_id', gen_random_uuid(), 'amr', jsonb_build_array(jsonb_build_object('method', 'totp')))::text, true) $$;
create or replace function pg_temp.api(tok text, m text, path text[], q jsonb default '{}', body jsonb default null, idem text default null, ip text default '1.2.3.4') returns jsonb
language sql as $$ select desk.api_call(tok, ip, m, path, q, body, idem) $$;

do $$
declare u uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); o uuid := gen_random_uuid(); tf bigint; tc bigint; k jsonb; w jsonb;
begin
  insert into auth.users (id, email, instance_id, aud, role) values
    (u, 'own-0356b@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (ua, 'agent-0356b@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  insert into core.organisation (id, name) values (o, 'Sample - 0356b');
  insert into core.subscription (org_id, product_code, status) values (o, 'desk', 'active');
  insert into core.membership (org_id, user_id, role, status) values (o, u, 'owner', 'active');
  insert into desk.role_grant (org_id, user_id, role) values (o, ua, 'agent');
  perform pg_temp.as_user(u);
  perform desk.setup(o);
  insert into desk.ticket_type (org_id, name, kind) values (o, 'Fee query', 'request') returning id into tf;
  insert into desk.ticket_type (org_id, name, kind, confidential) values (o, 'Sensitive case', 'grievance', true) returning id into tc;
  k := desk.api_key_create(o, 'Reader', array['tickets:read', 'requesters:read'], null, null, 300);
  w := desk.webhook_endpoint_add(o, 'https://hooks.example.com/b', array['ticket.breached', 'ticket.created'], null);
  insert into t356b values ('o', o::text), ('u', u::text), ('ua', ua::text), ('tf', tf::text), ('tc', tc::text), ('tok', k ->> 'key');
end $$;

do $$
declare
  o uuid := pg_temp.gb('o')::uuid; u uuid := pg_temp.gb('u')::uuid; ua uuid := pg_temp.gb('ua')::uuid; tf bigint := pg_temp.gb('tf')::bigint; tc bigint := pg_temp.gb('tc')::bigint; tok text := pg_temp.gb('tok');
  idn bigint; idc bigint; idi bigint; r jsonb; n int; b bigint; sm jsonb; res jsonb; a bigint;
begin
  idn := (desk.create_ticket(o, jsonb_build_object('source', 'web', 'subject', 'Normal one', 'description', 'text', 'type_id', tf, 'requester', jsonb_build_object('name', 'Nora'))) ->> 'id')::bigint;
  idc := (desk.create_ticket(o, jsonb_build_object('source', 'agent', 'subject', 'SECRET', 'description', 'SECRET', 'type_id', tc, 'requester', jsonb_build_object('name', 'Hid Den'))) ->> 'id')::bigint;

  -- ---------------------------------------------------------------- API: a confidential case is hollow, and filters do not reveal its movement
  r := pg_temp.api(tok, 'GET', array['tickets']);
  assert (select x ->> 'status' is null and x ->> 'created_at' is null and x ->> 'updated_at' is null and (x ->> 'confidential')::boolean and x ->> 'ref' is not null and x ->> 'type' = 'Sensitive case'
            from jsonb_array_elements(r #> '{body,data}') x where (x ->> 'id')::bigint = idc), 'list: confidential row has id, ref, type only';
  assert (select x ->> 'status' = 'open' and x ->> 'created_at' is not null from jsonb_array_elements(r #> '{body,data}') x where (x ->> 'id')::bigint = idn), 'ordinary row unchanged';
  r := pg_temp.api(tok, 'GET', array['tickets', idc::text]);
  assert r #>> '{body,data,status}' is null and r #>> '{body,data,created_at}' is null and r #>> '{body,data,closed_at}' is null and r #>> '{body,data,type}' = 'Sensitive case', 'detail: confidential is hollow';
  r := pg_temp.api(tok, 'GET', array['tickets'], '{"status":"open"}');
  assert jsonb_array_length(r #> '{body,data}') = 1 and (r #>> '{body,data,0,id}')::bigint = idn, 'a status filter leaves confidential cases out';
  r := pg_temp.api(tok, 'GET', array['tickets'], jsonb_build_object('updated_since', (now() - interval '1 day')::text));
  assert jsonb_array_length(r #> '{body,data}') = 1, 'an updated_since filter leaves confidential cases out';

  -- ---------------------------------------------------------------- no breach webhooks for imported tickets
  idi := (desk.import_ticket(o, 'oldsys', 'X-1', jsonb_build_object('subject', 'Imported', 'description', 'text', 'requester', jsonb_build_object('name', 'Imp'))) ->> 'ticket_id')::bigint;
  perform set_config('request.jwt.claims', '', true);
  update desk.ticket set respond_breached_at = now() where id in (idi, idn);
  perform pg_temp.as_user(u);
  assert exists (select 1 from desk.webhook_delivery where org_id = o and event = 'ticket.breached' and payload #>> '{data,ticket,id}' = idn::text), 'ordinary ticket still breaches';
  assert not exists (select 1 from desk.webhook_delivery where org_id = o and event = 'ticket.breached' and payload #>> '{data,ticket,id}' = idi::text), 'imported ticket: no breach event';

  -- ---------------------------------------------------------------- import_commit: stops by itself and says what is left
  b := desk.import_stage(o, 'bulk', 'big.csv', (select jsonb_agg(jsonb_build_object('source_ref', 'B-' || g, 'subject', 'Bulk ' || g)) from generate_series(1, 150) g), null);
  res := desk.import_commit(b, 200);
  assert (res ->> 'done')::int + (res ->> 'remaining')::int = 150 and (res ->> 'done')::int >= 1, 'commit accounts for every row: ' || res::text;
  while (res ->> 'remaining')::int > 0 loop res := desk.import_commit(b, 200); end loop;
  assert (select count(*) from desk.ticket where org_id = o and source_product = 'bulk') = 150, 'all 150 created';
  assert (select status from desk.import_batch where id = b) = 'done', 'batch done';

  -- ---------------------------------------------------------------- export: ticket_link and every ticket column
  assert (select 'a_id' = any (ticket_cols) and 'b_id' = any (ticket_cols) from desk._export_names(o) where name = 'ticket_link'), 'ticket_link: both ends are checked';
  assert (select 'ticket_id' = any (ticket_cols) from desk._export_names(o) where name = 'message'), 'message: ticket_id';
  assert (select cardinality(ticket_cols) = 0 from desk._export_names(o) where name = 'ticket'), 'ticket: own filter';
  insert into desk.ticket_link (org_id, a_id, b_id, kind) values (o, idn, idc, 'related');
  assert (select rows from desk.export_begin(o) where name = 'ticket_link') = 0, 'a link to a confidential case is not exported';
  assert jsonb_array_length(desk.export_table(o, 'ticket_link', 0, 100) -> 'rows') = 0, 'nor its rows';
  insert into desk.ticket_link (org_id, a_id, b_id, kind) values (o, idn, idi, 'related');
  assert jsonb_array_length(desk.export_table(o, 'ticket_link', 0, 100) -> 'rows') = 1, 'an ordinary link is';
  assert not (desk.export_table(o, 'ticket', 0, 5000)::text like '%SECRET%'), 'still no confidential ticket';

  -- ---------------------------------------------------------------- demo content
  perform desk.demo_extend_e(o, jsonb_build_object('owner', u, 'agent', ua));
  assert (select count(*) from desk.article where org_id = o) = 6, 'six demo articles';
  assert (select count(*) from desk.article where org_id = o and audience = 'agents') = 1 and (select count(*) from desk.article where org_id = o and audience = 'requesters') = 1, 'one for agents, one for requesters';
  assert exists (select 1 from desk.kb_editor where org_id = o and user_id = ua), 'the demo agent may edit articles';
  assert (select sum(views) from desk.article_stat where org_id = o) > 1000, 'demo counters';
  assert jsonb_array_length(desk.kb_list((select public_code from desk.settings where org_id = o), null, null, 50) -> 'articles') = 4, 'public page lists the 4 public ones';
  raise notice '0356b ok';
end $$;
