-- Self-test for 0350 (Desk requester portal, tracking page, requester API). Run through:
--   python scripts/dry-run.py supabase/migrations/0350_desk_requester_portal.sql scripts/test-0350.sql
-- 0349 and 0346 must be live. Rolled back; any failure raises 'FAIL ...'.
create temp table t350 (k text primary key, v text);
create function pg_temp.g(kk text) returns text language sql as $$ select v from t350 where k = kk $$;
create function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.as_sys() returns void language plpgsql as $$ begin execute 'reset role'; end $$;
create function pg_temp.denied(q text) returns boolean language plpgsql as $$ begin execute q; return false; exception when others then return true; end $$;
grant all on t350 to public;
grant execute on function pg_temp.g(text), pg_temp.denied(text), pg_temp.as_user(uuid), pg_temp.as_sys() to public;

do $$
declare ua uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); ux uuid := gen_random_uuid(); o1 uuid := gen_random_uuid(); o2 uuid := gen_random_uuid(); code text;
begin
  insert into auth.users (id, email, aud, role) values (ua, 'qa-b2-admin@example.com', 'authenticated', 'authenticated'), (ug, 'qa-b2-agent@example.com', 'authenticated', 'authenticated'),
    (ux, 'qa-b2-other@example.com', 'authenticated', 'authenticated');
  insert into core.organisation (id, name) values (o1, 'Sample — desk B2 Institute'), (o2, 'Sample — desk B2 other');
  insert into core.subscription (org_id, product_code, status) values (o1, 'desk', 'active'), (o2, 'desk', 'active');
  insert into core.membership (org_id, user_id, role, status) values (o2, ux, 'owner', 'active');
  insert into desk.role_grant (org_id, user_id, role) values (o1, ua, 'desk_admin'), (o1, ug, 'agent');
  insert into desk.settings (org_id, display_name) values (o1, 'Sample B2'), (o2, 'Sample B2 other');
  select public_code into code from desk.settings where org_id = o1;
  insert into t350 values ('ua', ua::text), ('ug', ug::text), ('ux', ux::text), ('o1', o1::text), ('o2', o2::text), ('code', code);
  perform pg_temp.as_user(ua);
  perform desk.install_starter(o1);
  perform pg_temp.as_sys();
end $$;

