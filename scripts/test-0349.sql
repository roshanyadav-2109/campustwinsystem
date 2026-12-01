-- Self-test for 0349 (Desk ticket core). Run through (needs 0346 live or prepended):
--   python scripts/dry-run.py supabase/migrations/0349_desk_tickets_v2.sql scripts/test-0349.sql
-- Rolled back; any failure raises 'FAIL ...'. Real sessions: request.jwt.claims + role authenticated.
create temp table t349 (k text primary key, v text);
create function pg_temp.g(kk text) returns text language sql as $$ select v from t349 where k = kk $$;
create function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.as_sys() returns void language plpgsql as $$ begin execute 'reset role'; end $$;
create function pg_temp.denied(q text) returns boolean language plpgsql as $$ begin execute q; return false; exception when others then return true; end $$;
grant all on t349 to public;
grant execute on function pg_temp.g(text), pg_temp.denied(text), pg_temp.as_user(uuid), pg_temp.as_sys() to public;

do $$
declare
  uo uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); ul uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); ug2 uuid := gen_random_uuid();
  uv uuid := gen_random_uuid(); ux uuid := gen_random_uuid(); o1 uuid := gen_random_uuid(); o2 uuid := gen_random_uuid();
begin
  insert into auth.users (id, email, aud, role) values
    (uo, 'qa-b-owner@example.com', 'authenticated', 'authenticated'), (ua, 'qa-b-admin@example.com', 'authenticated', 'authenticated'),
    (ul, 'qa-b-lead@example.com', 'authenticated', 'authenticated'), (ug, 'qa-b-agent@example.com', 'authenticated', 'authenticated'),
    (ug2, 'qa-b-agent2@example.com', 'authenticated', 'authenticated'), (uv, 'qa-b-view@example.com', 'authenticated', 'authenticated'),
    (ux, 'qa-b-other@example.com', 'authenticated', 'authenticated');
  insert into core.organisation (id, name) values (o1, 'Sample — desk B College of Arts'), (o2, 'Sample — desk B other');
  insert into core.subscription (org_id, product_code, status) values (o1, 'desk', 'active'), (o2, 'desk', 'active');
  insert into core.membership (org_id, user_id, role, status) values (o1, uo, 'owner', 'active'), (o2, ux, 'owner', 'active');
  insert into desk.role_grant (org_id, user_id, role) values (o1, ua, 'desk_admin'), (o1, ul, 'team_lead'), (o1, ug, 'agent'), (o1, ug2, 'agent'), (o1, uv, 'viewer');
  insert into desk.settings (org_id, display_name) values (o1, 'Sample — desk B'), (o2, 'Sample — desk B other');
  insert into t349 values ('uo', uo::text), ('ua', ua::text), ('ul', ul::text), ('ug', ug::text), ('ug2', ug2::text), ('uv', uv::text), ('ux', ux::text), ('o1', o1::text), ('o2', o2::text);
end $$;

-- 1. references: check digit, normalisation, single-digit errors and adjacent swaps are caught
do $$
declare ref text; p text := '004821'; i int; d int; bad text; n int := 0; pay text;
begin
  if desk._luhn('004821') <> 5 or desk._luhn('000001') <> 8 or desk._luhn('123456') <> 6 or desk._luhn('999999') <> 6 then raise exception 'FAIL 1: luhn vectors'; end if;
  ref := 'MIT-26-0048215';
  if desk.ref_normalize(ref) <> ref or desk.ref_normalize('mit26 0048215') <> ref or desk.ref_normalize(' mit-26-0048215 ') <> ref or desk.ref_normalize('MIT260048215') <> ref then raise exception 'FAIL 1: normalise'; end if;
  if desk.ref_normalize('MIT-26-0048213') is not null then raise exception 'FAIL 1: the plan example (wrong check digit) accepted'; end if;
  if desk.ref_normalize('M-26-0048215') is not null or desk.ref_normalize('MIT-2-0048215') is not null or desk.ref_normalize(null) is not null or desk.ref_normalize('') is not null then raise exception 'FAIL 1: malformed accepted'; end if;
  pay := '12345678';
  ref := 'ABC-26-' || pay || desk._luhn(pay);
  for i in 1..length(pay) loop
    for d in 0..9 loop
      continue when d = substr(pay, i, 1)::int;
      bad := 'ABC-26-' || overlay(pay placing d::text from i for 1) || desk._luhn(pay);
      if desk.ref_normalize(bad) is not null then raise exception 'FAIL 1: single digit error accepted at % -> %', i, d; end if;
    end loop;
  end loop;
  for i in 1..length(pay) - 1 loop
    continue when substr(pay, i, 1) = substr(pay, i + 1, 1) or (substr(pay, i, 1) in ('0', '9') and substr(pay, i + 1, 1) in ('0', '9'));
    bad := 'ABC-26-' || substr(pay, 1, i - 1) || substr(pay, i + 1, 1) || substr(pay, i, 1) || substr(pay, i + 2) || desk._luhn(pay);
    if desk.ref_normalize(bad) is not null then raise exception 'FAIL 1: swap accepted at %', i; end if;
  end loop;
