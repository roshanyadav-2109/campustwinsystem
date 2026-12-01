-- Self-test for 0384 (Desk C2, H1, M1). python scripts/dry-run.py supabase/migrations/0384_desk_merge_mail_insert_guards.sql scripts/test-0384.sql
do $$
declare
  o1 uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); ua uuid := gen_random_uuid();
  tpub bigint; tb bigint; tc bigint; tok uuid; j jsonb; r jsonb; n int; base jsonb;
begin
  insert into auth.users (id, email, aud, role) values (ug, 'qa-desk84-agent@example.com', 'authenticated', 'authenticated'), (ua, 'qa-desk84-admin@example.com', 'authenticated', 'authenticated');
  insert into core.organisation (id, name) values (o1, 'Sample — desk 84');
  insert into core.subscription (org_id, product_code, status) values (o1, 'desk', 'active');
  insert into desk.settings (org_id, display_name, ref_prefix) values (o1, 'Sample — desk 84', 'SMX');
  insert into desk.role_grant (org_id, user_id, role) values (o1, ug, 'agent'), (o1, ua, 'desk_admin');

  -- M1: direct insert by an agent cannot forge fields
  perform set_config('request.jwt.claims', json_build_object('sub', ug, 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into desk.ticket (org_id, subject, description, requester_name, requester_email, source, requester_verified, created_at, number)
  values (o1, 'Forged', 'x', 'Victim', 'victim84@example.com', 'email', true, now() - interval '30 days', 0) returning id into tpub;
  insert into desk.ticket (org_id, subject, description, requester_name, number) values (o1, 'Plain B', 'x', 'B', 0) returning id into tb;
  reset role;
  if (select source from desk.ticket where id = tpub) <> 'agent' or (select requester_verified from desk.ticket where id = tpub)
     or (select created_at from desk.ticket where id = tpub) < now() - interval '1 minute' then raise exception 'FAIL 1 forged ticket fields kept'; end if;

  -- C2: an agent cannot set merged_into directly
  insert into desk.ticket (org_id, subject, description, requester_name, number, confidential) values (o1, 'Secret case', 'x', 'S', 0, true) returning id into tc;
  perform set_config('request.jwt.claims', json_build_object('sub', ug, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin update desk.ticket set merged_into = tc where id = tb; raise exception 'FAIL 2 direct merged_into allowed';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;

  -- track_get never follows to a confidential case or another organisation
  update desk.ticket set merged_into = tc where id = tb;   -- as if it got there some other way
  select public_token into tok from desk.ticket where id = tb;
  j := desk.track_get(tok);
  if j ->> 'merged_into_token' is not null then raise exception 'FAIL 3 track_get followed to a confidential case'; end if;
  update desk.ticket set merged_into = tb where id = tpub;
  update desk.ticket set merged_into = null where id = tb;
  select public_token into tok from desk.ticket where id = tpub;
  if desk.track_get(tok) ->> 'merged_into_token' is null then raise exception 'FAIL 4 normal merge no longer followed'; end if;

  -- H1: confidential alias mail is checked like any other
  insert into desk.mail_alias (org_id, local_part, label) values (o1, 'sample-icc84', 'Internal committee');
  update desk.mail_alias set confidential = true where local_part = 'sample-icc84';
  base := jsonb_build_object('to_local', 'sample-icc84', 'from_address', 'victim84@example.com', 'from_name', 'V', 'subject', 'Complaint',
    'body_text', 'help', 'body_trimmed', 'help', 'headers', '{}'::jsonb, 'auth', '{"spf":"pass","dkim":"pass","dmarc":"pass"}'::jsonb, 'body_hash', 'h84', 'attachments', '[]'::jsonb);
  r := desk.mail_ingest(base || '{"message_id":"c1@x","auth":{"spf":"fail","dkim":"pass","dmarc":"fail"}}'::jsonb);
  if r ->> 'disposition' <> 'held' then raise exception 'FAIL 5 forged confidential mail not held: %', r; end if;
  r := desk.mail_ingest(base || '{"message_id":"c2@x","from_name":"ceo@bank.com","body_hash":"h85"}'::jsonb);
  if r ->> 'disposition' <> 'held' then raise exception 'FAIL 6 display-name trick not held: %', r; end if;
  r := desk.mail_ingest(base || '{"message_id":"c3@x","headers":{"spamFlag":"YES"},"body_hash":"h86"}'::jsonb);
  if r ->> 'disposition' <> 'held' then raise exception 'FAIL 7 spam not held: %', r; end if;
  r := desk.mail_ingest(base || '{"message_id":"c4@x","body_hash":"h87"}'::jsonb);
  if r ->> 'disposition' <> 'delivered' then raise exception 'FAIL 8 clean confidential mail not delivered: %', r; end if;
  select ticket_id into tc from desk.mail_message where message_id = 'c4@x';
  -- threading into the confidential case: unsigned + failing DMARC/DKIM is held; the signed reply address is accepted
  r := desk.mail_ingest(base || jsonb_build_object('message_id', 'c5@x', 'in_reply_to', 'c4@x', 'body_hash', 'h88', 'auth', '{"spf":"pass","dkim":"none","dmarc":"none"}'::jsonb));
  if r ->> 'disposition' <> 'held' then raise exception 'FAIL 9 unauthenticated reply into confidential case not held: %', r; end if;
  r := desk.mail_ingest(base || jsonb_build_object('message_id', 'c6@x', 'reply_ticket_id', tc, 'body_hash', 'h89', 'auth', '{"spf":"none","dkim":"none","dmarc":"none"}'::jsonb));
  if r ->> 'disposition' <> 'delivered' then raise exception 'FAIL 10 signed reply address refused: %', r; end if;
  -- held confidential mail is not visible to an ordinary agent
  perform set_config('request.jwt.claims', json_build_object('sub', ug, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from desk.mail_message where message_id in ('c1@x', 'c2@x', 'c3@x');
  reset role;
  if n <> 0 then raise exception 'FAIL 11 agent sees held confidential mail (%)', n; end if;
  raise notice 'test-0384 OK';
end $$;