-- 1. keys
do $$
declare o1 uuid := pg_temp.g('o1')::uuid; o2 uuid := pg_temp.g('o2')::uuid; r jsonb; kid bigint; secret text; a jsonb; i int; n int;
begin
  perform pg_temp.as_user(pg_temp.g('ug')::uuid);
  if not pg_temp.denied(format($q$select desk.requester_key_create(%L, 'x', null, null)$q$, o1)) then raise exception 'FAIL 1: agent made a key'; end if;
  perform pg_temp.as_user(pg_temp.g('ux')::uuid);
  if not pg_temp.denied(format($q$select desk.requester_key_create(%L, 'x', null, null)$q$, o1)) then raise exception 'FAIL 1: other organisation made a key'; end if;
  perform pg_temp.as_user(pg_temp.g('ua')::uuid);
  if not pg_temp.denied(format($q$select desk.requester_key_create(%L, 'x', array['junk'], null)$q$, o1)) then raise exception 'FAIL 1: bad address accepted'; end if;
  if not pg_temp.denied(format($q$select desk.requester_key_create(%L, 'x', null, now() - interval '1 day')$q$, o1)) then raise exception 'FAIL 1: past expiry'; end if;
  if not pg_temp.denied(format($q$select desk.requester_key_create(%L, 'x', null, null, 5)$q$, o1)) then raise exception 'FAIL 1: rate 5'; end if;
  r := desk.requester_key_create(o1, 'CampusTwin', array['203.0.113.0/24'], null, 10);
  kid := (r ->> 'id')::bigint;
  if (r ->> 'key') !~ ('^drk_' || kid || '\.[0-9a-f]{48}$') then raise exception 'FAIL 1: key shape %', r ->> 'key'; end if;
  secret := split_part(r ->> 'key', '.', 2);
  if (select count(*) from desk.requester_key_list(o1)) <> 1 then raise exception 'FAIL 1: list'; end if;
  perform pg_temp.as_sys();
  if (select key_hash from desk.requester_key where id = kid) <> encode(sha256(convert_to(secret, 'utf8')), 'hex') then raise exception 'FAIL 1: hash'; end if;
  if exists (select 1 from desk.requester_key k where to_jsonb(k)::text like '%' || secret || '%') then raise exception 'FAIL 1: secret stored in clear'; end if;
  perform pg_temp.as_user(pg_temp.g('ug')::uuid);
  if (select count(*) from desk.requester_key_list(o1)) <> 0 then raise exception 'FAIL 1: agent lists keys'; end if;
  if has_table_privilege('authenticated', 'desk.requester_key', 'select') then raise exception 'FAIL 1: key table readable'; end if;
  perform pg_temp.as_sys();
  if exists (select 1 from desk.audit_event a where a.org_id = o1 and (a.new_data::text like '%' || (select key_hash from desk.requester_key where id = kid) || '%' or a.diff::text like '%' || secret || '%')) then raise exception 'FAIL 1: key material in the audit trail'; end if;
  -- auth
  a := desk.requester_auth(kid, '203.0.113.7');
  if not (a ->> 'ok')::boolean or (a ->> 'org_id')::uuid <> o1 or (a ->> 'signing_key') <> (select key_hash from desk.requester_key where id = kid) then raise exception 'FAIL 1: auth %', a; end if;
  if (desk.requester_auth(kid, '198.51.100.1') ->> 'code') <> 'address_not_allowed' then raise exception 'FAIL 1: address pin'; end if;
  if (desk.requester_auth(kid, 'not-an-ip') ->> 'code') <> 'address_not_allowed' then raise exception 'FAIL 1: junk address'; end if;
  if (desk.requester_auth(99999999, '203.0.113.7') ->> 'code') <> 'invalid_key' then raise exception 'FAIL 1: unknown key'; end if;
  for i in 1..12 loop a := desk.requester_auth(kid, '203.0.113.7'); end loop;
  if (a ->> 'code') is distinct from 'rate_limited' then raise exception 'FAIL 1: rate limit not applied %', a; end if;
  perform pg_temp.as_user(pg_temp.g('ua')::uuid);
  perform desk.requester_key_revoke(o1, kid);
  perform pg_temp.as_sys();
  if (desk.requester_auth(kid, '203.0.113.7') ->> 'code') <> 'invalid_key' then raise exception 'FAIL 1: revoked key works'; end if;
  insert into t350 values ('kid', kid::text);
  -- idempotency
  if (desk.requester_idem_begin(kid, 'k1', 'h1') ->> 'state') <> 'new' then raise exception 'FAIL 1: idem new'; end if;
  if (desk.requester_idem_begin(kid, 'k1', 'h1') ->> 'state') <> 'busy' then raise exception 'FAIL 1: idem busy'; end if;
  perform desk.requester_idem_save(kid, 'k1', 201, '{"a":1}');
  r := desk.requester_idem_begin(kid, 'k1', 'h1');
  if (r ->> 'state') <> 'replay' or (r ->> 'status') <> '201' then raise exception 'FAIL 1: idem replay %', r; end if;
  if (desk.requester_idem_begin(kid, 'k1', 'other') ->> 'state') <> 'conflict' then raise exception 'FAIL 1: idem conflict'; end if;
end $$;