end $$;

-- 2. starter set: admin only, idempotent
do $$
declare o1 uuid := pg_temp.g('o1')::uuid; r jsonb;
begin
  perform pg_temp.as_user(pg_temp.g('ug')::uuid);
  if not pg_temp.denied(format('select desk.install_starter(%L)', o1)) then raise exception 'FAIL 2: agent installed the starter set'; end if;
  perform pg_temp.as_user(pg_temp.g('uv')::uuid);
  if not pg_temp.denied(format('select desk.install_starter(%L)', o1)) then raise exception 'FAIL 2: viewer installed the starter set'; end if;
  perform pg_temp.as_user(pg_temp.g('ua')::uuid);
  r := desk.install_starter(o1);
  if (r ->> 'teams')::int <> 11 or (r ->> 'types')::int <> 13 then raise exception 'FAIL 2: starter counts %', r; end if;
  r := desk.install_starter(o1);
  if (r ->> 'teams')::int <> 0 or (r ->> 'types')::int <> 0 then raise exception 'FAIL 2: starter not idempotent %', r; end if;
  if (select count(*) from desk.ticket_type where org_id = o1 and audience = 'staff') < 6 then raise exception 'FAIL 2: staff request types missing'; end if;
  if not exists (select 1 from desk.ticket_type where org_id = o1 and name = 'IT support' and kind = 'incident') then raise exception 'FAIL 2: IT type'; end if;
  perform pg_temp.as_sys();
end $$;

-- 3. creating tickets: reference, defaults, answers, numbering
do $$
declare o1 uuid := pg_temp.g('o1')::uuid; ty bigint; r jsonb; r2 jsonb; t desk.ticket; fee_team bigint; seq1 int; seq2 int;
begin
  select id, default_team_id into ty, fee_team from desk.ticket_type where org_id = o1 and name = 'Fee query';
  perform pg_temp.as_user(pg_temp.g('ug')::uuid);
  r := desk.log_ticket(o1, jsonb_build_object('type_id', ty, 'subject', 'Receipt missing', 'description', 'I paid but no receipt', 'requester', jsonb_build_object('name', 'Asha', 'email', 'Asha@Example.com'),
         'answers', jsonb_build_object('student_id', 'S-100', 'topic', 'Receipt', 'junk', 'dropped')));
  perform pg_temp.as_sys();
  select * into t from desk.ticket where id = (r ->> 'id')::bigint;
  if t.ref !~ '^[A-Z]{2,6}-[0-9]{2}-[0-9]{7}$' or desk.ref_normalize(t.ref) is distinct from t.ref then raise exception 'FAIL 3: ref %', t.ref; end if;
  if t.team_id is distinct from fee_team or t.source <> 'agent' or t.kind <> 'request' or t.requester_email <> 'asha@example.com' then raise exception 'FAIL 3: defaults'; end if;
  if t.answers ? 'junk' or t.answers ->> 'topic' <> 'Receipt' then raise exception 'FAIL 3: answers not cleaned'; end if;
  if (select ref_prefix from desk.settings where org_id = o1) is null then raise exception 'FAIL 3: prefix not stored'; end if;
  r2 := desk.create_ticket(o1, jsonb_build_object('type_id', ty, 'subject', 'Another', 'description', 'x', 'requester', jsonb_build_object('name', 'B'), 'answers', jsonb_build_object('student_id', 'S-1', 'topic', 'Refund')));
  select seq into seq1 from desk.ref_log where org_id = o1 and ref = r ->> 'ref';
  select seq into seq2 from desk.ref_log where org_id = o1 and ref = r2 ->> 'ref';
  if seq2 <> seq1 + 1 or (r2 ->> 'ref') = (r ->> 'ref') then raise exception 'FAIL 3: sequence % %', seq1, seq2; end if;
  if (select ticket_id from desk.ref_log where org_id = o1 and ref = r2 ->> 'ref') is distinct from (r2 ->> 'id')::bigint then raise exception 'FAIL 3: ref_log ticket id'; end if;
  if not pg_temp.denied(format('delete from desk.ref_log where org_id = %L', o1)) then raise exception 'FAIL 3: ref log deletable'; end if;
  if not pg_temp.denied(format('update desk.ref_log set ref = ''ZZ-26-0000000'' where org_id = %L', o1)) then raise exception 'FAIL 3: ref log editable'; end if;
  -- answers rules
  if not pg_temp.denied(format($q$select desk.create_ticket(%L, %L::jsonb)$q$, o1, jsonb_build_object('type_id', ty, 'subject', 's', 'description', 'd', 'requester', jsonb_build_object('name', 'A'), 'answers', jsonb_build_object('topic', 'Receipt')))) then raise exception 'FAIL 3: required field skipped'; end if;
  if not pg_temp.denied(format($q$select desk.create_ticket(%L, %L::jsonb)$q$, o1, jsonb_build_object('type_id', ty, 'subject', 's', 'description', 'd', 'requester', jsonb_build_object('name', 'A'), 'answers', jsonb_build_object('student_id', 'x', 'topic', 'Not an option')))) then raise exception 'FAIL 3: bad option accepted'; end if;
  if not pg_temp.denied(format($q$select desk.create_ticket(%L, %L::jsonb)$q$, o1, jsonb_build_object('type_id', 999999, 'subject', 's', 'description', 'd', 'requester', jsonb_build_object('name', 'A')))) then raise exception 'FAIL 3: unknown type accepted'; end if;
  if not pg_temp.denied(format($q$select desk.create_ticket(%L, %L::jsonb)$q$, o1, jsonb_build_object('subject', 's', 'description', 'd', 'requester', jsonb_build_object('name', '')))) then raise exception 'FAIL 3: nameless accepted'; end if;
  insert into t349 values ('t1', (r ->> 'id')), ('t2', (r2 ->> 'id')), ('ref1', (r ->> 'ref')), ('ty_fee', ty::text);
  -- the old pages insert directly with number 0: still works and still gets a reference
  insert into desk.ticket (org_id, number, subject, description, requester_name) values (o1, 0, 'old page', 'd', 'Old') returning * into t;
  if t.ref is null or t.status <> 'open' then raise exception 'FAIL 3: legacy insert'; end if;
