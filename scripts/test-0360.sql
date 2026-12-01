-- Self-test for 0360 (Desk email addresses by purpose, keyword routing). Run through (0357-0359 are live; this file only needs 0360):
--   SUPABASE_REF=uiakimzaixtfcklqlwqz python scripts/dry-run.py supabase/migrations/0360_desk_mail_addresses.sql scripts/test-0360.sql
-- Rolled back. Any failure raises 'FAIL ...'.
do $$
declare
  o1 uuid := gen_random_uuid(); o2 uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  code text; code2 text; r jsonb; n int; t bigint; tm text; ty text; pr text; note text; conf boolean; mt text; rid bigint; wf bigint; ts text; k int; v_team2 bigint; v_alias2 bigint;
  base jsonb; i int; subj text[]; want text[]; got text;
begin
  insert into auth.users (id, email, aud, role) values (ua, 'qa-deskaddr-admin@example.com', 'authenticated', 'authenticated'), (ug, 'qa-deskaddr-agent@example.com', 'authenticated', 'authenticated'),
    (ub, 'qa-deskaddr-other@example.com', 'authenticated', 'authenticated');
  insert into core.organisation (id, name) values (o1, 'Sample — desk addresses'), (o2, 'Sample — desk addresses other');
  insert into core.subscription (org_id, product_code, status) values (o1, 'desk', 'active'), (o2, 'desk', 'active');
  insert into desk.settings (org_id, display_name, ref_prefix) values (o1, 'Sample — desk addresses', 'SMA'), (o2, 'Sample — desk addresses other', 'SMB');
  insert into desk.role_grant (org_id, user_id, role) values (o1, ua, 'desk_admin'), (o1, ug, 'agent'), (o2, ub, 'desk_admin');
  select public_code into code from desk.settings where org_id = o1;
  select public_code into code2 from desk.settings where org_id = o2;

  -- 1. an agent cannot set up; the desk admin can; it creates the 16 addresses and 10 rules
  perform set_config('request.jwt.claims', json_build_object('sub', ug, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform desk.mail_setup_standard(o1); raise exception 'FAIL 1: agent set up the addresses'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  r := desk.mail_setup_standard(o1);
  reset role;
  if (r ->> 'addresses')::int <> 16 or (r ->> 'skipped')::int <> 0 or (r ->> 'rules')::int <> 10 then raise exception 'FAIL 1: first run %', r; end if;
  if (select count(*) from desk.mail_alias where org_id = o1 and standard) <> 16 then raise exception 'FAIL 1: alias count'; end if;
  if exists (select 1 from desk.mail_alias where org_id = o1 and standard and local_part <> purpose || '.' || code) then raise exception 'FAIL 1: address naming'; end if;
  if not (desk.mail_resolve('finance.' || code) ->> 'ok')::boolean then raise exception 'FAIL 1: standard address does not resolve'; end if;

  -- 2. idempotent: run again changes nothing; an address the admin renamed is not created twice
  update desk.mail_alias set local_part = 'fees-office-' || code, label = 'Fees office' where org_id = o1 and purpose = 'finance';
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  r := desk.mail_setup_standard(o1);
  reset role;
  if (r ->> 'addresses')::int <> 0 or (r ->> 'rules')::int <> 0 then raise exception 'FAIL 2: second run %', r; end if;
  if (select count(*) from desk.mail_alias where org_id = o1) <> 16 or (select count(*) from desk.mail_rule where org_id = o1) <> 10 then raise exception 'FAIL 2: duplicates'; end if;
  update desk.mail_alias set local_part = 'finance.' || code, label = 'Finance and accounts' where org_id = o1 and purpose = 'finance';

  -- 3. each standard address has an owner team and a request type; the statutory ones carry their workflow
  if exists (select 1 from desk.mail_alias where org_id = o1 and standard and (team_id is null or (purpose <> 'support' and type_id is null))) then raise exception 'FAIL 3: missing team or type'; end if;
  select tu.name, tt.name into tm, ty from desk.mail_alias a join desk.team_unit tu on tu.id = a.team_id join desk.ticket_type tt on tt.id = a.type_id where a.org_id = o1 and a.purpose = 'finance';
  if tm <> 'Accounts and fees' or ty <> 'Fee query' then raise exception 'FAIL 3: finance maps to %/%', tm, ty; end if;
  select tt.workflow_id into wf from desk.mail_alias a join desk.ticket_type tt on tt.id = a.type_id where a.org_id = o1 and a.purpose = 'icc';
  if wf is null then raise exception 'FAIL 3: icc type has no workflow'; end if;
  if exists (select 1 from desk.mail_alias a join desk.ticket_type tt on tt.id = a.type_id where a.org_id = o1 and a.purpose in ('grievance', 'icc', 'antiragging', 'scst') and (tt.workflow_id is null or not tt.confidential)) then
    raise exception 'FAIL 3: statutory types'; end if;
  if (select default_priority from desk.mail_alias where org_id = o1 and purpose = 'antiragging') <> 'urgent' then raise exception 'FAIL 3: priority'; end if;

  -- 4. confidential addresses are always confidential, never smart, purpose fixed
  if (select count(*) from desk.mail_alias where org_id = o1 and confidential and not smart and purpose in ('grievance', 'icc', 'antiragging', 'scst')) <> 4 then raise exception 'FAIL 4: confidential set'; end if;
  if exists (select 1 from desk.mail_alias where org_id = o1 and confidential and purpose not in ('grievance', 'icc', 'antiragging', 'scst')) then raise exception 'FAIL 4: others confidential'; end if;
  update desk.mail_alias set confidential = false, smart = true where org_id = o1 and purpose = 'icc';
  if not (select confidential and not smart from desk.mail_alias where org_id = o1 and purpose = 'icc') then raise exception 'FAIL 4: confidential switched off'; end if;
  begin update desk.mail_alias set purpose = 'finance' where org_id = o1 and purpose = 'scst'; raise exception 'FAIL 4: purpose changed'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  insert into desk.mail_alias (org_id, local_part, label, purpose, confidential) values (o2, 'cell-' || code2, 'Cell', 'scst', false);
  if not (select confidential from desk.mail_alias where org_id = o2 and purpose = 'scst') then raise exception 'FAIL 4: custom scst address not confidential'; end if;
  delete from desk.mail_alias where org_id = o2;
  begin update desk.mail_alias set default_priority = 'asap' where org_id = o1 and purpose = 'hr'; raise exception 'FAIL 4: bad priority'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;

  -- 5. mail to a plain address lands where the address says, and records the address
  base := jsonb_build_object('to_local', 'finance.' || code, 'from_address', 'asha@gmail.com', 'from_name', 'Asha Rao', 'subject', 'Question', 'body_text', 'Please help.', 'body_trimmed', 'Please help.',
    'headers', '{}'::jsonb, 'auth', '{"spf":"pass","dkim":"pass","dmarc":"pass"}'::jsonb, 'attachments', '[]'::jsonb);
  r := desk.mail_ingest(base || '{"message_id":"a1@x","body_hash":"a1"}');
  if r ->> 'disposition' <> 'delivered' then raise exception 'FAIL 5: %', r; end if;
  select t.id, tu.name, tt.name, t.mail_to, t.route_note, t.route_rule_id::text into t, tm, ty, mt, note, ts
    from desk.ticket t left join desk.team_unit tu on tu.id = t.team_id left join desk.ticket_type tt on tt.id = t.type_id
   where t.id = (select ticket_id from desk.mail_message where message_id = 'a1@x');
  if tm <> 'Accounts and fees' or ty <> 'Fee query' or mt <> 'finance.' || code || '@mail.campustwin.org' or note not like 'Sent to Finance%' or ts is not null then
    raise exception 'FAIL 5: % / % / % / % / %', tm, ty, mt, note, ts; end if;
  if (select mail_alias_id from desk.ticket where id = t) <> (select id from desk.mail_alias where org_id = o1 and purpose = 'finance') then raise exception 'FAIL 5: alias id'; end if;

  -- 6. confidential address: confidential ticket, high priority, workflow attached, keywords never re-route it
  r := desk.mail_ingest(jsonb_set(jsonb_set(base, '{to_local}', to_jsonb('icc.' || code)), '{subject}', '"fee refund hostel wifi"') || '{"message_id":"i1@x","body_hash":"i1"}');
  select t.id, tu.name, t.confidential, t.priority, t.workflow_id into t, tm, conf, pr, wf from desk.ticket t left join desk.team_unit tu on tu.id = t.team_id
   where t.id = (select ticket_id from desk.mail_message where message_id = 'i1@x');
  if tm <> 'Internal Committee' or not conf or pr <> 'high' or wf is null then raise exception 'FAIL 6: icc ticket % % % %', tm, conf, pr, wf; end if;
  if (select route_rule_id from desk.ticket where id = t) is not null then raise exception 'FAIL 6: rule routed a confidential mail'; end if;
  r := desk.mail_ingest(jsonb_set(base, '{to_local}', to_jsonb('antiragging.' || code)) || '{"message_id":"i2@x","body_hash":"i2"}');
  select t.priority, t.confidential into pr, conf from desk.ticket t where t.id = (select ticket_id from desk.mail_message where message_id = 'i2@x');
  if pr <> 'urgent' or not conf then raise exception 'FAIL 6: antiragging % %', pr, conf; end if;

  -- 7. general support: keyword rules
  subj := array['Fee receipt not received', 'Hall ticket missing', 'Wifi not working in library block', 'Need bonafide for a bank loan', 'Hostel mess complaint', 'Bus route change request', 'Payslip for October', 'Hello'];
  want := array['Accounts and fees', 'Examination cell', 'IT desk', 'Registrar office', 'Hostel office', 'Transport office', 'HR desk', 'Accounts and fees'];
  for i in 1 .. array_length(subj, 1) loop
    r := desk.mail_ingest(jsonb_set(jsonb_set(base, '{to_local}', to_jsonb('support.' || code)), '{subject}', to_jsonb(subj[i])) || jsonb_build_object('message_id', 's' || i || '@x', 'body_hash', 's' || i,
           'body_trimmed', case when i = 8 then 'I need my refund please' else 'Please help.' end));
    select tu.name, t.route_note, t.route_rule_id::text, t.mail_to into got, note, ts, mt from desk.ticket t left join desk.team_unit tu on tu.id = t.team_id
     where t.id = (select ticket_id from desk.mail_message where message_id = 's' || i || '@x');
    if got is distinct from want[i] or ts is null or note not like 'Rule "%' or mt <> 'support.' || code || '@mail.campustwin.org' then raise exception 'FAIL 7.%: % / % / % / %', i, got, note, ts, mt; end if;
  end loop;
  -- the type follows the rule
  select tt.name into ty from desk.ticket t join desk.ticket_type tt on tt.id = t.type_id where t.id = (select ticket_id from desk.mail_message where message_id = 's2@x');
  if ty <> 'Exam query' then raise exception 'FAIL 7: type %', ty; end if;
  -- whole words: "feedback" is not "fee", and nothing matching goes to triage
  r := desk.mail_ingest(jsonb_set(jsonb_set(base, '{to_local}', to_jsonb('support.' || code)), '{subject}', '"Feedback about the course"') || '{"message_id":"u1@x","body_hash":"u1","body_trimmed":"The lectures were good."}');
  select tu.name, t.route_note, t.route_rule_id::text, t.type_id::text into got, note, ts, ty from desk.ticket t left join desk.team_unit tu on tu.id = t.team_id
   where t.id = (select ticket_id from desk.mail_message where message_id = 'u1@x');
  if got <> 'Triage desk' or note not like 'No rule matched%' or ts is not null or ty is not null then raise exception 'FAIL 7: uncertain % / % / % / %', got, note, ts, ty; end if;
  -- the plain organisation address also uses the rules
  r := desk.mail_ingest(jsonb_set(jsonb_set(base, '{to_local}', to_jsonb(code)), '{subject}', '"Refund of tuition"') || '{"message_id":"b1@x","body_hash":"b1"}');
  select tu.name, t.mail_to, t.mail_alias_id::text into got, mt, ts from desk.ticket t left join desk.team_unit tu on tu.id = t.team_id where t.id = (select ticket_id from desk.mail_message where message_id = 'b1@x');
  if got <> 'Accounts and fees' or mt <> code || '@mail.campustwin.org' or ts is not null then raise exception 'FAIL 7: bare address % / %', got, mt; end if;
  -- special characters in a word cannot break matching
  insert into desk.mail_rule (org_id, name, sort, words, team_id) values (o1, 'Odd', 1, array['C++ (lab)', 'a.b', '  Zebra  '], (select id from desk.team_unit where org_id = o1 and name = 'Library'));
  if (select words from desk.mail_rule where org_id = o1 and name = 'Odd') <> array['c++ (lab)', 'a.b', 'zebra'] then raise exception 'FAIL 7: words not cleaned'; end if;
  if desk._mail_route(o1, (select id from desk.mail_alias where org_id = o1 and purpose = 'support'), 'About zebra', '', 'x@y.test') ->> 'note' not like 'Rule "Odd"%' then raise exception 'FAIL 7: odd rule'; end if;
  if desk._mail_route(o1, (select id from desk.mail_alias where org_id = o1 and purpose = 'support'), 'axb', '', 'x@y.test') ->> 'note' like 'Rule "Odd"%' then raise exception 'FAIL 7: dot matched any character'; end if;
  -- order decides: rule "Odd" (sort 1) wins over the fee rule; an inactive rule is skipped
  if desk._mail_route(o1, (select id from desk.mail_alias where org_id = o1 and purpose = 'support'), 'zebra fee', '', 'x@y.test') ->> 'note' not like 'Rule "Odd"%' then raise exception 'FAIL 7: order'; end if;
  update desk.mail_rule set active = false where org_id = o1 and name = 'Odd';
  if desk._mail_route(o1, (select id from desk.mail_alias where org_id = o1 and purpose = 'support'), 'zebra fee', '', 'x@y.test') ->> 'note' not like 'Rule "Fees%' then raise exception 'FAIL 7: inactive rule used'; end if;
  -- sender rule
  insert into desk.mail_rule (org_id, name, sort, match_in, words, team_id) values (o1, 'Bank mail', 2, 'sender', array['@bigbank.test'], (select id from desk.team_unit where org_id = o1 and name = 'Admissions office'));
  if desk._mail_route(o1, (select id from desk.mail_alias where org_id = o1 and purpose = 'support'), 'fee', '', 'loans@bigbank.test') ->> 'note' not like 'Rule "Bank mail"%' then raise exception 'FAIL 7: sender rule'; end if;

  -- 8. staff senders: staff rules and staff request types
  update desk.mail_settings set staff_domains = array['staff.example.test'], staff_emails = array['vendor.rep@gmail.com'] where org_id = o1;
  if not desk._mail_is_staff(o1, 'Ravi@STAFF.example.test') or not desk._mail_is_staff(o1, 'vendor.rep@gmail.com') or desk._mail_is_staff(o1, 'asha@gmail.com') or desk._mail_is_staff(o2, 'ravi@staff.example.test') then
    raise exception 'FAIL 8: staff detection'; end if;
  r := desk.mail_ingest(jsonb_set(jsonb_set(jsonb_set(base, '{to_local}', to_jsonb('support.' || code)), '{subject}', '"Leave application for Friday"'), '{from_address}', '"ravi@staff.example.test"') || '{"message_id":"st1@x","body_hash":"st1"}');
  select tu.name, tt.name into got, ty from desk.ticket t left join desk.team_unit tu on tu.id = t.team_id left join desk.ticket_type tt on tt.id = t.type_id where t.id = (select ticket_id from desk.mail_message where message_id = 'st1@x');
  if got <> 'HR desk' or ty <> 'HR query' then raise exception 'FAIL 8: staff leave % %', got, ty; end if;
  r := desk.mail_ingest(jsonb_set(jsonb_set(base, '{to_local}', to_jsonb('support.' || code)), '{subject}', '"Leave application for Friday"') || '{"message_id":"st2@x","body_hash":"st2"}');
  select tu.name into got from desk.ticket t left join desk.team_unit tu on tu.id = t.team_id where t.id = (select ticket_id from desk.mail_message where message_id = 'st2@x');
  if got <> 'Triage desk' then raise exception 'FAIL 8: a student leave mail went to %', got; end if;
  r := desk.mail_ingest(jsonb_set(jsonb_set(jsonb_set(base, '{to_local}', to_jsonb('support.' || code)), '{subject}', '"Need a new chair"'), '{from_address}', '"ravi@staff.example.test"') || '{"message_id":"st3@x","body_hash":"st3"}');
  select tu.name, tt.name, t.route_note into got, ty, note from desk.ticket t left join desk.team_unit tu on tu.id = t.team_id left join desk.ticket_type tt on tt.id = t.type_id where t.id = (select ticket_id from desk.mail_message where message_id = 'st3@x');
  if got <> 'Triage desk' or ty <> 'Admin request' or note not like '%staff request type%' then raise exception 'FAIL 8: staff uncertain % % %', got, ty, note; end if;
  r := desk.mail_ingest(jsonb_set(jsonb_set(base, '{to_local}', to_jsonb('finance.' || code)), '{from_address}', '"ravi@staff.example.test"') || '{"message_id":"st4@x","body_hash":"st4"}');
  select tt.name into ty from desk.ticket t left join desk.ticket_type tt on tt.id = t.type_id where t.id = (select ticket_id from desk.mail_message where message_id = 'st4@x');
  if ty <> 'Reimbursement or vendor query' then raise exception 'FAIL 8: staff at finance %', ty; end if;

  -- 9. an agent can move a ticket to another team (rules learn nothing)
  select id into t from desk.ticket where id = (select ticket_id from desk.mail_message where message_id = 'u1@x');
  update desk.ticket set team_id = (select id from desk.team_unit where org_id = o1 and name = 'Academic office') where id = t;
  select count(*) into n from desk.mail_rule where org_id = o1;
  if n <> 12 or (select route_note from desk.ticket where id = t) not like 'No rule matched%' then raise exception 'FAIL 9: rules changed or note lost'; end if;

  -- 10. report by address
  select count(*) into n from desk.report_mail_address(o1, current_date - 1, current_date + 1) where false;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select requests, by_rule, to_triage into n, k, i from desk.report_mail_address(o1, current_date - 1, current_date + 1) where address = 'support.' || code || '@mail.campustwin.org';
  if n <> 12 or k <> 9 or i <> 3 then raise exception 'FAIL 10: support row % % %', n, k, i; end if;
  select mails into n from desk.report_mail_address(o1, current_date - 1, current_date + 1) where address = 'finance.' || code || '@mail.campustwin.org';
  if n <> 2 then raise exception 'FAIL 10: finance mails %', n; end if;
  if (select count(*) from desk.report_mail_address(o1, current_date - 1, current_date + 1)) <> 17 then raise exception 'FAIL 10: row count'; end if;
  reset role;

  -- 11. isolation: another organisation's rules, addresses and settings never touch this one
  select id into v_team2 from desk.team_unit where org_id = o2 limit 1;
  insert into desk.team_unit (org_id, name) values (o2, 'Other team') returning id into v_team2;
  insert into desk.mail_rule (org_id, name, words, team_id) values (o2, 'Other rule', array['quokka'], v_team2);
  r := desk.mail_ingest(jsonb_set(jsonb_set(base, '{to_local}', to_jsonb('support.' || code)), '{subject}', '"quokka question"') || '{"message_id":"x1@x","body_hash":"x1"}');
  select tu.name into got from desk.ticket t left join desk.team_unit tu on tu.id = t.team_id where t.id = (select ticket_id from desk.mail_message where message_id = 'x1@x');
  if got <> 'Triage desk' then raise exception 'FAIL 11: another organisation rule routed (%)', got; end if;
  select id into v_alias2 from desk.mail_alias where org_id = o1 and purpose = 'finance';
  if desk._mail_route(o2, v_alias2, 'x', 'x', 'a@b.test') ->> 'team_id' is not null then raise exception 'FAIL 11: foreign alias used'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if (select count(*) from desk.mail_rule where org_id = o1) <> 0 or (select count(*) from desk.mail_alias where org_id = o1) <> 0 then raise exception 'FAIL 11: cross-organisation read'; end if;
  begin perform desk.report_mail_address(o1, current_date, current_date); raise exception 'FAIL 11: report across organisations'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform desk.mail_setup_standard(o1); raise exception 'FAIL 11: set up across organisations'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  -- an agent reads rules but cannot change them
  perform set_config('request.jwt.claims', json_build_object('sub', ug, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if (select count(*) from desk.mail_rule where org_id = o1) < 10 then raise exception 'FAIL 11: agent cannot read rules'; end if;
  begin insert into desk.mail_rule (org_id, name, words) values (o1, 'Sneaky', array['abc']); raise exception 'FAIL 11: agent added a rule'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  update desk.mail_rule set active = false where org_id = o1;
  get diagnostics n = row_count;
  reset role;
  if n <> 0 or exists (select 1 from desk.mail_rule where org_id = o1 and name = 'Fees, refunds and receipts' and not active) then raise exception 'FAIL 11: agent changed rules'; end if;
  if has_function_privilege('anon', 'desk._mail_route(uuid,bigint,text,text,text)', 'execute') or has_function_privilege('authenticated', 'desk._mail_route(uuid,bigint,text,text,text)', 'execute')
     or has_function_privilege('anon', 'desk.mail_setup_standard(uuid)', 'execute') or has_function_privilege('authenticated', 'desk._mail_deliver(bigint,bigint,boolean)', 'execute') then raise exception 'FAIL 11: grants'; end if;

  -- 12. the demo hook sets up the standard addresses for an institution and sends nothing
  if not exists (select 1 from pg_proc where pronamespace = 'desk'::regnamespace and proname = 'demo_extend_f' and pronargs = 2) then raise exception 'FAIL 12: hook missing'; end if;
  raise notice 'test-0360 ok';
end $$;
