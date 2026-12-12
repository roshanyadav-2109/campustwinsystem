-- Self-test for 0985 (official email domains + emailed tickets in My requests). Run rolled back:
--   SUPABASE_REF=... python scripts/dry-run.py supabase/migrations/0985_desk_official_email_match.sql scripts/test-0985.sql
-- Any failure raises 'FAIL ...'.
do $$
declare
  o1 uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); ux uuid := gen_random_uuid(); ul uuid := gen_random_uuid();
  code text; r jsonb; t_off bigint; t_gm bigint; t_conf bigint; t_other bigint; ref_off text; tok uuid; s text; n int; j jsonb; base jsonb;
begin
  insert into auth.users (id, email, aud, role) values (ua, 'qa-offdom-admin@example.com', 'authenticated', 'authenticated'),
    (ux, 'qa-offdom-agent@example.com', 'authenticated', 'authenticated');
  insert into core.organisation (id, name) values (o1, 'QA official domains');
  insert into core.subscription (org_id, product_code, status) values (o1, 'desk', 'active');
  insert into desk.settings (org_id, display_name, ref_prefix) values (o1, 'QA official domains', 'QOD');
  insert into desk.role_grant (org_id, user_id, role) values (o1, ua, 'desk_admin'), (o1, ux, 'agent');
  select public_code into code from desk.settings where org_id = o1;
  insert into desk.mail_alias (org_id, local_part, label) values (o1, 'qa-offdom-office', 'Office'), (o1, 'qa-offdom-conf', 'Confidential');
  update desk.mail_alias set confidential = true where local_part = 'qa-offdom-conf';

  -- 1. the setting: admin saves official domains, public domains are refused, agents cannot change it
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  s := public.desk_official_domains_set(o1, array['College.edu', '@students.college.edu']);
  if s is not null then raise exception 'FAIL 1: save refused: %', s; end if;
  if (public.desk_official_domains(o1) -> 'domains') <> '["college.edu","students.college.edu"]'::jsonb then raise exception 'FAIL 1: list %', public.desk_official_domains(o1); end if;
  foreach s in array array['gmail.com', 'yahoo.co.in', 'outlook.com', 'hotmail.com', 'icloud.com', 'rediffmail.com', 'ac.in'] loop
    if public.desk_official_domains_set(o1, array['college.edu', s]) is null then raise exception 'FAIL 1: public domain % accepted', s; end if;
  end loop;
  if public.desk_official_domains_set(o1, array['not a domain']) is null then raise exception 'FAIL 1: junk accepted'; end if;
  if (public.desk_official_domains(o1) -> 'domains') <> '["college.edu","students.college.edu"]'::jsonb then raise exception 'FAIL 1: a refused save changed the list'; end if;
  begin insert into desk.official_domain (org_id, domain) values (o1, 'gmail.com'); raise exception 'FAIL 1: table accepted gmail';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated')::text, true);
  if public.desk_official_domains_set(o1, array['x.edu']) is null then raise exception 'FAIL 1: agent changed the list'; end if;
  perform set_config('request.jwt.claims', '', true);

  -- 2. mail from an official address, a Gmail address, and a confidential mail from an official address
  base := jsonb_build_object('to_local', 'qa-offdom-office', 'from_name', 'X', 'subject', 'Need a letter', 'body_text', 'Please help', 'body_trimmed', 'Please help',
    'headers', '{}'::jsonb, 'auth', '{"spf":"pass","dkim":"pass","dmarc":"pass"}'::jsonb, 'attachments', '[]'::jsonb);
  r := desk.mail_ingest(base || '{"message_id":"od1@x","from_address":"Stu.One@college.edu","body_hash":"a1"}');
  select ticket_id into t_off from desk.mail_message where org_id = o1 and message_id = 'od1@x';
  r := desk.mail_ingest(base || '{"message_id":"od2@x","from_address":"stu.two@gmail.com","body_hash":"a2"}');
  select ticket_id into t_gm from desk.mail_message where org_id = o1 and message_id = 'od2@x';
  r := desk.mail_ingest((base - 'to_local') || '{"to_local":"qa-offdom-conf","message_id":"od3@x","from_address":"stu.one@college.edu","body_hash":"a3","subject":"Private matter"}');
  select ticket_id into t_conf from desk.mail_message where org_id = o1 and message_id = 'od3@x';
  r := desk.mail_ingest(base || '{"message_id":"od4@x","from_address":"someone.else@college.edu","body_hash":"a4"}');
  select ticket_id into t_other from desk.mail_message where org_id = o1 and message_id = 'od4@x';
  if t_off is null or t_gm is null or t_conf is null or t_other is null then raise exception 'FAIL 2: tickets not created'; end if;
  if not (select confidential from desk.ticket where id = t_conf) then raise exception 'FAIL 2: confidential alias ticket not confidential'; end if;
  select ref into ref_off from desk.ticket where id = t_off;

  -- 3. the official sender has NO login yet: the match is by address, so the tickets are already theirs (read time)
  if exists (select 1 from auth.users where lower(email) = 'stu.one@college.edu') then raise exception 'FAIL 3: setup'; end if;
  j := desk.api_list_mine(o1, null, 'stu.one@college.edu');
  if jsonb_array_length(j -> 'rows') <> 2 then raise exception 'FAIL 3: expected 2 tickets, got %', j; end if;
  -- 3b. a login created later sees the same, by exact address only
  insert into auth.users (id, email, aud, role) values (ul, 'Stu.One@college.edu', 'authenticated', 'authenticated');
  j := desk.api_list_mine(o1, null, (select lower(email) from auth.users where id = ul));
  if jsonb_array_length(j -> 'rows') <> 2 then raise exception 'FAIL 3b: login created later does not see them: %', j; end if;
  -- the other person at the same domain sees only their own; a near-miss address sees nothing
  if jsonb_array_length(desk.api_list_mine(o1, null, 'someone.else@college.edu') -> 'rows') <> 1 then raise exception 'FAIL 3c: other person'; end if;
  if jsonb_array_length(desk.api_list_mine(o1, null, 'stu.on@college.edu') -> 'rows') <> 0 then raise exception 'FAIL 3c: near-miss address matched'; end if;
  if jsonb_array_length(desk.api_list_mine(o1, null, 'stu.one@students.college.edu') -> 'rows') <> 0 then raise exception 'FAIL 3c: other domain matched'; end if;

  -- 4. public-domain sender: never, even when the address is a login address and even when an agent links the ticket to a person
  insert into auth.users (id, email, aud, role) values (gen_random_uuid(), 'stu.two@gmail.com', 'authenticated', 'authenticated') on conflict do nothing;
  if jsonb_array_length(desk.api_list_mine(o1, null, 'stu.two@gmail.com') -> 'rows') <> 0 then raise exception 'FAIL 4: gmail ticket shown by address'; end if;
  update desk.ticket set requester_person_ref = 'campustwin:student:99' where id = t_gm;
  if jsonb_array_length(desk.api_list_mine(o1, 'campustwin:student:99', 'stu.two@gmail.com') -> 'rows') <> 0 then raise exception 'FAIL 4: gmail ticket shown by manual link'; end if;
  if desk.api_resolve_mine(o1, (select ref from desk.ticket where id = t_gm), 'campustwin:student:99', 'stu.two@gmail.com') is not null then raise exception 'FAIL 4: gmail ticket opened'; end if;
  -- even if the domain were somehow on the list, a public domain does not match (belt and braces)
  -- (0988: the list lives on the account; desk.official_domain is a view over core.official_domain)
  for s in select conname from pg_constraint where conrelid = 'core.official_domain'::regclass and contype = 'c' loop
    execute format('alter table core.official_domain drop constraint %I', s);
  end loop;
  insert into core.official_domain (account_id, domain) values (core.account_of_org(o1), 'gmail.com');
  if jsonb_array_length(desk.api_list_mine(o1, null, 'stu.two@gmail.com') -> 'rows') <> 0 then raise exception 'FAIL 4: gmail matched through a bad list row'; end if;
  delete from core.official_domain where domain = 'gmail.com';
  -- tickets made from the product by a person are still theirs by person link (not email tickets)
  insert into desk.ticket (org_id, number, subject, description, requester_name, requester_email, source, requester_person_ref)
  values (o1, 0, 'QA from product', 'd', 'P', 'p@gmail.com', 'api', 'campustwin:student:55') returning id into n;
  if jsonb_array_length(desk.api_list_mine(o1, 'campustwin:student:55', 'p@gmail.com') -> 'rows') <> 1 then raise exception 'FAIL 4: own product ticket hidden'; end if;

  -- 5. the person sees status and the office's public reply, never the internal note; confidential shows no subject in the list
  insert into desk.message (org_id, ticket_id, author_kind, author_name, body, internal, via) values (o1, t_off, 'agent', 'QA Agent', 'QA internal only', true, 'agent');
  insert into desk.message (org_id, ticket_id, author_kind, author_name, body, internal, via) values (o1, t_off, 'agent', 'QA Agent', 'QA public answer', false, 'agent');
  tok := desk.api_resolve_mine(o1, ref_off, null, 'stu.one@college.edu');
  if tok is null then raise exception 'FAIL 5: owner cannot open the ticket'; end if;
  j := desk.track_get(tok);
  if j::text like '%QA internal only%' then raise exception 'FAIL 5: internal note shown'; end if;
  if j::text not like '%QA public answer%' then raise exception 'FAIL 5: public reply missing'; end if;
  -- reply joins the same ticket
  n := (select count(*) from desk.ticket where org_id = o1);
  perform desk.track_reply(tok, 'QA my reply', null);
  if (select count(*) from desk.ticket where org_id = o1) <> n or not exists (select 1 from desk.message where ticket_id = t_off and body = 'QA my reply' and author_kind = 'requester') then
    raise exception 'FAIL 5: reply did not join the ticket';
  end if;

  -- 6. confidential: only the exact sender; another official address cannot open it
  if desk.api_resolve_mine(o1, (select ref from desk.ticket where id = t_conf), null, 'stu.one@college.edu') is null then raise exception 'FAIL 6: sender cannot open own confidential ticket'; end if;
  if desk.api_resolve_mine(o1, (select ref from desk.ticket where id = t_conf), null, 'someone.else@college.edu') is not null then raise exception 'FAIL 6: another person opened it'; end if;
  if desk.api_resolve_mine(o1, (select ref from desk.ticket where id = t_off), null, 'someone.else@college.edu') is not null then raise exception 'FAIL 6: another person opened a ticket'; end if;
  if exists (select 1 from jsonb_array_elements(desk.api_list_mine(o1, null, 'stu.one@college.edu') -> 'rows') e where (e ->> 'confidential')::boolean and e ->> 'subject' is not null) then
    raise exception 'FAIL 6: confidential subject in the list';
  end if;

  -- 7. a domain removed from the list stops matching at once
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  if public.desk_official_domains_set(o1, array['students.college.edu']) is not null then raise exception 'FAIL 7: save'; end if;
  perform set_config('request.jwt.claims', '', true);
  if jsonb_array_length(desk.api_list_mine(o1, null, 'stu.one@college.edu') -> 'rows') <> 0 then raise exception 'FAIL 7: removed domain still matches'; end if;

  -- 8. internal helpers are not callable by signed-in users
  if has_function_privilege('authenticated', 'desk.api_list_mine(uuid, text, text, integer, integer)', 'execute')
     or has_function_privilege('authenticated', 'desk._official_email(uuid, text)', 'execute')
     or has_function_privilege('authenticated', 'core.desk_my_mail(text, uuid)', 'execute')
     or has_function_privilege('anon', 'public.desk_official_domains_set(uuid, text[])', 'execute') then
    raise exception 'FAIL 8: a helper is callable';
  end if;
  raise notice '0985 ok';
end $$;