end $$;

-- 4. show_if and optional fields
do $$
declare o1 uuid := pg_temp.g('o1')::uuid; f bigint; ty bigint; r jsonb;
begin
  insert into desk.form (org_id, name) values (o1, 'cond') returning id into f;
  insert into desk.form_field (org_id, form_id, key, label, kind, required, options) values (o1, f, 'kind', 'Kind', 'select', true, '["a","b"]');
  insert into desk.form_field (org_id, form_id, key, label, kind, required, show_if) values (o1, f, 'why', 'Why', 'text', true, '{"key":"kind","eq":"b"}');
  insert into desk.form_field (org_id, form_id, key, label, kind, required) values (o1, f, 'n', 'Count', 'number', false), (o1, f, 'd', 'Day', 'date', false);
  insert into desk.ticket_type (org_id, name, form_id) values (o1, 'cond type', f) returning id into ty;
  r := desk.create_ticket(o1, jsonb_build_object('type_id', ty, 'subject', 's', 'description', 'd', 'requester', jsonb_build_object('name', 'A'), 'answers', jsonb_build_object('kind', 'a', 'n', '12.5', 'd', '2026-03-04')));
  if (select answers ->> 'n' from desk.ticket where id = (r ->> 'id')::bigint) <> '12.5' then raise exception 'FAIL 4: number'; end if;
  if not pg_temp.denied(format($q$select desk.create_ticket(%L, %L::jsonb)$q$, o1, jsonb_build_object('type_id', ty, 'subject', 's', 'description', 'd', 'requester', jsonb_build_object('name', 'A'), 'answers', jsonb_build_object('kind', 'b')))) then raise exception 'FAIL 4: conditional required skipped'; end if;
  if not pg_temp.denied(format($q$select desk.create_ticket(%L, %L::jsonb)$q$, o1, jsonb_build_object('type_id', ty, 'subject', 's', 'description', 'd', 'requester', jsonb_build_object('name', 'A'), 'answers', jsonb_build_object('kind', 'a', 'd', '2026-02-31')))) then raise exception 'FAIL 4: bad date'; end if;
end $$;

-- 5. assignment rules: keyword, round robin, least loaded
do $$
declare o1 uuid := pg_temp.g('o1')::uuid; team bigint; ug uuid := pg_temp.g('ug')::uuid; ug2 uuid := pg_temp.g('ug2')::uuid; r1 jsonb; r2 jsonb; r3 jsonb; a1 uuid; a2 uuid; a3 uuid; ty bigint := pg_temp.g('ty_fee')::bigint;
begin
  select id into team from desk.team_unit where org_id = o1 and name = 'IT desk';
  insert into desk.team_member (org_id, team_id, user_id) values (o1, team, ug), (o1, team, ug2);
  insert into desk.assign_rule (org_id, name, sort, match, action, team_id) values (o1, 'wifi to IT round robin', 10, '{"keywords":["wifi","network"]}', 'round_robin', team);
  r1 := desk.create_ticket(o1, '{"subject":"Wifi down","description":"no network in lab","requester":{"name":"A"}}');
  r2 := desk.create_ticket(o1, '{"subject":"Network slow","description":"x","requester":{"name":"B"}}');
  r3 := desk.create_ticket(o1, '{"subject":"Printer","description":"unrelated","requester":{"name":"C"}}');
  select assignee_id into a1 from desk.ticket where id = (r1 ->> 'id')::bigint;
  select assignee_id into a2 from desk.ticket where id = (r2 ->> 'id')::bigint;
  select assignee_id into a3 from desk.ticket where id = (r3 ->> 'id')::bigint;
  if a1 is null or a2 is null or a1 = a2 then raise exception 'FAIL 5: round robin % %', a1, a2; end if;
  if a3 is not null then raise exception 'FAIL 5: unmatched ticket assigned'; end if;
  if (select team_id from desk.ticket where id = (r1 ->> 'id')::bigint) <> team then raise exception 'FAIL 5: team'; end if;
  delete from desk.assign_rule where org_id = o1;
  insert into desk.assign_rule (org_id, name, sort, match, action, team_id) values (o1, 'LL', 10, '{"keyword":"printer"}', 'least_loaded', team);
  update desk.ticket set status = 'resolved' where id = (r1 ->> 'id')::bigint;
  r1 := desk.create_ticket(o1, '{"subject":"Printer jam","description":"x","requester":{"name":"D"}}');
  select assignee_id into a1 from desk.ticket where id = (r1 ->> 'id')::bigint;
  if a1 is null then raise exception 'FAIL 5: least loaded gave nobody'; end if;
  delete from desk.assign_rule where org_id = o1;
  insert into t349 values ('team_it', team::text) on conflict do nothing;
