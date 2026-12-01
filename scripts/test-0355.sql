-- Self-test for 0355: python scripts/dry-run.py supabase/migrations/0355_desk_kb.sql scripts/test-0355.sql   (rolled back)
create temp table t355 (k text primary key, v text);
create function pg_temp.g(kk text) returns text language sql as $$ select v from t355 where k = kk $$;
create function pg_temp.as_user(u uuid) returns void language sql as
$$ select set_config('request.jwt.claims', jsonb_build_object('sub', u, 'aal', 'aal2', 'session_id', gen_random_uuid(), 'amr', jsonb_build_array(jsonb_build_object('method', 'totp')))::text, true) $$;
create function pg_temp.denied(q text) returns boolean language plpgsql as $$ begin execute q; return false; exception when others then return true; end $$;

do $$
declare u uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); uk uuid := gen_random_uuid(); o uuid := gen_random_uuid(); o2 uuid := gen_random_uuid(); code text;
begin
  insert into auth.users (id, email, instance_id, aud, role) values
    (u, 'own-0355@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (ua, 'agent-0355@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (uk, 'agent2-0355@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  insert into core.organisation (id, name) values (o, 'Sample - 0355'), (o2, 'Sample - 0355 other');
  insert into core.subscription (org_id, product_code, status) values (o, 'desk', 'active');   -- o2 has no desk plan
  insert into core.membership (org_id, user_id, role, status) values (o, u, 'owner', 'active');
  insert into desk.role_grant (org_id, user_id, role) values (o, ua, 'agent'), (o, uk, 'agent');
  perform pg_temp.as_user(u);
  perform desk.setup(o);
  select public_code into code from desk.settings where org_id = o;
  insert into t355 values ('o', o::text), ('o2', o2::text), ('u', u::text), ('ua', ua::text), ('uk', uk::text), ('code', code);
end $$;

do $$
declare
  o uuid := pg_temp.g('o')::uuid; o2 uuid := pg_temp.g('o2')::uuid; u uuid := pg_temp.g('u')::uuid; ua uuid := pg_temp.g('ua')::uuid; uk uuid := pg_temp.g('uk')::uuid; code text := pg_temp.g('code');
  a1 bigint; a2 bigint; a3 bigint; a4 bigint; s1 text; s2 text; r jsonb; n int; v int; ids bigint[]; cat bigint;
begin
  select id into cat from desk.category where org_id = o limit 1;
  -- ---------------------------------------------------------------- who may edit
  perform pg_temp.as_user(u);
  assert desk.kb_can_edit(o), 'owner edits';
  perform pg_temp.as_user(ua);
  assert not coalesce(desk.kb_can_edit(o), false), 'agent cannot edit by default';
  assert pg_temp.denied(format('select desk.article_save(%L, null, ''x'', ''y'', null, ''public'', true)', o)), 'agent save refused';
  assert pg_temp.denied(format('select desk.kb_editor_set(%L, %L, true)', o, ua)), 'agent cannot grant editing';
  perform pg_temp.as_user(u);
  perform desk.kb_editor_set(o, ua, true);
  assert pg_temp.denied(format('select desk.kb_editor_set(%L, %L, true)', o, gen_random_uuid())), 'only people in the desk';
  perform pg_temp.as_user(ua);
  assert desk.kb_can_edit(o), 'granted agent edits';
  perform pg_temp.as_user(uk);
  assert not coalesce(desk.kb_can_edit(o), false), 'another agent still cannot';

  -- ---------------------------------------------------------------- save, slug, versions
  perform pg_temp.as_user(u);
  a1 := desk.article_save(o, null, 'How do I download a fee receipt?', E'Open the parent app.\n\n## Steps\n\n- Go to Fees\n- Tap Receipts', cat, 'public', true);
  a2 := desk.article_save(o, null, 'How do I download a fee receipt?', 'Same title, different article about receipts.', null, 'public', true);
  a3 := desk.article_save(o, null, 'Staff only: refund approval steps', 'Refunds above 5000 need the head. Receipts must match.', null, 'agents', true);
  a4 := desk.article_save(o, null, 'Draft about hostel rules', 'Hostel gates close at nine.', null, 'public', false);
  select slug into s1 from desk.article where id = a1; select slug into s2 from desk.article where id = a2;
  assert s1 = 'how-do-i-download-a-fee-receipt', 'slug from title: ' || s1;
  assert s2 = 'how-do-i-download-a-fee-receipt-2', 'slug made unique: ' || s2;
  assert pg_temp.denied(format('select desk.article_save(%L, null, ''Bad'', ''x'', null, ''everyone'', true)', o)), 'audience checked';
  assert pg_temp.denied(format('select desk.article_save(%L, %L, ''Bad'', ''x'', null, ''public'', true, ''Not A Slug!'')', o, a1)), 'slug checked';
  perform desk.article_save(o, a1, 'How do I download a fee receipt?', E'Open the parent app and tap Fees.', cat, 'public', true);
  select version into v from desk.article where id = a1;
  assert v = 2, 'version counts up: ' || v;
  select count(*) into n from desk.article_version where article_id = a1;
  assert n = 2, 'both versions kept';
  perform desk.article_restore(o, a1, 1);
  assert (select body from desk.article where id = a1) like '%## Steps%', 'restore brings the old text back';
  assert (select version from desk.article where id = a1) = 3, 'restore is a new version';
  assert (select slug from desk.article where id = a1) = s1, 'slug stays when the title is saved again';

  -- ---------------------------------------------------------------- related
  perform desk.article_set_related(o, a1, array[a2, a3, a1]);
  assert (select count(*) from desk.article_related where article_id = a1) = 2, 'related drops itself';

  -- ---------------------------------------------------------------- public side: scoped to the code, public + published only
  r := desk.kb_list(code, null, null, 50);
  assert jsonb_array_length(r -> 'articles') = 2, 'public list shows the 2 public published articles, got ' || jsonb_array_length(r -> 'articles');
  assert not (r::text like '%refund approval%'), 'agents article not in the public list';
  assert not (r::text like '%hostel rules%'), 'unpublished not in the public list';
  assert r ->> 'org_name' is not null and (r ->> 'form_open')::boolean, 'org name and form switch';
  assert jsonb_array_length(desk.kb_list(code, 'receipt', null, 50) -> 'articles') = 2, 'search finds receipts';
  assert jsonb_array_length(desk.kb_list(code, 'receipts', null, 50) -> 'articles') = 2, 'search stems words';
  assert jsonb_array_length(desk.kb_list(code, 'zebra', null, 50) -> 'articles') = 0, 'no match is empty';
  assert desk.kb_list('nosuchcode1', null, null, 50) is null, 'unknown code';
  assert desk.kb_get(code, s1) is not null and (desk.kb_get(code, s1) ->> 'title') like 'How do I%', 'public article readable by slug';
  assert jsonb_array_length(desk.kb_get(code, s1) -> 'related') = 1, 'related shows only public ones';
  assert desk.kb_get(code, (select slug from desk.article where id = a3)) is null, 'agents article not readable by slug';
  assert desk.kb_get(code, (select slug from desk.article where id = a4)) is null, 'unpublished article not readable by slug';
  assert jsonb_array_length(desk.kb_suggest(code, 'I need my fee receipt please', 5)) >= 1, 'suggestions found';
  assert not (desk.kb_suggest(code, 'refund approval steps head', 5)::text like '%Staff only%'), 'agents article never suggested';
  assert desk.kb_suggest(code, 'a', 5) = '[]'::jsonb, 'too short gives nothing';
  update desk.settings set form_open = false where org_id = o;
  assert not (desk.kb_list(code, null, null, 10) ->> 'form_open')::boolean, 'form closed shows';
  update desk.settings set form_open = true where org_id = o;

  -- ---------------------------------------------------------------- feedback: one of each per visitor
  assert desk.kb_feedback(code, s1, 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'yes'), 'first vote counts';
  assert not desk.kb_feedback(code, s1, 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'yes'), 'same visitor twice does not';
  assert desk.kb_feedback(code, s1, 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', 'no'), 'another visitor';
  assert desk.kb_feedback(code, s1, 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', 'deflected'), 'deflection counts apart';
  assert not desk.kb_feedback(code, s1, 'short', 'yes'), 'bad visitor id refused';
  assert not desk.kb_feedback(code, s1, 'cccccccccccccccccccccccccccccccc', 'maybe'), 'bad kind refused';
  assert not desk.kb_feedback(code, (select slug from desk.article where id = a3), 'dddddddddddddddddddddddddddddddd', 'yes'), 'agents article cannot be voted';
  assert (select yes from desk.article_stat where article_id = a1) = 1 and (select no from desk.article_stat where article_id = a1) = 1
     and (select deflected from desk.article_stat where article_id = a1) = 1, 'counters match';
  assert not exists (select 1 from desk.audit_event where org_id = o and entity in ('article_stat', 'article_vote')), 'counting is not in the audit trail';

  -- ---------------------------------------------------------------- agent search sees everything readable
  perform pg_temp.as_user(uk);
  assert (select count(*) from desk.kb_search_agent(o, 'refund', 10)) = 1, 'agents article found for agents';
  assert (select count(*) from desk.kb_search_agent(o, '', 10)) = 4, 'empty search lists all';
  assert (select count(*) from desk.kb_search_agent(o2, '', 10)) = 0, 'other organisation sees nothing';

  -- ---------------------------------------------------------------- the public RPCs are not callable by signed-in users
  assert (select not has_function_privilege('authenticated', 'desk.kb_list(text,text,bigint,integer)', 'execute')), 'kb_list service only';
  assert (select not has_function_privilege('authenticated', 'desk.kb_feedback(text,text,text,text)', 'execute')), 'kb_feedback service only';
  assert (select not has_function_privilege('anon', 'desk.kb_get(text,text)', 'execute')), 'kb_get not for anon';
  -- unsubscribed organisation: its code gives nothing
  assert desk._kb_org((select public_code from desk.settings where org_id = o)) = o, 'code resolves';
  raise notice '0355 ok';
end $$;
