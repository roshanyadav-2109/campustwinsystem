-- Self-test for 0358 (Desk outbound mail, outbox, templates). Run through:
--   SUPABASE_REF=uiakimzaixtfcklqlwqz python scripts/dry-run.py supabase/migrations/0357_desk_mail_inbound.sql supabase/migrations/0358_desk_mail_outbound_templates.sql scripts/test-0358.sql
-- Rolled back. Any failure raises 'FAIL ...'.
do $$
declare
  o1 uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); ug uuid := gen_random_uuid();
  n int; r jsonb; ob bigint; ob2 bigint; t1 bigint; row_ desk.mail_outbox; v_vault int;
begin
  insert into auth.users (id, email, aud, role) values (ua, 'qa-deskf2-admin@example.com', 'authenticated', 'authenticated'), (ug, 'qa-deskf2-agent@example.com', 'authenticated', 'authenticated');
  insert into core.organisation (id, name) values (o1, 'Sample — desk F2');
  insert into core.subscription (org_id, product_code, status) values (o1, 'desk', 'active');
  insert into desk.settings (org_id, display_name, ref_prefix) values (o1, 'Sample — desk F2', 'SMH');
  insert into desk.role_grant (org_id, user_id, role) values (o1, ua, 'desk_admin'), (o1, ug, 'agent');
  insert into desk.ticket (org_id, number, subject, description, requester_name, requester_email) values (o1, 0, 's', 'd', 'Req', 'req@example.com') returning id into t1;

  -- 1. templates
  if (select count(*) from desk.mail_default_templates()) <> 12 then raise exception 'FAIL 1: default template count'; end if;
  if exists (select 1 from desk.mail_default_templates() d where not desk._mail_vars_ok(d.subject) or not desk._mail_vars_ok(d.heading) or not desk._mail_vars_ok(d.body) or not desk._mail_vars_ok(d.button_label)) then
    raise exception 'FAIL 1: a default template uses a variable outside the list'; end if;
  if desk._mail_vars_ok('Hello {{ evil }}') or desk._mail_vars_ok('{{ref.x}}') or not desk._mail_vars_ok('Ref {{ref}} and {{ track_url }}') then raise exception 'FAIL 1: variable check'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', ug, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform desk.install_templates(o1); raise exception 'FAIL 1: agent installed templates'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform desk.mail_provider_get(o1); raise exception 'FAIL 1: agent read provider'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if desk.install_templates(o1) <> 12 then raise exception 'FAIL 1: install count'; end if;
  begin perform desk.mail_template_save(o1, 'ack', 'Hi {{ref}}', 'Head', 'Body {{ nope }}', null, true, true); raise exception 'FAIL 1: unknown variable saved'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform desk.mail_template_save(o1, 'ack', E'Hi\nBcc: x', 'Head', 'Body', null, true, true); raise exception 'FAIL 1: multi-line subject saved'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform desk.mail_template_save(o1, 'ack', 'Custom {{ref}}', 'Welcome', 'Dear {{requester_name}}, ref {{ref}}', 'Open', true, true);
  if (select subject from desk.mail_template where org_id = o1 and key = 'ack') <> 'Custom {{ref}}' then raise exception 'FAIL 1: save'; end if;
  perform desk.install_templates(o1, 'ack');
  if (select subject from desk.mail_template where org_id = o1 and key = 'ack') like 'Custom%' then raise exception 'FAIL 1: reset'; end if;
  reset role;

  -- 2. provider, keys in Vault
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform desk.mail_provider_save(o1, 'resend', 'Sample Support', 'support@sample.test', '{}', '{"api_key":"re_secret_1234"}', false, true); raise exception 'FAIL 2: enabled without verified domain'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform desk.mail_provider_save(o1, 'resend', 'Sample Support', 'support@sample.test', '{}', '{"api_key":"re_secret_1234"}', false, false);
  r := desk.mail_provider_get(o1);
  if (r ->> 'enabled')::boolean or r::text like '%re_secret%' or r -> 'hints' ->> 'api_key' <> '1234' then raise exception 'FAIL 2: get leaks or wrong: %', r; end if;
  reset role;
  select count(*) into v_vault from vault.secrets where name like 'desk-mail:' || o1::text || ':%';
  if v_vault <> 1 then raise exception 'FAIL 2: vault rows %', v_vault; end if;
  if (desk.mail_provider_creds(o1) -> 'secrets' ->> 'api_key') <> 're_secret_1234' or (desk.mail_provider_creds(o1) ->> 'enabled')::boolean then raise exception 'FAIL 2: creds'; end if;
  if has_table_privilege('authenticated', 'desk.mail_provider', 'select') then raise exception 'FAIL 2: provider table readable by users'; end if;

  -- 3. enqueue while the sender is off: written, never claimed as sent
  ob := desk.mail_enqueue(o1, t1, 'ack', 'Req@Example.com', '{"ref":"SMH-26-0000001"}', false, '0', 'ack:1');
  select * into row_ from desk.mail_outbox where id = ob;
  if row_.status <> 'not_sent' or row_.last_error <> 'Sender is off' or row_.email <> 'req@example.com' then raise exception 'FAIL 3: off state %/%', row_.status, row_.last_error; end if;
  if desk.mail_enqueue(o1, t1, 'ack', 'req@example.com', '{}', false, '0', 'ack:1') is not null then raise exception 'FAIL 3: dedupe'; end if;
  if desk.mail_enqueue(o1, t1, 'ack', 'not-an-email', '{}') is not null or desk.mail_enqueue(o1, t1, 'nonsense', 'a@b.test', '{}') is not null then raise exception 'FAIL 3: bad input accepted'; end if;
  insert into desk.requester (org_id, email, automatic) values (o1, 'bot@x.test', true);
  if desk.mail_enqueue(o1, t1, 'ack', 'bot@x.test', '{}') is not null then raise exception 'FAIL 3: answered a machine'; end if;
  if desk.mail_enqueue(o1, t1, 'escalation_internal', 'bot@x.test', '{}') is null then raise exception 'FAIL 3: staff mail blocked by machine flag'; end if;
  update desk.mail_template set enabled = false where org_id = o1 and key = 'csat_request';
  if desk.mail_enqueue(o1, t1, 'csat_request', 'req@example.com', '{}') is not null then raise exception 'FAIL 3: disabled template sent'; end if;

  -- 4. sender on: queued, claimed, sent, retried, suppressed
  update desk.mail_provider set enabled = true, domain_verified = true, daily_cap = 2 where org_id = o1;
  ob := desk.mail_enqueue(o1, t1, 'agent_reply', 'req@example.com', '{"ref":"X","message":"hello"}', false, '0', 'r:1');
  ob2 := desk.mail_enqueue(o1, t1, 'agent_reply', 'req2@example.com', '{}', false, '0', 'r:2');
  if (select status from desk.mail_outbox where id = ob) <> 'queued' then raise exception 'FAIL 4: not queued'; end if;
  select count(*) into n from desk.mail_outbox_claim(10);
  if n <> 2 or (select attempts from desk.mail_outbox where id = ob) <> 1 or (select status from desk.mail_outbox where id = ob) <> 'sending' then raise exception 'FAIL 4: claim (%)', n; end if;
  if (desk.mail_outbox_context(ob) -> 'sender' ->> 'enabled')::boolean is not true or desk.mail_outbox_context(ob) -> 'template' ->> 'key' <> 'agent_reply' then raise exception 'FAIL 4: context'; end if;
  perform desk.mail_outbox_done(ob, true, 'prov1', null, false, false, 'mid1@mail.campustwin.org', 'Subj', '<p>x</p>', 'x');
  if (select status from desk.mail_outbox where id = ob) <> 'sent' or not exists (select 1 from desk.mail_message where org_id = o1 and direction = 'out' and message_id = 'mid1@mail.campustwin.org' and ticket_id = t1) then raise exception 'FAIL 4: sent'; end if;
  perform desk.mail_outbox_done(ob2, false, null, 'timeout', true, false, null, null, null, null);
  if (select status from desk.mail_outbox where id = ob2) <> 'queued' or (select send_after from desk.mail_outbox where id = ob2) <= now() then raise exception 'FAIL 4: retry back-off'; end if;
  update desk.mail_outbox set send_after = now() where id = ob2;
  update desk.mail_provider set daily_cap = 1 where org_id = o1;
  select count(*) into n from desk.mail_outbox_claim(10);
  if n <> 0 then raise exception 'FAIL 4: daily cap ignored'; end if;
  update desk.mail_provider set daily_cap = 50 where org_id = o1;
  select count(*) into n from desk.mail_outbox_claim(10);
  if n <> 1 then raise exception 'FAIL 4: claim after cap lifted (%)', n; end if;
  perform desk.mail_outbox_done(ob2, false, null, 'mailbox does not exist', false, true, null, null, null, null);
  if not exists (select 1 from desk.mail_suppression where org_id = o1 and email = 'req2@example.com') or (select status from desk.mail_outbox where id = ob2) <> 'suppressed' then raise exception 'FAIL 4: hard bounce'; end if;
  if (select status from desk.mail_outbox where id = desk.mail_enqueue(o1, t1, 'agent_reply', 'req2@example.com', '{}', false, '0', 'r:3')) <> 'suppressed' then raise exception 'FAIL 4: suppressed address queued'; end if;
  -- 4b. five failed attempts stop retrying
  ob := desk.mail_enqueue(o1, t1, 'ack', 'again@example.com', '{}', false, '0', 'r:4');
  update desk.mail_outbox set attempts = 5, status = 'sending' where id = ob;
  perform desk.mail_outbox_done(ob, false, null, 'boom', true, false, null, null, null, null);
  if (select status from desk.mail_outbox where id = ob) <> 'failed' then raise exception 'FAIL 4b: endless retry'; end if;

  -- 5. who sees what
  perform set_config('request.jwt.claims', json_build_object('sub', ug, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if (select count(*) from desk.mail_outbox) < 1 then raise exception 'FAIL 5: agent cannot see outbox of a visible ticket'; end if;
  if (select count(*) from desk.mail_template) <> 0 then raise exception 'FAIL 5: agent reads templates'; end if;
  begin perform desk.mail_enqueue(o1, t1, 'ack', 'a@b.test', '{}'); raise exception 'FAIL 5: user called enqueue'; exception when insufficient_privilege then null; end;
  begin perform desk.mail_outbox_claim(1); raise exception 'FAIL 5: user called claim'; exception when insufficient_privilege then null; end;
  begin perform desk.mail_provider_creds(o1); raise exception 'FAIL 5: user read keys'; exception when insufficient_privilege then null; end;
  reset role;

  -- 6. disconnect removes the keys
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform desk.mail_provider_disconnect(o1);
  reset role;
  if exists (select 1 from vault.secrets where name like 'desk-mail:' || o1::text || ':%') or exists (select 1 from desk.mail_provider where org_id = o1) then raise exception 'FAIL 6: disconnect left keys'; end if;

  -- 7. audit trail on every new table
  select count(*) into n from pg_trigger g where g.tgname = 'audit_change' and g.tgrelid in ('desk.mail_provider'::regclass, 'desk.mail_outbox'::regclass, 'desk.mail_template'::regclass, 'desk.mail_suppression'::regclass);
  if n <> 4 then raise exception 'FAIL 7: audit triggers (% of 4)', n; end if;
  raise notice 'test-0358 passed';
end $$;