end $$;

-- 6. anonymous and imported requests
do $$
declare o1 uuid := pg_temp.g('o1')::uuid; ty bigint; r jsonb; t desk.ticket; n int; ty2 bigint;
begin
  select id into ty from desk.ticket_type where org_id = o1 and name = 'Staff grievance';
  r := desk.create_ticket(o1, jsonb_build_object('type_id', ty, 'subject', 'Unfair treatment', 'description', 'details', 'anonymous', true,
        'requester', jsonb_build_object('name', 'Real Name', 'email', 'real@example.com', 'phone', '999', 'person_ref', 'PERSON-SECRET-77'), 'source', 'api'));
  select * into t from desk.ticket where id = (r ->> 'id')::bigint;
  if not t.anonymous or t.requester_name <> 'Anonymous requester' or t.requester_email is not null or t.requester_phone is not null or t.requester_person_ref is not null then raise exception 'FAIL 6: anonymous not scrubbed'; end if;
  if not exists (select 1 from desk.anon_link where ticket_id = t.id and secret_person_ref = 'PERSON-SECRET-77') then raise exception 'FAIL 6: anon link missing'; end if;
  select count(*) into n from desk.audit_event where org_id = o1 and (new_data::text like '%PERSON-SECRET-77%' or old_data::text like '%PERSON-SECRET-77%' or diff::text like '%PERSON-SECRET-77%' or detail::text like '%PERSON-SECRET-77%');
  if n > 0 then raise exception 'FAIL 6: anonymous person id leaked into the audit trail (% rows)', n; end if;
  select count(*) into n from desk.audit_event where org_id = o1 and (new_data::text like '%real@example.com%' or new_data::text like '%Real Name%');
  if n > 0 then raise exception 'FAIL 6: real identity in the audit trail'; end if;
  -- a type that does not allow anonymity ignores the flag
  select id into ty2 from desk.ticket_type where org_id = o1 and name = 'Fee query';
  r := desk.create_ticket(o1, jsonb_build_object('type_id', ty2, 'subject', 's', 'description', 'd', 'anonymous', true, 'requester', jsonb_build_object('name', 'Named One'),
        'answers', jsonb_build_object('student_id', 'S1', 'topic', 'Refund')));
  if (select anonymous from desk.ticket where id = (r ->> 'id')::bigint) or (select requester_name from desk.ticket where id = (r ->> 'id')::bigint) <> 'Named One' then raise exception 'FAIL 6: anonymity not allowed but applied'; end if;
  -- import hook: idempotent
  r := desk.import_ticket(o1, 'campustwin', 'GR-1', jsonb_build_object('subject', 'From CampusTwin', 'description', 'imported', 'requester', jsonb_build_object('name', 'Parent', 'person_ref', 'P-1', 'kind', 'parent')));
  if not (r ->> 'created')::boolean or r ->> 'public_token' is null then raise exception 'FAIL 6: import %', r; end if;
  if (desk.import_ticket(o1, 'campustwin', 'GR-1', '{"subject":"x","description":"y","requester":{"name":"Q"}}') ->> 'ticket_id') <> r ->> 'ticket_id'
     or (desk.import_ticket(o1, 'campustwin', 'GR-1', '{"subject":"x","description":"y","requester":{"name":"Q"}}') ->> 'created')::boolean then raise exception 'FAIL 6: import not idempotent'; end if;
  if (select source from desk.ticket where id = (r ->> 'ticket_id')::bigint) <> 'import' or (select requester_kind from desk.ticket where id = (r ->> 'ticket_id')::bigint) <> 'parent' then raise exception 'FAIL 6: import fields'; end if;
  if has_function_privilege('authenticated', 'desk.import_ticket(uuid,text,text,jsonb)', 'execute') or has_function_privilege('authenticated', 'desk.create_ticket(uuid,jsonb)', 'execute')
     or has_function_privilege('authenticated', 'desk.add_requester_message(bigint,text,text,text,jsonb)', 'execute') then raise exception 'FAIL 6: server entry point open to users'; end if;
  perform pg_temp.as_user(pg_temp.g('ug')::uuid);
  if not pg_temp.denied(format($q$select desk.import_tickets_admin(%L, '[]'::jsonb)$q$, o1)) then raise exception 'FAIL 6: agent imported'; end if;
  perform pg_temp.as_user(pg_temp.g('ua')::uuid);
  r := desk.import_tickets_admin(o1, '[{"source_product":"hr","source_ref":"A","subject":"s","description":"d","requester":{"name":"X"}},{"source_product":"hr","source_ref":"B","subject":"","description":"d","requester":{"name":"X"}}]'::jsonb);
  if (r ->> 'created')::int <> 1 or jsonb_array_length(r -> 'errors') <> 1 then raise exception 'FAIL 6: admin import %', r; end if;
  perform pg_temp.as_sys();
