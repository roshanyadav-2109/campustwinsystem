-- Self-test for 0404 (company CRM). Run: python scripts/dry-run.py supabase/migrations/0404_plc_company_crm.sql scripts/test-0404.sql
-- Rolled back; any failure raises 'FAIL ...'.
do $$
declare
  uh uuid := gen_random_uuid(); uc uuid := gen_random_uuid(); ucs uuid := gen_random_uuid(); uv uuid := gen_random_uuid(); ux uuid := gen_random_uuid(); un uuid := gen_random_uuid();
  o1 uuid := gen_random_uuid(); o2 uuid := gen_random_uuid();
  c1 bigint; c2 bigint; cx bigint; t1 bigint; i1 bigint; f1 bigint; n int; j jsonb; k text;
begin
  insert into auth.users (id, email, aud, role, email_confirmed_at, raw_app_meta_data) values
    (uh, 'qa-plcc-head@example.com', 'authenticated', 'authenticated', now(), '{}'),
    (uc, 'qa-plcc-coord@example.com', 'authenticated', 'authenticated', now(), '{}'),
    (ucs, 'qa-plcc-coordscoped@example.com', 'authenticated', 'authenticated', now(), '{}'),
    (uv, 'qa-plcc-viewer@example.com', 'authenticated', 'authenticated', now(), '{}'),
    (ux, 'qa-plcc-other@example.com', 'authenticated', 'authenticated', now(), '{}'),
    (un, 'qa-plcc-nobody@example.com', 'authenticated', 'authenticated', now(), '{}');
  insert into core.organisation (id, name) values (o1, 'Sample — placement C'), (o2, 'Sample — placement C other');
  insert into core.subscription (org_id, product_code, status) values (o1, 'placement', 'active'), (o2, 'placement', 'active');
  insert into plc.settings (org_id) values (o1), (o2);
  insert into plc.role_grant (org_id, user_id, role, scope) values
    (o1, uh, 'tpo_head', '{}'), (o1, uc, 'coordinator', '{}'), (o1, uv, 'viewer', '{}'), (o2, ux, 'tpo_head', '{}');

  -- 1. head adds companies, contacts, notes; validation
  perform set_config('request.jwt.claims', json_build_object('sub', uh, 'role', 'authenticated')::text, true);
  set local role authenticated;
  c1 := plc.company_save(o1, null, '{"name":"Acme Tech","sector":"IT","tier":"dream","website":"https://acme.example"}');
  c2 := plc.company_save(o1, null, '{"name":"Beta Corp"}');
  begin perform plc.company_save(o1, null, '{"name":" acme tech "}'); raise exception 'FAIL 1: duplicate name accepted';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform plc.company_save(o1, null, '{"name":""}'); raise exception 'FAIL 1: empty name accepted';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform plc.company_save(o1, null, '{"name":"X","owner_user":"' || un || '"}'); raise exception 'FAIL 1: outside owner accepted';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform plc.company_save(o1, c2, '{"name":"Beta Corp","status":"blacklisted"}'); raise exception 'FAIL 1: blacklist without reason';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  if (select owner_user from plc.company where id = c1) <> uh then raise exception 'FAIL 1: owner default'; end if;
  perform plc.company_save(o1, c1, '{"name":"Acme Tech","sector":"Software"}');   -- owner kept when omitted
  if (select owner_user from plc.company where id = c1) is distinct from uh then raise exception 'FAIL 1: owner cleared on edit'; end if;
  t1 := plc.contact_save(c1, '{"name":"Ravi HR","email":"Ravi@Acme.example","is_primary":true}');
  perform plc.contact_save(c1, '{"name":"Second","is_primary":true}');
  if (select count(*) from plc.contact where company_id = c1 and is_primary) <> 1 then raise exception 'FAIL 1: two primary contacts'; end if;
  if (select email from plc.contact where id = t1) <> 'ravi@acme.example' then raise exception 'FAIL 1: email not lowered'; end if;
  i1 := plc.interaction_add(c1, 'call', 'Spoke about the 2027 drive', current_date, current_date + 2);
  perform plc.interaction_add(c2, 'mail', 'Sent brochure', current_date - 10, current_date - 1);
  select count(*) into n from plc.followups_due(o1, 7);
  if n <> 2 then raise exception 'FAIL 1: follow-ups due % (expected 2)', n; end if;
  perform plc.interaction_add(c1, 'visit', 'Visited office', current_date, null);   -- closes the open follow-up of c1
  select count(*) into n from plc.followups_due(o1, 7);
  if n <> 1 then raise exception 'FAIL 1: follow-up not closed by new note (%)', n; end if;
  f1 := plc.company_file_add(c1, 'mou', 'MoU 2026', 'placement/' || o1 || '/company/' || c1 || '/' || gen_random_uuid() || '.pdf', 'application/pdf', 1000, null);
  begin perform plc.company_file_add(c1, 'mou', 'Bad', 'placement/' || o2 || '/company/' || c1 || '/x.pdf', 'application/pdf', 1000, null); raise exception 'FAIL 1: foreign key prefix accepted';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform plc.company_file_add(c1, 'mou', 'Big', 'placement/' || o1 || '/company/' || c1 || '/y.pdf', 'application/pdf', 6000000, null); raise exception 'FAIL 1: oversized file accepted';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  j := plc.company_file_key(f1);
  if j ->> 'key' is null then raise exception 'FAIL 1: head cannot read file key'; end if;
  if not exists (select 1 from plc.access_event where org_id = o1 and entity = 'company_file') then raise exception 'FAIL 1: file view not logged'; end if;
  select count(*) into n from plc.company_list(o1, null, 'acm', 100, 0);
  if n <> 1 then raise exception 'FAIL 1: search found %', n; end if;
  j := plc.company_history(c1);
  if j is null or not (j ? 'by_year') then raise exception 'FAIL 1: history'; end if;
  -- blacklist needs the head and a reason
  begin perform plc.company_blacklist(c2, true, 'no'); raise exception 'FAIL 1: short reason';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform plc.company_blacklist(c2, true, 'Did not honour offers in 2025');
  if (select status from plc.company where id = c2) <> 'blacklisted' then raise exception 'FAIL 1: not blacklisted'; end if;
  begin perform plc.company_save(o1, c2, '{"name":"Beta Corp","status":"active"}'); raise exception 'FAIL 1: blacklist lifted by save';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  -- direct writes are closed
  begin insert into plc.company (org_id, name) values (o1, 'Direct'); raise exception 'FAIL 1: direct insert';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;

  -- 2. scoped coordinator sees and changes only listed companies
  insert into plc.role_grant (org_id, user_id, role, scope) values (o1, ucs, 'coordinator', jsonb_build_object('companies', jsonb_build_array(c1)));
  insert into plc.role_grant (org_id, user_id, role, scope) values (o1, ucs, 'viewer', '{}');
  perform set_config('request.jwt.claims', json_build_object('sub', ucs, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from plc.company where org_id = o1;
  if n <> 1 then raise exception 'FAIL 2: scoped coordinator sees % companies', n; end if;
  perform plc.contact_save(c1, '{"name":"Scoped add"}');
  begin perform plc.contact_save(c2, '{"name":"Out of scope"}'); raise exception 'FAIL 2: wrote out of scope';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform plc.company_blacklist(c1, true, 'Coordinator tries'); raise exception 'FAIL 2: coordinator blacklisted';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;

  -- 3. unscoped coordinator writes all; viewer reads all, writes nothing
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true);
  set local role authenticated;
  cx := plc.company_save(o1, null, '{"name":"Gamma Ltd"}');
  perform plc.interaction_add(c1, 'note', 'Coordinator note', null, null);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uv, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from plc.company where org_id = o1;
  if n <> 3 then raise exception 'FAIL 3: viewer sees %', n; end if;
  begin perform plc.company_save(o1, null, '{"name":"Viewer Co"}'); raise exception 'FAIL 3: viewer added company';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform plc.contact_delete(t1); raise exception 'FAIL 3: viewer deleted contact';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;

  -- 4. cross-org and strangers
  perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from plc.company where org_id = o1;
  if n <> 0 then raise exception 'FAIL 4: other org reads companies'; end if;
  select count(*) into n from plc.contact where org_id = o1;
  if n <> 0 then raise exception 'FAIL 4: other org reads contacts'; end if;
  if plc.company_file_key(f1) is not null then raise exception 'FAIL 4: other org reads file key'; end if;
  if plc.company_history(c1) is not null then raise exception 'FAIL 4: other org reads history'; end if;
  begin perform plc.contact_save(c1, '{"name":"Intruder"}'); raise exception 'FAIL 4: other org wrote contact';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  select count(*) into n from plc.company_list(o1, null, null, 100, 0);
  if n <> 0 then raise exception 'FAIL 4: other org lists companies'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', un, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from plc.interaction where org_id = o1;
  if n <> 0 then raise exception 'FAIL 4: stranger reads notes'; end if;
  reset role;

  -- 5. removing a file returns its key; audit rows exist for every C table; anon cannot run anything
  perform set_config('request.jwt.claims', json_build_object('sub', uh, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if plc.company_file_key(o1, f1) is null or plc.company_file_key(o2, f1) is not null then raise exception 'FAIL 5: download key contract'; end if;
  k := plc.company_file_remove(f1);
  perform plc.company_file_purge_queue(o1, k, 'test');
  if cardinality(plc.company_file_purge_due(o1)) <> 1 then raise exception 'FAIL 5: purge queue'; end if;
  perform plc.company_file_purge_done(o1, array[k], null);
  if k not like 'placement/' || o1 || '/company/%' then raise exception 'FAIL 5: remove key'; end if;
  reset role;
  if not exists (select 1 from plc.audit_event where org_id = o1 and entity = 'company') or not exists (select 1 from plc.audit_event where org_id = o1 and entity = 'contact') then
    raise exception 'FAIL 5: audit rows missing';
  end if;
  select count(*) into n from pg_class c where c.relnamespace = 'plc'::regnamespace and c.relname in ('company', 'contact', 'interaction', 'company_file')
     and not exists (select 1 from pg_trigger t where t.tgrelid = c.oid and t.tgname = 'audit_change');
  if n <> 0 then raise exception 'FAIL 5: % C tables without audit', n; end if;
  if has_function_privilege('anon', 'plc.company_save(uuid,bigint,jsonb)', 'execute') or has_function_privilege('anon', 'plc.academic_year_of(date)', 'execute')
     or has_function_privilege('authenticated', 'plc._c_company_write(uuid,bigint)', 'execute') then
    raise exception 'FAIL 5: function grants too wide';
  end if;
  if plc.academic_year_of('2026-06-01') <> '2026-27' or plc.academic_year_of('2027-05-31') <> '2026-27' then raise exception 'FAIL 5: academic year'; end if;
  raise notice 'test-0404 OK';
end $$;