-- 2. portal
do $$
declare o1 uuid := pg_temp.g('o1')::uuid; code text := pg_temp.g('code'); p jsonb; ty bigint; r jsonb; t desk.ticket;
begin
  p := desk.portal_info(code, 'student');
  if (p ->> 'org_id')::uuid <> o1 or not (p ->> 'form_open')::boolean then raise exception 'FAIL 2: info'; end if;
  if exists (select 1 from jsonb_array_elements(p -> 'types') x where x ->> 'audience' = 'staff') then raise exception 'FAIL 2: staff types in student view'; end if;
  if not exists (select 1 from jsonb_array_elements(p -> 'types') x where x ->> 'name' = 'Fee query' and jsonb_array_length(x -> 'fields') = 3) then raise exception 'FAIL 2: fee type or its fields'; end if;
  if not exists (select 1 from jsonb_array_elements(desk.portal_info(code, 'staff') -> 'types') x where x ->> 'name' = 'IT support') then raise exception 'FAIL 2: staff view lacks IT'; end if;
  if desk.portal_info('nosuchcode1', null) is not null then raise exception 'FAIL 2: unknown code'; end if;
  select id into ty from desk.ticket_type where org_id = o1 and name = 'Fee query';
  r := desk.portal_submit(code, jsonb_build_object('type_id', ty, 'subject', 'Fee', 'description', 'help', 'requester', jsonb_build_object('name', 'Nina', 'email', 'nina@example.com'),
         'answers', jsonb_build_object('student_id', 'S9', 'topic', 'Refund'), 'source_ref', 'forged', 'source', 'import', 'created_at', '2001-01-01'));
  select * into t from desk.ticket where id = (r ->> 'id')::bigint;
  if t.source <> 'web' or t.source_ref is not null or t.created_at < now() - interval '1 minute' then raise exception 'FAIL 2: portal could set import fields'; end if;
  if not pg_temp.denied(format($q$select desk.portal_submit(%L, '{"subject":"s","description":"d","requester":{"name":"n"}}')$q$, code)) then raise exception 'FAIL 2: typeless submit accepted while types exist'; end if;
  update desk.ticket_type set public = false where id = ty;
  if not pg_temp.denied(format($q$select desk.portal_submit(%L, %L::jsonb)$q$, code, jsonb_build_object('type_id', ty, 'subject', 's', 'description', 'd', 'requester', jsonb_build_object('name', 'n'), 'answers', jsonb_build_object('student_id', 'x', 'topic', 'Refund')))) then raise exception 'FAIL 2: non-public type accepted'; end if;
  update desk.ticket_type set public = true where id = ty;
  update desk.settings set form_open = false where org_id = o1;
  if not pg_temp.denied(format($q$select desk.portal_submit(%L, %L::jsonb)$q$, code, jsonb_build_object('type_id', ty, 'subject', 's', 'description', 'd', 'requester', jsonb_build_object('name', 'n'), 'answers', jsonb_build_object('student_id', 'x', 'topic', 'Refund')))) then raise exception 'FAIL 2: closed form accepted'; end if;
  update desk.settings set form_open = true where org_id = o1;
  insert into t350 values ('tok1', r ->> 'token'), ('tid1', r ->> 'id'), ('ref1', r ->> 'ref');
end $$;

-- 3. tracking: what the requester sees and does
do $$
declare o1 uuid := pg_temp.g('o1')::uuid; tok uuid := pg_temp.g('tok1')::uuid; tid bigint := pg_temp.g('tid1')::bigint; v jsonb; m bigint; ug uuid := pg_temp.g('ug')::uuid;
        k text := 'desk/' || pg_temp.g('o1') || '/t/'; att bigint;
