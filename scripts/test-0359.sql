-- Self-test for 0359 (ticket events write outbox rows). Run through:
--   SUPABASE_REF=uiakimzaixtfcklqlwqz python scripts/dry-run.py supabase/migrations/0357_desk_mail_inbound.sql supabase/migrations/0358_desk_mail_outbound_templates.sql supabase/migrations/0359_desk_mail_hooks.sql scripts/test-0359.sql
-- Rolled back. Any failure raises 'FAIL ...'.
do $$
declare
  o1 uuid := gen_random_uuid(); r jsonb; t1 bigint; t2 bigint; t3 bigint; t4 bigint; n int; k text; st text; v_payload jsonb;
begin
  insert into core.organisation (id, name) values (o1, 'Sample — desk F3');
  insert into core.subscription (org_id, product_code, status) values (o1, 'desk', 'active');
  insert into desk.settings (org_id, display_name, ref_prefix) values (o1, 'Sample — desk F3', 'SMK');

  -- 1. a new request with an email gets an acknowledgement row, even while the sender is off (never claimed as sent)
  r := desk._create_ticket(o1, '{"source":"web","subject":"Fee query","description":"Please help","requester":{"name":"Asha","email":"asha@example.com"}}', null);
  t1 := (r ->> 'id')::bigint;
  select template_key, status, payload into k, st, v_payload from desk.mail_outbox where ticket_id = t1 and dedupe_key = 'ack:' || t1;
  if k <> 'ack' or st <> 'not_sent' or v_payload ->> 'ref' is distinct from (select ref from desk.ticket where id = t1) or v_payload ->> 'token' is null then raise exception 'FAIL 1: ack row % % %', k, st, v_payload; end if;
  -- no email, anonymous, import: nothing
  r := desk._create_ticket(o1, '{"source":"web","subject":"No mail","description":"x","requester":{"name":"Bob"}}', null);
  if exists (select 1 from desk.mail_outbox where ticket_id = (r ->> 'id')::bigint) then raise exception 'FAIL 1: mail for a ticket without an address'; end if;
  r := desk._create_ticket(o1, '{"source":"import","source_product":"hr","source_ref":"1","subject":"Imp","description":"x","requester":{"name":"Imp","email":"imp@example.com"}}', null);
  if exists (select 1 from desk.mail_outbox where ticket_id = (r ->> 'id')::bigint) then raise exception 'FAIL 1: mail for an imported ticket'; end if;

  -- sender on from here
  insert into desk.mail_provider (org_id, kind, from_name, from_address, enabled, domain_verified) values (o1, 'resend', 'Sample', 'support@sample.test', true, true);

  -- 2. public agent reply mails; an internal note does not
  insert into desk.message (org_id, ticket_id, author_kind, author_name, body, internal) values (o1, t1, 'agent', 'Priya', 'Your fee receipt is attached.', false);
  insert into desk.message (org_id, ticket_id, author_kind, author_name, body, internal) values (o1, t1, 'agent', 'Priya', 'Internal: check ledger', true);
  select count(*) into n from desk.mail_outbox where ticket_id = t1 and template_key = 'agent_reply';
  if n <> 1 then raise exception 'FAIL 2: agent_reply rows %', n; end if;
  select payload into v_payload from desk.mail_outbox where ticket_id = t1 and template_key = 'agent_reply';
  if v_payload ->> 'message' <> 'Your fee receipt is attached.' or v_payload ->> 'agent_name' <> 'Priya' then raise exception 'FAIL 2: payload %', v_payload; end if;
  if exists (select 1 from desk.mail_outbox where payload::text like '%check ledger%') then raise exception 'FAIL 2: internal note leaked into the outbox'; end if;
  if exists (select 1 from desk.mail_outbox where ticket_id = t1 and template_key = 'status_in_progress') then raise exception 'FAIL 2: a public reply also sent an "in progress" mail'; end if;
  if (select status from desk.mail_outbox where ticket_id = t1 and template_key = 'agent_reply') <> 'queued' then raise exception 'FAIL 2: not queued with sender on'; end if;

  -- 3. waiting, resolved (with a survey a day later), reopen cancels the survey
  update desk.ticket set status = 'waiting' where id = t1;
  if not exists (select 1 from desk.mail_outbox where ticket_id = t1 and template_key = 'status_waiting') then raise exception 'FAIL 3: waiting'; end if;
  update desk.ticket set status = 'resolved' where id = t1;
  if not exists (select 1 from desk.mail_outbox where ticket_id = t1 and template_key = 'status_resolved' and (payload ->> 'reopen_days') ~ '^[0-9]+$') then raise exception 'FAIL 3: resolved'; end if;
  if not exists (select 1 from desk.mail_outbox where ticket_id = t1 and template_key = 'csat_request' and send_after > now() + interval '23 hours') then raise exception 'FAIL 3: survey not delayed'; end if;
  update desk.ticket set status = 'open' where id = t1;
  if (select status from desk.mail_outbox where ticket_id = t1 and template_key = 'csat_request') <> 'suppressed' then raise exception 'FAIL 3: survey not cancelled on reopen'; end if;

  -- 4. started by hand (no reply yet): one "in progress" mail
  r := desk._create_ticket(o1, '{"source":"web","subject":"Hostel","description":"x","requester":{"name":"Cy","email":"cy@example.com"}}', null);
  t2 := (r ->> 'id')::bigint;
  update desk.ticket set status = 'in_progress' where id = t2;
  if (select count(*) from desk.mail_outbox where ticket_id = t2 and template_key = 'status_in_progress') <> 1 then raise exception 'FAIL 4: in progress'; end if;

  -- 5. confidential tickets: content-free notices only
  insert into desk.ticket_type (org_id, name, kind, confidential) values (o1, 'Sample ICC', 'grievance', true);
  r := desk._create_ticket(o1, jsonb_build_object('source', 'web', 'subject', 'Secret matter', 'description', 'secret details', 'type_id', (select id from desk.ticket_type where org_id = o1 limit 1), 'requester', '{"name":"Dee","email":"dee@example.com"}'::jsonb), null);
  t3 := (r ->> 'id')::bigint;
  if not (select confidential from desk.ticket where id = t3) then raise exception 'FAIL 5: setup'; end if;
  select template_key, payload into k, v_payload from desk.mail_outbox where ticket_id = t3 and dedupe_key = 'ack:' || t3;
  if k <> 'statutory_notice' then raise exception 'FAIL 5: confidential ack used %', k; end if;
  insert into desk.message (org_id, ticket_id, author_kind, author_name, body, internal) values (o1, t3, 'agent', 'Chair', 'We will hear you on Monday regarding the incident.', false);
  update desk.ticket set status = 'resolved' where id = t3;
  if exists (select 1 from desk.mail_outbox where ticket_id = t3 and (payload::text like '%incident%' or payload::text like '%secret details%' or template_key in ('agent_reply', 'csat_request', 'status_resolved', 'ack'))) then raise exception 'FAIL 5: confidential content or content template in the outbox'; end if;
  if (select count(*) from desk.mail_outbox where ticket_id = t3 and template_key = 'statutory_notice') < 3 then raise exception 'FAIL 5: notices missing'; end if;
  if exists (select 1 from desk.mail_outbox where ticket_id = t3 and confidential = false) then raise exception 'FAIL 5: outbox row not flagged confidential'; end if;

  -- 6. machines get nothing; the ticket still opens
  insert into desk.requester (org_id, email, automatic) values (o1, 'bot@example.com', true);
  r := desk._create_ticket(o1, '{"source":"email","subject":"Auto","description":"x","requester":{"name":"Bot","email":"bot@example.com"}}', null);
  if exists (select 1 from desk.mail_outbox where ticket_id = (r ->> 'id')::bigint) then raise exception 'FAIL 6: answered a machine'; end if;

  -- 7. acknowledgements can be switched off
  update desk.mail_settings set send_ack = false where org_id = o1;
  if not found then insert into desk.mail_settings (org_id, send_ack) values (o1, false); end if;
  r := desk._create_ticket(o1, '{"source":"web","subject":"Quiet","description":"x","requester":{"name":"Ed","email":"ed@example.com"}}', null);
  if exists (select 1 from desk.mail_outbox where ticket_id = (r ->> 'id')::bigint) then raise exception 'FAIL 7: ack sent though switched off'; end if;

  -- 8. hook triggers never grant execute to users
  if has_function_privilege('authenticated', 'desk._mail_on_ticket_insert()', 'execute') then raise exception 'FAIL 8: hook callable'; end if;
  raise notice 'test-0359 passed';
end $$;