end $$;

-- 7. conversation, status, reopen window, needs_attention
do $$
declare o1 uuid := pg_temp.g('o1')::uuid; t1 bigint := pg_temp.g('t1')::bigint; ug uuid := pg_temp.g('ug')::uuid; m bigint; t desk.ticket; n int;
begin
  perform pg_temp.as_user(ug);
  m := desk.agent_reply(t1, 'Hello {requester}', false, null, false, '{}');
  select * into t from desk.ticket where id = t1;
  if t.first_response_at is null or t.status <> 'in_progress' or t.needs_attention then raise exception 'FAIL 7: public reply effects'; end if;
  perform desk.agent_reply(t1, 'internal thought', true, 'waiting');
  select * into t from desk.ticket where id = t1;
  if t.status <> 'waiting' then raise exception 'FAIL 7: status with note'; end if;
  if not pg_temp.denied(format('select desk.agent_reply(%s, '''', false)', t1)) then raise exception 'FAIL 7: empty reply'; end if;
  if not pg_temp.denied(format('select desk.agent_reply(%s, ''x'', false, ''bogus'')', t1)) then raise exception 'FAIL 7: bogus status'; end if;
  perform pg_temp.as_sys();
  m := desk.add_requester_message(t1, 'Any news?', 'portal', null, null);
  select * into t from desk.ticket where id = t1;
  if t.status <> 'open' or not t.needs_attention then raise exception 'FAIL 7: requester reply effects % %', t.status, t.needs_attention; end if;
  perform pg_temp.as_user(ug);
  perform desk.agent_reply(t1, 'Done', false, 'resolved');
  perform pg_temp.as_sys();
  select * into t from desk.ticket where id = t1;
  if t.status <> 'resolved' or t.resolved_at is null or t.needs_attention then raise exception 'FAIL 7: resolve'; end if;
  perform desk.add_requester_message(t1, 'Still broken', 'portal', null, null);
  if (select status from desk.ticket where id = t1) <> 'open' or (select resolved_at from desk.ticket where id = t1) is not null then raise exception 'FAIL 7: reopen inside window'; end if;
  if not exists (select 1 from desk.ticket_event where ticket_id = t1 and kind = 'reopened' and public) then raise exception 'FAIL 7: reopen event'; end if;
  update desk.ticket set status = 'closed' where id = t1;
  update desk.ticket set closed_at = now() - interval '30 days' where id = t1;
  if not pg_temp.denied(format($q$select desk.add_requester_message(%s, 'too late', 'portal', null, null)$q$, t1)) then raise exception 'FAIL 7: closed beyond window accepted'; end if;
  update desk.ticket set closed_at = now() - interval '2 days' where id = t1;
  perform desk.add_requester_message(t1, 'just in time', 'email', 'msg-1', null);
  if (select status from desk.ticket where id = t1) <> 'open' then raise exception 'FAIL 7: closed inside window not reopened'; end if;
  update desk.settings set reopen_days = 0 where org_id = o1;
  update desk.ticket set status = 'resolved' where id = t1;
  if not pg_temp.denied(format($q$select desk.add_requester_message(%s, 'window off', 'portal', null, null)$q$, t1)) then raise exception 'FAIL 7: reopen_days 0 not enforced'; end if;
  update desk.settings set reopen_days = 7 where org_id = o1;
  select count(*) into n from desk.ticket_event where ticket_id = t1 and kind in ('created', 'status', 'reopened');
  if n < 4 then raise exception 'FAIL 7: timeline events %', n; end if;
  if not pg_temp.denied(format($q$update desk.settings set ref_prefix = 'ZZZ' where org_id = %L$q$, o1)) then raise exception 'FAIL 7: prefix changed after tickets'; end if;
end $$;

-- 8. who can do what (real sessions)
do $$
declare o1 uuid := pg_temp.g('o1')::uuid; o2 uuid := pg_temp.g('o2')::uuid; t2 bigint := pg_temp.g('t2')::bigint; n int; ty bigint; r jsonb; tc bigint; cn jsonb;
begin
  insert into desk.ticket_type (org_id, name, confidential) values (o1, 'Conf type', true) returning id into ty;
  r := desk.create_ticket(o1, jsonb_build_object('type_id', ty, 'subject', 'secret', 'description', 'd', 'requester', jsonb_build_object('name', 'Z')));
  tc := (r ->> 'id')::bigint;
  if not (select confidential from desk.ticket where id = tc) then raise exception 'FAIL 8: confidential not inherited'; end if;
  if not pg_temp.denied(format('update desk.ticket set confidential = false where id = %s', tc)) then raise exception 'FAIL 8: confidential turned off'; end if;

  perform pg_temp.as_user(pg_temp.g('ug')::uuid);
  select count(*) into n from desk.ticket where id = tc;
  if n <> 0 then raise exception 'FAIL 8: agent reads confidential ticket'; end if;
  if not pg_temp.denied(format('select desk.agent_reply(%s, ''x'')', tc)) then raise exception 'FAIL 8: agent replied on confidential'; end if;
  if not pg_temp.denied(format('select desk.claim_ticket(%s)', tc)) then raise exception 'FAIL 8: claimed invisible ticket'; end if;
  if not pg_temp.denied(format('select desk.merge_ticket(%s, %s, null)', tc, t2)) then raise exception 'FAIL 8: merged invisible ticket'; end if;
  if not pg_temp.denied(format('select desk.link_ticket(%s, %s)', tc, t2)) then raise exception 'FAIL 8: linked invisible ticket'; end if;
  if not pg_temp.denied(format('select desk.watch_ticket(%s, true)', tc)) then raise exception 'FAIL 8: watched invisible ticket'; end if;
  cn := desk.queue_counts(o1);
  if (cn ->> 'all_open')::int <> (select count(*) from desk.ticket where org_id = o1 and status not in ('resolved', 'closed') and not confidential and merged_into is null) then raise exception 'FAIL 8: counts include hidden %', cn; end if;
  perform pg_temp.as_sys();

  perform pg_temp.as_user(pg_temp.g('uv')::uuid);
  select count(*) into n from desk.ticket where org_id = o1 and not confidential;
  if n = 0 then raise exception 'FAIL 8: viewer cannot read tickets'; end if;
  if not pg_temp.denied(format('select desk.agent_reply(%s, ''x'')', t2)) then raise exception 'FAIL 8: viewer replied'; end if;
  update desk.ticket set priority = 'urgent' where id = t2;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL 8: viewer updated a ticket'; end if;
  if not pg_temp.denied(format($q$insert into desk.message (org_id, ticket_id, author_kind, author_user_id, author_name, body) values (%L, %s, 'agent', %L, 'V', 'x')$q$, o1, t2, pg_temp.g('uv'))) then raise exception 'FAIL 8: viewer inserted a message'; end if;
  select count(*) into n from desk.message where ticket_id = pg_temp.g('t1')::bigint and internal;
  if n <> 0 then raise exception 'FAIL 8: viewer reads internal notes'; end if;
  if not pg_temp.denied('insert into desk.ticket_type (org_id, name) values (''' || o1 || ''', ''viewer type'')') then raise exception 'FAIL 8: viewer made a type'; end if;
  perform pg_temp.as_sys();

  perform pg_temp.as_user(pg_temp.g('ug')::uuid);
  if not pg_temp.denied('insert into desk.ticket_type (org_id, name) values (''' || o1 || ''', ''agent type'')') then raise exception 'FAIL 8: agent made a type'; end if;
  if not pg_temp.denied('insert into desk.assign_rule (org_id, name, action, team_id) values (''' || o1 || ''', ''r'', ''team'', 1)') then raise exception 'FAIL 8: agent made a rule'; end if;
  perform pg_temp.as_sys();

  perform pg_temp.as_user(pg_temp.g('ux')::uuid);
  select count(*) into n from desk.ticket where org_id = o1;
  if n <> 0 then raise exception 'FAIL 8: other organisation reads tickets'; end if;
  select count(*) into n from desk.ticket_type where org_id = o1;
  if n <> 0 then raise exception 'FAIL 8: other organisation reads types'; end if;
  if not pg_temp.denied(format('select desk.assign_ticket(%s, null, null, ''x'')', t2)) then raise exception 'FAIL 8: other org assigned'; end if;
  if not pg_temp.denied(format('select desk.log_ticket(%L, ''{"subject":"s","description":"d","requester":{"name":"n"}}'')', o1)) then raise exception 'FAIL 8: other org logged a ticket'; end if;
  perform pg_temp.as_sys();
end $$;

-- 9. every table that holds ticket content has a policy calling desk.can_see_ticket
do $$
declare missing text;
begin
  select string_agg(t.relname, ', ') into missing
  from pg_class t
  where t.relnamespace = 'desk'::regnamespace and t.relkind = 'r' and t.relname in ('ticket', 'message', 'ticket_event', 'ticket_watcher', 'attachment', 'ticket_link')
    and not exists (select 1 from pg_policies p where p.schemaname = 'desk' and p.tablename = t.relname and p.cmd in ('SELECT', 'ALL') and p.qual like '%can_see_ticket%');
  if missing is not null then raise exception 'FAIL 9: no can_see_ticket policy on %', missing; end if;
  if has_table_privilege('authenticated', 'desk.anon_link', 'select') or has_table_privilege('authenticated', 'desk.ref_log', 'select')
     or has_table_privilege('authenticated', 'desk.file_purge', 'select') or has_table_privilege('authenticated', 'desk.rate_hit', 'select') then raise exception 'FAIL 9: closed table readable'; end if;
end $$;

-- 10. assign, claim, merge, link, watch, macros
do $$
declare o1 uuid := pg_temp.g('o1')::uuid; ug uuid := pg_temp.g('ug')::uuid; ug2 uuid := pg_temp.g('ug2')::uuid; ul uuid := pg_temp.g('ul')::uuid; ua uuid := pg_temp.g('ua')::uuid;
        team bigint := pg_temp.g('team_it')::bigint; r jsonb; a bigint; b bigint; mc bigint; t desk.ticket; body text;
begin
  r := desk.create_ticket(o1, '{"subject":"to merge A","description":"d","requester":{"name":"Rita"}}'); a := (r ->> 'id')::bigint;
  r := desk.create_ticket(o1, '{"subject":"to merge B","description":"d","requester":{"name":"Rita"}}'); b := (r ->> 'id')::bigint;
  perform pg_temp.as_user(ug);
  perform desk.claim_ticket(a);
  if (select assignee_id from desk.ticket where id = a) <> ug then raise exception 'FAIL 10: claim'; end if;
  if not pg_temp.denied(format('select desk.claim_ticket(%s)', a)) then raise exception 'FAIL 10: claimed twice'; end if;
  perform pg_temp.as_user(ug2);
  if not pg_temp.denied(format('select desk.assign_ticket(%s, null, %L, null)', a, ug2)) then raise exception 'FAIL 10: took a colleague''s ticket without a reason or lead role'; end if;
  perform pg_temp.as_user(ul);
  perform desk.assign_ticket(a, team, ug2, 'Rebalancing');
  if (select assignee_id from desk.ticket where id = a) <> ug2 or (select team_id from desk.ticket where id = a) <> team then raise exception 'FAIL 10: reassign'; end if;
  if not pg_temp.denied(format('select desk.assign_ticket(%s, null, %L, null)', a, gen_random_uuid())) then raise exception 'FAIL 10: assigned to a stranger'; end if;
  perform pg_temp.as_user(ug);
  perform desk.link_ticket(a, b, 'related');
  perform desk.watch_ticket(a, true);
  if (select count(*) from desk.ticket_watcher where ticket_id = a) <> 1 then raise exception 'FAIL 10: watch'; end if;
  perform desk.merge_ticket(a, b, 'same problem');
  perform pg_temp.as_sys();
  select * into t from desk.ticket where id = a;
  if t.merged_into <> b or t.status <> 'closed' then raise exception 'FAIL 10: merge'; end if;
  if not pg_temp.denied(format($q$select desk.add_requester_message(%s, 'hi', 'portal', null, null)$q$, a)) then raise exception 'FAIL 10: requester wrote on a merged ticket'; end if;
  if (select count(*) from desk.ticket_link where least(a_id, b_id) = least(a, b)) <> 1 then raise exception 'FAIL 10: link'; end if;
  perform pg_temp.as_user(ua);
  insert into desk.macro (org_id, name, reply_body, set_status, set_priority, add_tags, assign_me) values (o1, 'Resolve with thanks', 'Dear {requester}, your request {number} is done. - {agent}, {org}', 'resolved', 'high', array['done'], true) returning id into mc;
  perform pg_temp.as_user(ug);
  perform desk.apply_macro(b, mc);
  perform pg_temp.as_sys();
  select * into t from desk.ticket where id = b;
  select m.body into body from desk.message m where m.ticket_id = b and not m.internal order by id desc limit 1;
  if t.status <> 'resolved' or t.priority <> 'high' or not ('done' = any (t.tags)) or t.assignee_id <> ug then raise exception 'FAIL 10: macro effects'; end if;
  if body not like 'Dear Rita, your request ' || t.ref || ' is done.%' or body like '%{%' then raise exception 'FAIL 10: macro render: %', body; end if;
  perform pg_temp.as_user(ug);
  insert into desk.macro (org_id, name, reply_body, scope) values (o1, 'mine', 'x', 'personal');
  perform pg_temp.as_user(ug2);
  if (select count(*) from desk.macro where name = 'mine') <> 0 then raise exception 'FAIL 10: personal macro visible to others'; end if;
  perform pg_temp.as_sys();
end $$;

-- 11. attachments
do $$
declare o1 uuid := pg_temp.g('o1')::uuid; o2 uuid := pg_temp.g('o2')::uuid; t1 bigint := pg_temp.g('t1')::bigint; ug uuid := pg_temp.g('ug')::uuid; m bigint; i int; n int;
        k text := 'desk/' || pg_temp.g('o1') || '/abc/file';
begin
  perform pg_temp.as_user(ug);
  m := desk.agent_reply(t1, 'see file', false);
  if desk.attachment_add(t1, m, jsonb_build_object('key', k || '1.pdf', 'name', 'a.pdf', 'size', 1000, 'mime', 'application/pdf')) <> 1 then raise exception 'FAIL 11: add'; end if;
  if not pg_temp.denied(format($q$select desk.attachment_add(%s, %s, %L::jsonb)$q$, t1, m, jsonb_build_object('key', 'desk/' || o2 || '/x.pdf', 'name', 'a.pdf', 'size', 10, 'mime', 'application/pdf'))) then raise exception 'FAIL 11: other org key accepted'; end if;
  if not pg_temp.denied(format($q$select desk.attachment_add(%s, %s, %L::jsonb)$q$, t1, m, jsonb_build_object('key', k || '../x.pdf', 'name', 'a.pdf', 'size', 10, 'mime', 'application/pdf'))) then raise exception 'FAIL 11: dotdot key accepted'; end if;
  if not pg_temp.denied(format($q$select desk.attachment_add(%s, %s, %L::jsonb)$q$, t1, m, jsonb_build_object('key', k || '2.exe', 'name', 'a.exe', 'size', 10, 'mime', 'application/x-msdownload'))) then raise exception 'FAIL 11: exe accepted'; end if;
  if not pg_temp.denied(format($q$select desk.attachment_add(%s, %s, %L::jsonb)$q$, t1, m, jsonb_build_object('key', k || '4.pdf', 'name', 'a.pdf', 'size', 0, 'mime', 'application/pdf'))) then raise exception 'FAIL 11: empty accepted'; end if;
  for i in 2..5 loop
    perform desk.attachment_add(t1, m, jsonb_build_object('key', k || 'x' || i || '.png', 'name', 'p.png', 'size', 100, 'mime', 'image/png'));
  end loop;
  if not pg_temp.denied(format($q$select desk.attachment_add(%s, %s, %L::jsonb)$q$, t1, m, jsonb_build_object('key', k || 'x6.png', 'name', 'p.png', 'size', 100, 'mime', 'image/png'))) then raise exception 'FAIL 11: sixth file accepted'; end if;
  perform pg_temp.as_user(pg_temp.g('uv')::uuid);
  select count(*) into n from desk.attachment where ticket_id = t1;
  if n <> 5 then raise exception 'FAIL 11: viewer should read attachments of public messages (%)', n; end if;
  perform pg_temp.as_user(pg_temp.g('ux')::uuid);
  select count(*) into n from desk.attachment;
  if n <> 0 then raise exception 'FAIL 11: other organisation reads attachments'; end if;
  perform pg_temp.as_sys();
  if not pg_temp.denied(format($q$select desk._attach(%L, %s, null, %L::jsonb, 'requester', null)$q$, o1, t1, jsonb_build_array(jsonb_build_object('key', k || 'v.mp4', 'name', 'v.mp4', 'size', 100, 'mime', 'video/mp4')))) then raise exception 'FAIL 11: video accepted for a type without media'; end if;
  if not pg_temp.denied(format($q$select desk._attach(%L, %s, null, %L::jsonb, 'requester', null)$q$, o1, t1, jsonb_build_array(jsonb_build_object('key', k || 'big.pdf', 'name', 'b.pdf', 'size', 20000000, 'mime', 'application/pdf')))) then raise exception 'FAIL 11: 20 MB requester pdf accepted'; end if;
end $$;

-- 12. file queue, counters, storage figure
do $$
declare o1 uuid := pg_temp.g('o1')::uuid; k text := 'desk/' || pg_temp.g('o1') || '/queue/a.pdf'; keys text[]; i int; ok boolean;
begin
  perform pg_temp.as_user(pg_temp.g('ug')::uuid);
  perform desk.note_upload(o1, k);
  perform desk.queue_file_delete(o1, k || '2', 'boom');
  if desk.pending_purge(o1, 10) <> '{}' then raise exception 'FAIL 12: agent can sweep'; end if;
  if desk.storage_used(o1) is not null then raise exception 'FAIL 12: agent reads storage use'; end if;
  perform pg_temp.as_user(pg_temp.g('ua')::uuid);
  keys := desk.pending_purge(o1, 10);
  if not ((k || '2') = any (keys)) then raise exception 'FAIL 12: queued delete not offered'; end if;
  perform desk.ack_purge(o1, array[k || '2'], '{}', null);
  if desk.storage_used(o1) < 100 then raise exception 'FAIL 12: storage use'; end if;
  perform pg_temp.as_sys();
  update desk.upload_note set created_at = now() - interval '2 days' where r2_key = k;
  perform pg_temp.as_user(pg_temp.g('ua')::uuid);
  if not (k = any (desk.pending_purge(o1, 10))) then raise exception 'FAIL 12: stale upload not swept'; end if;
  perform pg_temp.as_sys();
  for i in 1..3 loop ok := desk.rate_hit('test:' || o1, 3, 60); end loop;
  if not ok or desk.rate_hit('test:' || o1, 3, 60) then raise exception 'FAIL 12: rate limit'; end if;
end $$;

-- 13. queue views
do $$
declare o1 uuid := pg_temp.g('o1')::uuid; cn jsonb; n int;
begin
  perform pg_temp.as_user(pg_temp.g('ug')::uuid);
  cn := desk.queue_counts(o1);
  if (cn ->> 'mine')::int <> (select count(*) from desk.ticket where org_id = o1 and assignee_id = pg_temp.g('ug')::uuid and status not in ('resolved', 'closed')) then raise exception 'FAIL 13: mine'; end if;
  select count(*) into n from desk.team_counts(o1);
  if n <> 11 then raise exception 'FAIL 13: team counts %', n; end if;
  perform pg_temp.as_sys();
end $$;