begin
  perform pg_temp.as_user(ug);
  perform desk.agent_reply(tid, 'INTERNAL ONLY', true);
  m := desk.agent_reply(tid, 'Public answer', false);
  perform desk.attachment_add(tid, m, jsonb_build_object('key', k || 'public.pdf', 'name', 'receipt.pdf', 'size', 500, 'mime', 'application/pdf'));
  m := (select id from desk.message where ticket_id = tid and internal limit 1);
  perform desk.attachment_add(tid, m, jsonb_build_object('key', k || 'internal.pdf', 'name', 'secret.pdf', 'size', 500, 'mime', 'application/pdf'));
  perform pg_temp.as_sys();
  v := desk.track_get(tok);
  if v ->> 'ref' <> pg_temp.g('ref1') or v ->> 'type' <> 'Fee query' or v ->> 'status' <> 'in_progress' then raise exception 'FAIL 3: view %', v; end if;
  if v::text like '%INTERNAL ONLY%' or v::text like '%secret.pdf%' or v::text like '%qa-b2%' then raise exception 'FAIL 3: internal content or agent email in the tracker'; end if;
  if jsonb_array_length(v -> 'messages') <> 1 or v #>> '{messages,0,body}' <> 'Public answer' or jsonb_array_length(v #> '{messages,0,files}') <> 1 then raise exception 'FAIL 3: messages'; end if;
  if jsonb_array_length(v -> 'answers') <> 2 or not exists (select 1 from jsonb_array_elements(v -> 'answers') x where x ->> 'label' = 'Student ID or roll number') then raise exception 'FAIL 3: answers'; end if;
  if jsonb_array_length(v -> 'timeline') < 2 or v::text like '%assigned_user%' then raise exception 'FAIL 3: timeline'; end if;
  if not (v ->> 'can_reply')::boolean or (v ->> 'can_reopen')::boolean then raise exception 'FAIL 3: flags'; end if;
  if desk.track_get(gen_random_uuid()) is not null then raise exception 'FAIL 3: unknown token'; end if;
  -- downloads: public file yes, internal file no, and the download is logged
  select id into att from desk.attachment where ticket_id = tid and name = 'receipt.pdf';
  if desk.track_attachment(tok, att) ->> 'key' <> k || 'public.pdf' then raise exception 'FAIL 3: public download'; end if;
  if not exists (select 1 from desk.access_event e where e.org_id = o1 and e.action = 'download' and e.entity_id = att::text) then raise exception 'FAIL 3: download not logged'; end if;
  select id into att from desk.attachment where ticket_id = tid and name = 'secret.pdf';
  if desk.track_attachment(tok, att) is not null then raise exception 'FAIL 3: internal attachment downloadable'; end if;
  if desk.track_attachment(gen_random_uuid(), att) is not null then raise exception 'FAIL 3: download with wrong token'; end if;
  -- reply, resolve, reopen
  m := desk.track_reply(tok, 'Thank you', null);
  if (select needs_attention from desk.ticket where id = tid) is not true then raise exception 'FAIL 3: reply flag'; end if;
  perform pg_temp.as_user(ug);
  perform desk.agent_reply(tid, 'Resolved now', false, 'resolved');
  perform pg_temp.as_sys();
  v := desk.track_get(tok);
  if not (v ->> 'can_reopen')::boolean or v ->> 'reopen_until' is null or v ->> 'expected_by' is not null then raise exception 'FAIL 3: reopen flags %', v; end if;
  perform desk.track_reopen(tok, 'Not fixed');
  if (select status from desk.ticket where id = tid) <> 'open' then raise exception 'FAIL 3: reopen'; end if;
  update desk.ticket set status = 'closed' where id = tid;
  update desk.ticket set closed_at = now() - interval '20 days' where id = tid;
  if (desk.track_get(tok) ->> 'can_reopen')::boolean or (desk.track_get(tok) ->> 'can_reply')::boolean then raise exception 'FAIL 3: reopen after window'; end if;
  if not pg_temp.denied(format($q$select desk.track_reopen(%L, 'late')$q$, tok)) then raise exception 'FAIL 3: late reopen accepted'; end if;
  if not pg_temp.denied(format($q$select desk.track_reply(%L, 'late', null)$q$, tok)) then raise exception 'FAIL 3: late reply accepted'; end if;
  if desk.track_upload_info(tok) is not null then raise exception 'FAIL 3: upload link for a closed ticket'; end if;
  if desk.embed_origins(tok) <> '{}' then raise exception 'FAIL 3: embed default not deny'; end if;
  update desk.settings set portal_origins = array['https://college.example'] where org_id = o1;
  if desk.embed_origins(tok) <> array['https://college.example'] then raise exception 'FAIL 3: embed origins'; end if;
end $$;

-- 4. confidential tickets: the requester sees only what they wrote and formal notices
do $$
declare o1 uuid := pg_temp.g('o1')::uuid; ty bigint; r jsonb; v jsonb; tid bigint; tok uuid;
begin
  insert into desk.ticket_type (org_id, name, confidential, anonymous_allowed) values (o1, 'Hidden case', true, true) returning id into ty;
  r := desk.create_ticket(o1, jsonb_build_object('type_id', ty, 'subject', 'Sensitive subject', 'description', 'my words', 'requester', jsonb_build_object('name', 'Sam')));
  tid := (r ->> 'id')::bigint; tok := (r ->> 'token')::uuid;
  insert into desk.message (org_id, ticket_id, author_kind, author_name, body, internal, via) values (o1, tid, 'agent', 'Internal Agent', 'agent chat that must stay hidden', false, 'agent');
  insert into desk.message (org_id, ticket_id, author_kind, author_name, body, internal, formal, via) values (o1, tid, 'agent', 'Registrar', 'Formal notice: hearing on 5 May', false, true, 'agent');
  perform desk.add_requester_message(tid, 'my second message', 'portal', null, null);
  v := desk.track_get(tok);
  if v::text like '%agent chat that must stay hidden%' then raise exception 'FAIL 4: agent message leaked on a confidential ticket'; end if;
  if v::text not like '%Formal notice%' or v::text not like '%my second message%' or v #>> '{messages,0,name}' <> 'Case team' then raise exception 'FAIL 4: formal notice or own words missing / not anonymised %', v -> 'messages'; end if;
  if (desk.api_list(o1, 'nobody', null) -> 'rows') <> '[]'::jsonb then raise exception 'FAIL 4: list by unknown person'; end if;
  insert into t350 values ('conf_tid', tid::text), ('conf_ty', ty::text);
