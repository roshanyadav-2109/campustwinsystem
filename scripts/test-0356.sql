-- Self-test for 0356: python scripts/dry-run.py supabase/migrations/0356_desk_open_api_import.sql scripts/test-0356.sql   (rolled back)
-- (needs 0349 and 0351 in the database)
create temp table t356 (k text primary key, v text);
create function pg_temp.g(kk text) returns text language sql as $$ select v from t356 where k = kk $$;
create function pg_temp.as_user(u uuid) returns void language sql as
$$ select set_config('request.jwt.claims', jsonb_build_object('sub', u, 'aal', 'aal2', 'session_id', gen_random_uuid(), 'amr', jsonb_build_array(jsonb_build_object('method', 'totp')))::text, true) $$;
create function pg_temp.api(tok text, m text, path text[], q jsonb default '{}', body jsonb default null, idem text default null, ip text default '1.2.3.4') returns jsonb
language sql as $$ select desk.api_call(tok, ip, m, path, q, body, idem) $$;
create function pg_temp.denied(q text) returns boolean language plpgsql as $$ begin execute q; return false; exception when others then return true; end $$;

do $$
declare u uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); o uuid := gen_random_uuid(); o2 uuid := gen_random_uuid(); tf bigint; tc bigint; th bigint; tw bigint;
begin
  insert into auth.users (id, email, instance_id, aud, role) values
    (u, 'own-0356@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (ua, 'agent-0356@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  insert into core.organisation (id, name) values (o, 'Sample - 0356'), (o2, 'Sample - 0356 other');
  insert into core.subscription (org_id, product_code, status) values (o, 'desk', 'active'), (o2, 'desk', 'active');
  insert into core.membership (org_id, user_id, role, status) values (o, u, 'owner', 'active');
  insert into desk.role_grant (org_id, user_id, role) values (o, ua, 'agent');
  perform pg_temp.as_user(u);
  perform desk.setup(o);
  insert into desk.ticket_type (org_id, name, kind) values (o, 'Fee query', 'request') returning id into tf;
  insert into desk.ticket_type (org_id, name, kind, confidential) values (o, 'Sensitive case', 'grievance', true) returning id into tc;
  insert into desk.ticket_type (org_id, name, kind, public) values (o, 'Internal only', 'request', false) returning id into th;
  insert into t356 values ('o', o::text), ('o2', o2::text), ('u', u::text), ('ua', ua::text), ('tf', tf::text), ('tc', tc::text), ('th', th::text);
end $$;

do $$
declare
  o uuid := pg_temp.g('o')::uuid; o2 uuid := pg_temp.g('o2')::uuid; u uuid := pg_temp.g('u')::uuid; ua uuid := pg_temp.g('ua')::uuid;
  tf bigint := pg_temp.g('tf')::bigint; tc bigint := pg_temp.g('tc')::bigint; th bigint := pg_temp.g('th')::bigint;
  k1 jsonb; k2 jsonb; k3 jsonb; k4 jsonb; t1 text; t2 text; t3 text; t4 text; r jsonb; r2 jsonb; n int; id1 bigint; idc bigint; ida bigint; code text; w jsonb; ep bigint;
  b bigint; sm jsonb; cur text; tok_other text; k5 jsonb;
begin
  -- ---------------------------------------------------------------- keys: who, shape, hashing
  perform pg_temp.as_user(ua);
  assert pg_temp.denied(format('select desk.api_key_create(%L, ''x'', array[''tickets:read''], null, null, 300)', o)), 'an agent cannot make keys';
  perform pg_temp.as_user(u);
  k1 := desk.api_key_create(o, 'Reader', array['tickets:read'], null, null, 300);
  k2 := desk.api_key_create(o, 'Writer', array['tickets:read', 'tickets:write', 'requesters:read', 'articles:read'], null, null, 300);
  k3 := desk.api_key_create(o, 'Limited', array['tickets:read'], array['203.0.113.0/24'], now() + interval '30 days', 10);
  k4 := desk.api_key_create(o, 'To revoke', array['tickets:read'], null, null, 300);
  t1 := k1 ->> 'key'; t2 := k2 ->> 'key'; t3 := k3 ->> 'key'; t4 := k4 ->> 'key';
  assert t1 ~ '^edk_[0-9a-f]{48}$', 'key shape';
  assert not exists (select 1 from desk.api_key where key_hash = t1 or key_hint = t1), 'the key is never stored as given';
  assert pg_temp.denied(format('select desk.api_key_create(%L, ''Bad'', array[''nope:read''], null, null, 300)', o)), 'unknown access refused';
  assert pg_temp.denied(format('select desk.api_key_create(%L, ''Bad'', array[''tickets:read''], array[''not an ip''], null, 300)', o)), 'bad address refused';
  assert pg_temp.denied(format('select desk.api_key_create(%L, ''Bad'', array[''tickets:read''], null, now() - interval ''1 day'', 300)', o)), 'past expiry refused';
  assert exists (select 1 from desk.audit_event where org_id = o and action = 'api_key_created'), 'key creation is in the trail';
  assert not exists (select 1 from desk.audit_event where org_id = o and (new_data::text like '%' || substr(t1, 5, 20) || '%')), 'the trail never holds the key';

  -- ---------------------------------------------------------------- the call: auth, scope, ip, revoke, rate limit
  r := pg_temp.api(null, 'GET', array['whoami']);
  assert (r ->> 'status')::int = 401, 'no key is 401';
  assert (pg_temp.api('edk_' || repeat('0', 48), 'GET', array['whoami']) ->> 'status')::int = 401, 'wrong key is 401';
  r := pg_temp.api(t1, 'GET', array['whoami']);
  assert (r ->> 'status')::int = 200 and r #>> '{body,organisation}' = 'Sample - 0356', 'whoami works';
  assert (pg_temp.api(t1, 'GET', array['nothing']) ->> 'status')::int = 404, 'unknown endpoint is 404';
  assert (pg_temp.api(t1, 'GET', array['tickets', '1', 'x']) ->> 'status')::int = 404, 'too long a path is 404';
  r := pg_temp.api(t1, 'POST', array['tickets'], '{}', '{"subject":"x"}');
  assert (r ->> 'status')::int = 403 and r #>> '{body,error,code}' = 'missing_scope', 'read key cannot write';
  assert (pg_temp.api(t1, 'GET', array['articles']) ->> 'status')::int = 403, 'articles need their own access';
  assert (pg_temp.api(t3, 'GET', array['whoami'], '{}', null, null, '198.51.100.7') ->> 'status')::int = 403, 'address not allowed';
  assert (pg_temp.api(t3, 'GET', array['whoami'], '{}', null, null, '203.0.113.9') ->> 'status')::int = 200, 'allowed address';
  perform desk.api_key_revoke(o, (select id from desk.api_key where org_id = o and name = 'To revoke'));
  assert (pg_temp.api(t4, 'GET', array['whoami']) ->> 'status')::int = 401, 'revoked key stops at once';
  for n in 1..9 loop perform pg_temp.api(t3, 'GET', array['whoami'], '{}', null, null, '203.0.113.9'); end loop;
  assert (pg_temp.api(t3, 'GET', array['whoami'], '{}', null, null, '203.0.113.9') ->> 'status')::int = 429, 'rate limit gives 429';
  assert (select total from desk.api_key_use u join desk.api_key k on k.id = u.key_id where k.name = 'Reader') >= 1, 'use is counted';
  assert not exists (select 1 from desk.audit_event where org_id = o and entity = 'api_key_use'), 'counting is not in the trail';
  assert exists (select 1 from desk.audit_event where org_id = o and actor_name = 'API key: Reader' and action = 'api_read'), 'each call is in the trail';

  -- ---------------------------------------------------------------- create a ticket
  r := pg_temp.api(t2, 'POST', array['tickets'], '{}', jsonb_build_object('subject', 'Fee receipt missing', 'description', 'Paid on 1 Dec, no receipt.', 'type_id', tf,
        'requester_name', 'Asha K', 'requester_email', 'asha@example.in', 'external_ref', 'crm-1', 'source_product', 'crm', 'requester', jsonb_build_object('verified', true, 'person_ref', 'S-100', 'kind', 'student')), 'idem-1');
  assert (r ->> 'status')::int = 201, 'ticket created: ' || r::text;
  id1 := (r #>> '{body,data,id}')::bigint;
  assert (r #>> '{body,data,public_token}') ~ '^[0-9a-f-]{36}$' and (r #>> '{body,data,ref}') is not null, 'ref and token returned';
  assert (select source = 'api' and source_product = 'crm' and source_ref = 'crm-1' and not requester_verified and type_id = tf and requester_person_ref = 'S-100' from desk.ticket where id = id1), 'api ticket: source, no self-verification';
  r2 := pg_temp.api(t2, 'POST', array['tickets'], '{}', jsonb_build_object('subject', 'Fee receipt missing', 'description', 'Paid on 1 Dec, no receipt.', 'type_id', tf,
        'requester_name', 'Asha K', 'requester_email', 'asha@example.in', 'external_ref', 'crm-1', 'source_product', 'crm', 'requester', jsonb_build_object('verified', true, 'person_ref', 'S-100', 'kind', 'student')), 'idem-1');
  assert (r2 ->> 'status')::int = 201 and (r2 ->> 'replay')::boolean, 'same Idempotency-Key replays the first answer';
  r2 := pg_temp.api(t2, 'POST', array['tickets'], '{}', jsonb_build_object('subject', 'Other', 'description', 'x', 'requester_name', 'Q'), 'idem-1');
  assert (r2 ->> 'status')::int = 422 and r2 #>> '{body,error,code}' = 'idempotency_conflict', 'same key, different body refused';
  r2 := pg_temp.api(t2, 'POST', array['tickets'], '{}', jsonb_build_object('subject', 'Again', 'description', 'x', 'requester_name', 'Q', 'external_ref', 'crm-1', 'source_product', 'crm'));
  assert (r2 ->> 'status')::int = 409 and (r2 #>> '{body,data,id}')::bigint = id1, 'same external_ref answers 409 with the first ticket';
  assert (select count(*) from desk.ticket where org_id = o) = 1, 'no duplicate ticket';
  assert (pg_temp.api(t2, 'POST', array['tickets'], '{}', jsonb_build_object('subject', 'S', 'description', 'x', 'requester_name', 'Q', 'type_id', tc)) #>> '{body,error,code}') = 'bad_type', 'confidential type refused';
  assert (pg_temp.api(t2, 'POST', array['tickets'], '{}', jsonb_build_object('subject', 'S', 'description', 'x', 'requester_name', 'Q', 'type_id', th)) #>> '{body,error,code}') = 'bad_type', 'non-public type refused';
  assert (pg_temp.api(t2, 'POST', array['tickets'], '{}', jsonb_build_object('subject', '', 'description', 'x', 'requester_name', 'Q')) #>> '{body,error,code}') = 'bad_subject', 'empty subject refused';
  assert (pg_temp.api(t2, 'POST', array['tickets'], '{}', jsonb_build_object('subject', 'S', 'description', 'x')) #>> '{body,error,code}') = 'bad_requester', 'name needed';
  assert (pg_temp.api(t2, 'POST', array['tickets'], '{}', jsonb_build_object('subject', 'S', 'description', 'x', 'requester_name', 'Q', 'requester_email', 'nope')) ->> 'status')::int = 422, 'bad email refused';
  assert (pg_temp.api(t2, 'POST', array['tickets'], '{}', jsonb_build_object('subject', 'S', 'description', 'x', 'requester_name', 'Q', 'priority', 'asap')) #>> '{body,error,code}') = 'bad_priority', 'priority checked';
  assert (pg_temp.api(t2, 'POST', array['tickets'], '{}', '[1]') #>> '{body,error,code}') = 'bad_body', 'body must be an object';
  update core.subscription set status = 'past_due' where org_id = o and product_code = 'desk';
  assert (pg_temp.api(t2, 'POST', array['tickets'], '{}', jsonb_build_object('subject', 'S', 'description', 'x', 'requester_name', 'Q')) ->> 'status')::int = 402, 'read-only desk refuses writes';
  assert (pg_temp.api(t2, 'GET', array['tickets']) ->> 'status')::int = 200, 'read-only desk still reads ' || pg_temp.api(t2, 'GET', array['tickets'])::text;
  update core.subscription set status = 'active' where org_id = o and product_code = 'desk';

  -- ---------------------------------------------------------------- read tickets: confidential rows are hollow, internal notes never leave
  idc := (desk.create_ticket(o, jsonb_build_object('source', 'agent', 'subject', 'SECRET SUBJECT', 'description', 'SECRET TEXT', 'type_id', tc, 'requester', jsonb_build_object('name', 'Hidden Person', 'email', 'hid@example.in')))) ->> 'id';
  ida := (desk.create_ticket(o, jsonb_build_object('source', 'web', 'subject', 'Anon one', 'description', 'text', 'type_id', tf, 'anonymous', false, 'requester', jsonb_build_object('name', 'Named', 'email', 'n@example.in')))) ->> 'id';
  insert into desk.message (org_id, ticket_id, author_kind, author_name, body, internal) values (o, id1, 'agent', 'Agent', 'INTERNAL NOTE TEXT', true), (o, id1, 'agent', 'Agent', 'We are checking.', false);
  r := pg_temp.api(t1, 'GET', array['tickets']);
  assert jsonb_array_length(r #> '{body,data}') = 3, 'list shows 3 tickets, got ' || jsonb_array_length(r #> '{body,data}');
  assert not (r::text like '%SECRET%') and not (r::text like '%Hidden Person%') and not (r::text like '%hid@example%'), 'confidential content never in the list';
  assert (select (x ->> 'confidential')::boolean and x ->> 'subject' is null and x ->> 'type' = 'Sensitive case' from jsonb_array_elements(r #> '{body,data}') x where (x ->> 'id')::bigint = idc), 'confidential row: type yes, subject no';
  assert not (r::text like '%asha@example%'), 'no requester without requesters:read';
  r := pg_temp.api(t1, 'GET', array['tickets', idc::text]);
  assert not (r::text like '%SECRET%') and (r #>> '{body,data,description}') is null and (r #>> '{body,data,messages}') is null, 'confidential detail is hollow';
  r := pg_temp.api(t2, 'GET', array['tickets', id1::text]);
  assert r #>> '{body,data,subject}' = 'Fee receipt missing' and r #>> '{body,data,requester,email}' = 'asha@example.in', 'detail with requesters:read';
  assert not (r::text like '%INTERNAL NOTE%') and jsonb_array_length(r #> '{body,data,messages}') = 1 and r #>> '{body,data,messages,0,body}' = 'We are checking.', 'internal notes never leave';
  assert not (pg_temp.api(t2, 'GET', array['tickets', idc::text])::text like '%Hidden Person%'), 'requester of a confidential case never shown';
  assert (pg_temp.api(t1, 'GET', array['tickets', '999999999']) ->> 'status')::int = 404, 'unknown ticket is 404';
  insert into desk.settings (org_id) values (o2);
  perform desk.create_ticket(o2, jsonb_build_object('source', 'web', 'subject', 'Other org', 'description', 'x', 'requester', jsonb_build_object('name', 'O')));
  assert (pg_temp.api(t1, 'GET', array['tickets', (select id from desk.ticket where org_id = o2 limit 1)::text]) ->> 'status')::int = 404, 'other org ticket is 404';
  assert jsonb_array_length(pg_temp.api(t1, 'GET', array['tickets'], '{"source_product":"crm","source_ref":"crm-1"}') #> '{body,data}') = 1, 'lookup by own reference';
  assert (pg_temp.api(t1, 'GET', array['tickets'], '{"source_product":"crm","source_ref":"crm-1"}') #>> '{body,data,0,id}')::bigint = id1, 'lookup finds it';
  assert jsonb_array_length(pg_temp.api(t1, 'GET', array['tickets'], '{"status":"closed"}') #> '{body,data}') = 0, 'status filter';
  assert (pg_temp.api(t1, 'GET', array['tickets'], '{"status":"bogus"}') ->> 'status')::int = 400, 'bad status is 400';
  assert (pg_temp.api(t1, 'GET', array['tickets'], '{"limit":"abc"}') ->> 'status')::int = 400, 'bad limit is 400';
  -- cursor paging
  r := pg_temp.api(t1, 'GET', array['tickets'], '{"limit":"2"}');
  assert jsonb_array_length(r #> '{body,data}') = 2 and r #>> '{body,next_cursor}' is not null, 'first page of 2';
  r2 := pg_temp.api(t1, 'GET', array['tickets'], jsonb_build_object('limit', '2', 'cursor', r #>> '{body,next_cursor}'));
  assert jsonb_array_length(r2 #> '{body,data}') = 1 and r2 #>> '{body,next_cursor}' is null, 'second page of 1, no more';
  assert (pg_temp.api(t1, 'GET', array['tickets'], '{"cursor":"1; drop"}') ->> 'status')::int = 400, 'bad cursor refused';
  r := pg_temp.api(t1, 'GET', array['ticket-types']);
  assert jsonb_array_length(r #> '{body,data}') = 1 and r #>> '{body,data,0,name}' = 'Fee query', 'ticket types: public and not confidential only';

  -- ---------------------------------------------------------------- articles
  perform pg_temp.as_user(u);
  perform desk.article_save(o, null, 'Public answer about fees', 'Fees are due monthly.', null, 'public', true);
  perform desk.article_save(o, null, 'Requester answer', 'Track at the link.', null, 'requesters', true);
  perform desk.article_save(o, null, 'Agents only answer', 'Internal steps.', null, 'agents', true);
  perform desk.article_save(o, null, 'Unpublished answer', 'Not yet.', null, 'public', false);
  r := pg_temp.api(t2, 'GET', array['articles']);
  assert jsonb_array_length(r #> '{body,data}') = 2, 'articles: public and requesters, published only';
  assert not (r::text like '%Internal steps%') and not (r::text like '%Agents only%') and not (r::text like '%Unpublished%'), 'no agent or unpublished article';
  assert jsonb_array_length(pg_temp.api(t2, 'GET', array['articles'], '{"q":"fees"}') #> '{body,data}') = 1, 'search';
  assert (pg_temp.api(t2, 'GET', array['articles', 'public-answer-about-fees']) #>> '{body,data,body}') = 'Fees are due monthly.', 'by slug';
  assert (pg_temp.api(t2, 'GET', array['articles', 'agents-only-answer']) ->> 'status')::int = 404, 'agent article is 404';
  assert (pg_temp.api(t2, 'GET', array['articles'], '{"audience":"agents"}') ->> 'status')::int = 400, 'audience agents refused';

  -- ---------------------------------------------------------------- webhooks
  assert pg_temp.denied(format('select desk.webhook_endpoint_add(%L, ''http://example.com/x'', array[''ticket.created''], null)', o)), 'http refused';
  assert pg_temp.denied(format('select desk.webhook_endpoint_add(%L, ''https://10.0.0.1/x'', array[''ticket.created''], null)', o)), 'IP address refused';
  assert pg_temp.denied(format('select desk.webhook_endpoint_add(%L, ''https://localhost/x'', array[''ticket.created''], null)', o)), 'localhost refused';
  assert pg_temp.denied(format('select desk.webhook_endpoint_add(%L, ''https://hooks.example.com/x'', array[''voucher.posted''], null)', o)), 'unknown event refused';
  perform pg_temp.as_user(ua);
  assert pg_temp.denied(format('select desk.webhook_endpoint_add(%L, ''https://hooks.example.com/x'', array[''ticket.created''], null)', o)), 'agent cannot add';
  perform pg_temp.as_user(u);
  w := desk.webhook_endpoint_add(o, 'https://hooks.example.com/desk', array['ticket.created', 'ticket.status_changed', 'ticket.breached', 'csat.received'], 'test');
  ep := (w ->> 'id')::bigint;
  assert (w ->> 'secret') ~ '^whsec_', 'secret shown once';
  assert not exists (select 1 from desk.webhook_endpoint where secret_hint = w ->> 'secret'), 'secret not stored in the table';
  -- create (normal) and a confidential one: payloads
  id1 := ((desk.create_ticket(o, jsonb_build_object('source', 'web', 'subject', 'Hook one', 'description', 'text', 'type_id', tf, 'requester', jsonb_build_object('name', 'Hooker')))) ->> 'id')::bigint;
  idc := ((desk.create_ticket(o, jsonb_build_object('source', 'agent', 'subject', 'SECRET HOOK SUBJECT', 'description', 'SECRET HOOK TEXT', 'type_id', tc, 'requester', jsonb_build_object('name', 'Hid Den')))) ->> 'id');
  assert (select count(*) from desk.webhook_delivery where org_id = o and event = 'ticket.created') = 2, 'created events queued';
  assert (select payload #>> '{data,ticket,subject}' from desk.webhook_delivery where org_id = o and event = 'ticket.created' and payload #>> '{data,ticket,id}' = id1::text) = 'Hook one', 'created payload';
  assert not exists (select 1 from desk.webhook_delivery where org_id = o and payload::text like '%SECRET HOOK%'), 'confidential subject never in an event';
  assert not exists (select 1 from desk.webhook_delivery where org_id = o and payload::text like '%Hid Den%'), 'confidential person never in an event';
  assert (select (payload #>> '{data,ticket,confidential}')::boolean and payload #>> '{data,ticket,type}' = 'Sensitive case' from desk.webhook_delivery where org_id = o and payload #>> '{data,ticket,id}' = idc::text limit 1), 'confidential event: id and type';
  -- status change
  update desk.ticket set status = 'in_progress' where id = id1;
  assert (select payload #>> '{data,from}' = 'open' and payload #>> '{data,to}' = 'in_progress' from desk.webhook_delivery where org_id = o and event = 'ticket.status_changed' and payload #>> '{data,ticket,id}' = id1::text), 'status event with from and to ' || coalesce((select string_agg(payload::text, ' | ') from desk.webhook_delivery where org_id = o and event = 'ticket.status_changed'), 'NONE') || ' wh=' || (select count(*) from desk.webhook_delivery where org_id = o);
  update desk.ticket set status = 'in_progress' where id = idc::bigint;
  assert (select payload #>> '{data,to}' is null from desk.webhook_delivery where org_id = o and event = 'ticket.status_changed' and payload #>> '{data,ticket,id}' = idc::text limit 1), 'confidential status event has no status';
  -- breach
  perform set_config('request.jwt.claims', '', true);   -- the sweeper runs without a person; a person's own edit of the clock is ignored by 0351
  update desk.ticket set respond_breached_at = now() where id = id1;
  perform pg_temp.as_user(u);
  assert exists (select 1 from desk.webhook_delivery where org_id = o and event = 'ticket.breached' and payload #>> '{data,which}' = 'respond' and payload #>> '{data,ticket,id}' = id1::text), 'breach event';
  n := (select count(*) from desk.webhook_delivery where org_id = o and event = 'ticket.breached');
  update desk.ticket set priority = 'high' where id = id1;
  assert (select count(*) from desk.webhook_delivery where org_id = o and event = 'ticket.breached') = n, 'no repeat breach event';
  -- csat
  insert into desk.csat (org_id, ticket_id, score, comment) values (o, id1, 4, 'Good');
  assert (select (payload #>> '{data,score}')::int = 4 from desk.webhook_delivery where org_id = o and event = 'csat.received'), 'csat event';
  -- only subscribed events
  perform desk.webhook_endpoint_update(o, ep, array['csat.received'], null);
  n := (select count(*) from desk.webhook_delivery where org_id = o);
  perform desk.create_ticket(o, jsonb_build_object('source', 'web', 'subject', 'Not wanted', 'description', 'text', 'requester', jsonb_build_object('name', 'Z')));
  assert (select count(*) from desk.webhook_delivery where org_id = o) = n, 'unsubscribed events are not queued';
  perform desk.webhook_endpoint_update(o, ep, array['ticket.created', 'csat.received'], true);
  -- test event, dispatch, redeliver
  perform desk.webhook_test(o, ep);
  assert (select status from desk.webhook_delivery where org_id = o and event = 'test.ping') in ('sending', 'pending'), 'test event dispatched';
  assert (select attempts from desk.webhook_delivery where org_id = o and event = 'test.ping') = 1, 'one attempt made';
  assert pg_temp.denied(format('select desk.webhook_redeliver(%L, %L)', o, (select id from desk.webhook_delivery where org_id = o and event = 'test.ping'))), 'only a dead delivery can be sent again';
  w := (select to_jsonb(d) from desk.webhook_delivery d where org_id = o and event = 'test.ping');
  assert not exists (select 1 from desk.audit_event where org_id = o and entity = 'webhook_delivery' and action = 'added'), 'queueing is not in the trail row by row';
  perform desk.webhook_endpoint_rotate(o, ep);
  perform desk.webhook_endpoint_remove(o, ep);
  assert not exists (select 1 from desk.webhook_endpoint where id = ep), 'address removed';
  assert not exists (select 1 from vault.secrets where name like 'deskwh:' || o || ':%'), 'its secret is removed too';

  -- ---------------------------------------------------------------- import
  perform pg_temp.as_user(ua);
  assert pg_temp.denied(format('select desk.import_stage(%L, ''old'', ''f.csv'', ''[{"subject":"x"}]''::jsonb, null)', o)), 'an agent cannot import';
  perform pg_temp.as_user(u);
  assert pg_temp.denied(format('select desk.import_stage(%L, ''Bad Name'', ''f.csv'', ''[{"subject":"x"}]''::jsonb, null)', o)), 'source name checked';
  b := desk.import_stage(o, 'oldsys', 'old.csv', jsonb_build_array(
    jsonb_build_object('source_ref', 'O-1', 'subject', 'Old closed one', 'description', 'It was fixed.', 'requester_name', 'Ravi', 'requester_email', 'ravi@example.in', 'type', 'Fee query', 'status', 'closed', 'created_at', '2026-01-10', 'resolved_at', '2026-01-12'),
    jsonb_build_object('source_ref', 'O-2', 'subject', 'Old open one', 'status', 'in progress', 'priority', 'medium', 'created_at', '10/02/2026 09:30'),
    jsonb_build_object('source_ref', 'O-2', 'subject', 'Same ref again'),
    jsonb_build_object('source_ref', 'O-3', 'subject', ''),
    jsonb_build_object('source_ref', 'O-4', 'subject', 'Bad type', 'type', 'Sensitive case'),
    jsonb_build_object('source_ref', 'O-5', 'subject', 'Bad status', 'status', 'banana'),
    jsonb_build_object('source_ref', 'O-6', 'subject', 'Future', 'created_at', '2999-01-01'),
    jsonb_build_object('subject', 'No reference at all')), null);
  sm := desk.import_summary(b);
  assert (sm #>> '{counts,ready}')::int = 3 and (sm #>> '{counts,invalid}')::int = 4 and (sm #>> '{counts,duplicate}')::int = 1, 'check counts: ' || sm::text;
  assert jsonb_array_length(sm -> 'problems') = 4 and sm::text like '%confidential types cannot be imported%', 'problems named';
  assert not exists (select 1 from desk.ticket where org_id = o and source_product = 'oldsys'), 'checking creates nothing';
  assert not exists (select 1 from desk.audit_event where org_id = o and entity = 'import_row'), 'staged rows are not copied into the trail';
  n := (select count(*) from desk.webhook_delivery where org_id = o);
  r := desk.import_commit(b, 100);
  assert (r ->> 'done')::int = 3 and (r ->> 'remaining')::int = 0, 'commit done: ' || r::text;
  assert (select count(*) from desk.webhook_delivery where org_id = o) = n, 'import sends no webhooks';
  assert (select status = 'closed' and created_at = timestamptz '2026-01-10' and resolved_at = timestamptz '2026-01-12' and requester_email = 'ravi@example.in' and source = 'import' and type_id = tf
            from desk.ticket where org_id = o and source_ref = 'O-1'), 'closed ticket keeps dates, email back, type matched';
  assert (select status = 'in_progress' and priority = 'normal' and description = subject from desk.ticket where org_id = o and source_ref = 'O-2'), 'open one: status, priority alias, description from subject';
  assert (select count(*) from desk.ticket where org_id = o and source_product = 'oldsys') = 3, 'three created';
  assert (select data = '{}'::jsonb from desk.import_row where batch_id = b and src_ref = 'O-1'), 'imported text is cleared from the staging table';
  assert (select status from desk.import_batch where id = b) = 'done', 'batch done';
  assert pg_temp.denied(format('select desk.import_commit(%L, 10)', b)), 'a finished import cannot run again';
  -- same file again: all repeats
  b := desk.import_stage(o, 'oldsys', 'old.csv', jsonb_build_array(jsonb_build_object('source_ref', 'O-1', 'subject', 'Old closed one'), jsonb_build_object('source_ref', 'O-9', 'subject', 'New one')), null);
  sm := desk.import_summary(b);
  assert (sm #>> '{counts,duplicate}')::int = 1 and (sm #>> '{counts,ready}')::int = 1, 'repeat rows are skipped';
  perform desk.import_cancel(b);
  assert (select status from desk.import_batch where id = b) = 'cancelled', 'cancelled';
  assert not exists (select 1 from desk.ticket where org_id = o and source_ref = 'O-9'), 'cancel creates nothing';
  assert pg_temp.denied(format('select desk.import_stage(%L, ''x'', null, (select jsonb_agg(jsonb_build_object(''subject'', ''s'' || g)) from generate_series(1, 601) g), null)', o)), 'at most 600 rows a call';

  -- ---------------------------------------------------------------- export: confidential left out, secrets left out
  perform desk.webhook_endpoint_add(o, 'https://hooks.example.com/again', array['ticket.created'], null);
  perform pg_temp.as_user(ua);
  assert pg_temp.denied(format('select * from desk.export_begin(%L)', o)), 'an agent cannot export';
  perform pg_temp.as_user(u);
  assert exists (select 1 from desk.export_begin(o) where name = 'ticket') and exists (select 1 from desk.export_begin(o) where name = 'message') and exists (select 1 from desk.export_begin(o) where name = 'article'), 'main tables listed';
  assert not exists (select 1 from desk.export_begin(o) where name ~ '(api_key|webhook|import_row|audit_event|access_event|article_vote|anon_link|billing)'), 'secret and log tables not listed';
  assert (select rows from desk.export_begin(o) where name = 'ticket') = (select count(*) from desk.ticket where org_id = o and not confidential), 'ticket count leaves confidential out';
  r := desk.export_table(o, 'ticket', 0, 2000);
  assert not (r::text like '%SECRET%') and not (r::text like '%Hid Den%'), 'confidential tickets not exported';
  assert jsonb_array_length(r -> 'rows') = (select count(*) from desk.ticket where org_id = o and not confidential), 'export rows match';
  assert not exists (select 1 from jsonb_array_elements(r -> 'rows') x where x ->> 'public_token' is not null), 'tracker tokens blanked';
  insert into desk.message (org_id, ticket_id, author_kind, author_name, body) values (o, idc::bigint, 'agent', 'Agent', 'SECRET MESSAGE ON CASE');
  assert not (desk.export_table(o, 'message', 0, 2000)::text like '%SECRET MESSAGE%'), 'messages of confidential cases not exported';
  assert pg_temp.denied(format('select desk.export_table(%L, ''api_key'', 0, 10)', o)), 'api_key cannot be exported';
  assert exists (select 1 from desk.audit_event where org_id = o and kind = 'export' and action = 'download'), 'export is in the trail';
  assert exists (select 1 from desk.access_event where org_id = o and action = 'export'), 'export is in the access log';

  -- ---------------------------------------------------------------- grants
  assert (select not has_function_privilege('authenticated', 'desk.api_call(text,text,text,text[],jsonb,jsonb,text)', 'execute')), 'api_call service only';
  assert (select not has_function_privilege('anon', 'desk.export_begin(uuid)', 'execute')), 'export not for anon';
  assert (select not has_function_privilege('authenticated', 'desk.webhook_dispatch(uuid)', 'execute')), 'dispatch service only';
  assert (select not has_function_privilege('authenticated', 'desk.webhook_emit(uuid,text,jsonb)', 'execute')), 'emit internal';
  raise notice '0356 ok';
end $$;