end $$;

-- 5. requester API: ownership, listing, resolve, anonymous, email
do $$
declare o1 uuid := pg_temp.g('o1')::uuid; o2 uuid := pg_temp.g('o2')::uuid; ty bigint; ty_c bigint := pg_temp.g('conf_ty')::bigint; r jsonb; l jsonb; ref_a text; ref_b text; tok uuid; n int; ty_g bigint;
begin
  select id into ty from desk.ticket_type where org_id = o1 and name = 'Fee query';
  select id into ty_g from desk.ticket_type where org_id = o1 and name = 'Staff grievance';
  if not pg_temp.denied(format($q$select desk.api_create(%L, %L::jsonb)$q$, o1, jsonb_build_object('type_id', ty, 'subject', 's', 'description', 'd', 'requester', jsonb_build_object('name', 'n'), 'answers', jsonb_build_object('student_id', 'x', 'topic', 'Refund')))) then raise exception 'FAIL 5: api create without person_ref'; end if;
  if not pg_temp.denied(format($q$select desk.api_create(%L, %L::jsonb)$q$, o1, jsonb_build_object('subject', 's', 'description', 'd', 'requester', jsonb_build_object('name', 'n', 'person_ref', 'P1')))) then raise exception 'FAIL 5: api create without type'; end if;
  if not pg_temp.denied(format($q$select desk.api_create(%L, %L::jsonb)$q$, o2, jsonb_build_object('type_id', ty, 'subject', 's', 'description', 'd', 'requester', jsonb_build_object('name', 'n', 'person_ref', 'P1')))) then raise exception 'FAIL 5: type of another organisation accepted'; end if;
  r := desk.api_create(o1, jsonb_build_object('type_id', ty, 'subject', 'Alice fee', 'description', 'd', 'requester', jsonb_build_object('name', 'Alice', 'email', 'alice@example.com', 'person_ref', 'ALICE', 'kind', 'student', 'verified', true),
        'answers', jsonb_build_object('student_id', 'A1', 'topic', 'Refund')));
  ref_a := r ->> 'ref';
  r := desk.api_create(o1, jsonb_build_object('type_id', ty, 'subject', 'Bob fee', 'description', 'd', 'requester', jsonb_build_object('name', 'Bob', 'email', 'bob@example.com', 'person_ref', 'BOB'),
        'answers', jsonb_build_object('student_id', 'B1', 'topic', 'Refund')));
  ref_b := r ->> 'ref';
  if (select requester_verified from desk.ticket where ref = ref_a and org_id = o1) is not true then raise exception 'FAIL 5: trusted caller verified flag'; end if;
  l := desk.api_list(o1, 'ALICE', null);
  if jsonb_array_length(l -> 'rows') <> 1 or l #>> '{rows,0,ref}' <> ref_a or (l #>> '{rows,0,token}') is null then raise exception 'FAIL 5: list by person %', l; end if;
  if l::text like '%Bob%' then raise exception 'FAIL 5: someone else''s ticket listed'; end if;
  l := desk.api_list(o1, null, 'Alice@Example.com');
  if jsonb_array_length(l -> 'rows') <> 1 then raise exception 'FAIL 5: list by verified email'; end if;
  l := desk.api_list(o1, null, 'bob@example.com');
  if jsonb_array_length(l -> 'rows') <> 0 then raise exception 'FAIL 5: unverified email matched'; end if;
  if not pg_temp.denied(format($q$select desk.api_list(%L, null, null)$q$, o1)) then raise exception 'FAIL 5: list without identity'; end if;
  if desk.api_list(o2, 'ALICE', null) -> 'rows' <> '[]'::jsonb then raise exception 'FAIL 5: list across organisations'; end if;
  -- paging
  for n in 1..3 loop
    perform desk.api_create(o1, jsonb_build_object('type_id', ty, 'subject', 'Alice more ' || n, 'description', 'd', 'requester', jsonb_build_object('name', 'Alice', 'person_ref', 'ALICE'), 'answers', jsonb_build_object('student_id', 'A1', 'topic', 'Refund')));
  end loop;
  l := desk.api_list(o1, 'ALICE', null, 2, 0);
  if jsonb_array_length(l -> 'rows') <> 2 or not (l ->> 'has_more')::boolean then raise exception 'FAIL 5: page 1 %', l; end if;
  l := desk.api_list(o1, 'ALICE', null, 2, 2);
  if jsonb_array_length(l -> 'rows') <> 2 or (l ->> 'has_more')::boolean then raise exception 'FAIL 5: page 2 %', l; end if;
  -- resolve: own ref in any form works; another person's, malformed or check-digit-broken do not
  if desk.api_resolve(o1, lower(replace(ref_a, '-', '')), 'ALICE', null) is null then raise exception 'FAIL 5: resolve own'; end if;
  if desk.api_resolve(o1, ref_a, 'BOB', null) is not null then raise exception 'FAIL 5: resolved someone else''s ref'; end if;
  if desk.api_resolve(o1, left(ref_a, length(ref_a) - 1) || ((right(ref_a, 1)::int + 1) % 10)::text, 'ALICE', null) is not null then raise exception 'FAIL 5: broken check digit accepted'; end if;
  if desk.api_resolve(o2, ref_a, 'ALICE', null) is not null then raise exception 'FAIL 5: resolved across organisations'; end if;
  -- anonymous: listed for the person through the private link, invisible to agents
  r := desk.api_create(o1, jsonb_build_object('type_id', ty_g, 'subject', 'Anon', 'description', 'secret details', 'anonymous', true, 'requester', jsonb_build_object('name', 'Alice', 'email', 'alice@example.com', 'person_ref', 'ALICE')));
  l := desk.api_list(o1, 'ALICE', null, 50, 0);
  if not exists (select 1 from jsonb_array_elements(l -> 'rows') x where x ->> 'ref' = r ->> 'ref') then raise exception 'FAIL 5: anonymous ticket not in the person''s list'; end if;
  if exists (select 1 from desk.ticket t where t.ref = r ->> 'ref' and (t.requester_person_ref is not null or t.requester_email is not null or t.requester_name <> 'Anonymous requester')) then raise exception 'FAIL 5: anonymous ticket identifies the person'; end if;
  if desk.api_resolve(o1, r ->> 'ref', 'ALICE', null) is null then raise exception 'FAIL 5: anonymous resolve'; end if;
  -- confidential list entries carry no subject
  r := desk.api_create(o1, jsonb_build_object('type_id', ty_c, 'subject', 'Top secret subject', 'description', 'd', 'requester', jsonb_build_object('name', 'Alice', 'person_ref', 'ALICE')));
  l := desk.api_list(o1, 'ALICE', null, 50, 0);
  if l::text like '%Top secret subject%' then raise exception 'FAIL 5: confidential subject in the list'; end if;
  -- every server entry point is closed to signed-in users
  if has_function_privilege('authenticated', 'desk.track_get(uuid)', 'execute') or has_function_privilege('authenticated', 'desk.api_list(uuid,text,text,integer,integer)', 'execute')
     or has_function_privilege('authenticated', 'desk.portal_submit(text,jsonb)', 'execute') or has_function_privilege('authenticated', 'desk.requester_auth(bigint,text)', 'execute')
     or has_function_privilege('authenticated', 'desk.track_attachment(uuid,bigint)', 'execute') or has_function_privilege('anon', 'desk.track_get(uuid)', 'execute') then raise exception 'FAIL 5: server entry point open'; end if;
end $$;
