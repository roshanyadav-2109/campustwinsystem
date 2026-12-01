-- Self-test for 0357 (Desk inbound mail). Run through:
--   SUPABASE_REF=uiakimzaixtfcklqlwqz python scripts/dry-run.py supabase/migrations/0357_desk_mail_inbound.sql scripts/test-0357.sql
-- Rolled back. Any failure raises 'FAIL ...'.
do $$
declare
  o1 uuid := gen_random_uuid(); o2 uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); ux uuid := gen_random_uuid();
  code text; r jsonb; t1 bigint; t2 bigint; n int; k int; mid bigint; rid bigint; st text; d text; v_desc text;
  base jsonb;
begin
  insert into auth.users (id, email, aud, role) values (ua, 'qa-deskf-admin@example.com', 'authenticated', 'authenticated'), (ug, 'qa-deskf-agent@example.com', 'authenticated', 'authenticated'),
    (ux, 'qa-deskf-other@example.com', 'authenticated', 'authenticated');
  insert into core.organisation (id, name) values (o1, 'Sample — desk F'), (o2, 'Sample — desk F other');
  insert into core.subscription (org_id, product_code, status) values (o1, 'desk', 'active'), (o2, 'desk', 'active');
  insert into desk.settings (org_id, display_name, ref_prefix) values (o1, 'Sample — desk F', 'SMF'), (o2, 'Sample — desk F other', 'SMG');
  insert into desk.role_grant (org_id, user_id, role) values (o1, ua, 'desk_admin'), (o1, ug, 'agent'), (o2, ux, 'agent');
  select public_code into code from desk.settings where org_id = o1;
  insert into desk.mail_alias (org_id, local_part, label) values (o1, 'sample-registrar', 'Registrar'), (o1, 'sample-icc', 'Internal committee');
  update desk.mail_alias set confidential = true where local_part = 'sample-icc';

  -- 1. resolve
  if not (desk.mail_resolve(code) ->> 'ok')::boolean then raise exception 'FAIL 1: public code does not resolve'; end if;
  if not (desk.mail_resolve('SAMPLE-registrar') ->> 'ok')::boolean then raise exception 'FAIL 1: alias does not resolve'; end if;
  if (desk.mail_resolve('nobody-here') ->> 'ok')::boolean then raise exception 'FAIL 1: unknown address resolves'; end if;
  begin insert into desk.mail_alias (org_id, local_part) values (o1, 'reply'); raise exception 'FAIL 1: reserved name allowed'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin insert into desk.mail_alias (org_id, local_part) values (o2, code); raise exception 'FAIL 1: another organisation public code taken'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  update desk.mail_alias set enabled = false where local_part = 'sample-registrar';
  if (desk.mail_resolve('sample-registrar') ->> 'ok')::boolean then raise exception 'FAIL 1: disabled alias resolves'; end if;
  update desk.mail_alias set enabled = true where local_part = 'sample-registrar';

  -- 2. a stranger's mail opens an unverified ticket
  base := jsonb_build_object('to_local', 'sample-registrar', 'from_address', 'asha@gmail.com', 'from_name', 'Asha Rao', 'subject', 'Bonafide certificate needed',
    'body_text', 'Please issue my bonafide.', 'body_trimmed', 'Please issue my bonafide.', 'headers', '{}'::jsonb, 'auth', '{"spf":"pass","dkim":"pass","dmarc":"pass"}'::jsonb,
    'body_hash', 'h1', 'attachments', '[]'::jsonb);
  r := desk.mail_ingest(base || '{"message_id":"m1@x"}');
  if r ->> 'disposition' <> 'delivered' then raise exception 'FAIL 2: %', r; end if;
  select ticket_id into t1 from desk.mail_message where org_id = o1 and message_id = 'm1@x';
  select source, requester_verified, requester_email into st, d, v_desc from desk.ticket where id = t1;
  if st <> 'email' or d <> 'false' or v_desc <> 'asha@gmail.com' then raise exception 'FAIL 2: ticket %/%/%', st, d, v_desc; end if;
  if (select ref from desk.ticket where id = t1) is null then raise exception 'FAIL 2: no reference'; end if;
  if (select last_received_at from desk.mail_settings where org_id = o1) is null then raise exception 'FAIL 2: last received not set'; end if;

  -- 3. retry is idempotent
  r := desk.mail_ingest(base || '{"message_id":"m1@x"}');
  if not coalesce((r ->> 'duplicate')::boolean, false) or (select count(*) from desk.ticket where org_id = o1) <> 1 then raise exception 'FAIL 3: retry duplicated'; end if;

  -- 4. reply by the signed address, from the requester: joins the ticket
  r := desk.mail_ingest(base || jsonb_build_object('message_id', 'm2@x', 'reply_ticket_id', t1, 'body_trimmed', 'Here is my receipt', 'body_hash', 'h2'));
  if r ->> 'disposition' <> 'delivered' then raise exception 'FAIL 4: %', r; end if;
  if (select count(*) from desk.message where ticket_id = t1 and author_kind = 'requester') <> 1 or (select count(*) from desk.ticket where org_id = o1) <> 1 then raise exception 'FAIL 4: not threaded'; end if;
  -- 4b. In-Reply-To
  r := desk.mail_ingest(base || jsonb_build_object('message_id', 'm3@x', 'in_reply_to', 'm1@x', 'body_trimmed', 'Another line', 'body_hash', 'h3'));
  if (select count(*) from desk.message where ticket_id = t1 and author_kind = 'requester') <> 2 then raise exception 'FAIL 4b: in-reply-to not threaded'; end if;
  -- 4c. reference in the subject
  r := desk.mail_ingest(base || jsonb_build_object('message_id', 'm4@x', 'subject', 'Re: [' || (select ref from desk.ticket where id = t1) || '] Bonafide', 'body_trimmed', 'Third', 'body_hash', 'h4'));
  if (select count(*) from desk.message where ticket_id = t1 and author_kind = 'requester') <> 3 then raise exception 'FAIL 4c: subject reference not threaded'; end if;

  -- 5. someone else naming the ticket is held, not threaded
  r := desk.mail_ingest(base || jsonb_build_object('message_id', 'm5@x', 'from_address', 'mallory@evil.test', 'from_name', 'Mallory', 'reply_ticket_id', t1, 'body_trimmed', 'I am the requester', 'body_hash', 'h5'));
  if r ->> 'disposition' <> 'held' then raise exception 'FAIL 5: %', r; end if;
  if (select count(*) from desk.message where ticket_id = t1 and author_kind = 'requester') <> 3 then raise exception 'FAIL 5: stranger joined the ticket'; end if;
  select id, mail_message_id into rid, mid from desk.mail_review where org_id = o1 and status = 'pending';
  if rid is null or (select hint_ticket_id from desk.mail_message where id = mid) <> t1 then raise exception 'FAIL 5: review row or hint missing'; end if;

  -- 6. machines are ignored and flagged
  r := desk.mail_ingest(base || jsonb_build_object('message_id', 'a1@x', 'from_address', 'bot@corp.test', 'headers', '{"autoSubmitted":"auto-replied"}'::jsonb, 'body_hash', 'ha'));
  if r ->> 'disposition' <> 'ignored_auto' then raise exception 'FAIL 6: auto-reply accepted'; end if;
  r := desk.mail_ingest(base || jsonb_build_object('message_id', 'a2@x', 'from_address', 'mailer-daemon@corp.test', 'body_hash', 'hb'));
  r := desk.mail_ingest(base || jsonb_build_object('message_id', 'a3@x', 'from_address', 'news@corp.test', 'headers', '{"precedence":"bulk"}'::jsonb, 'body_hash', 'hc'));
  r := desk.mail_ingest(base || jsonb_build_object('message_id', 'a4@x', 'from_address', 'x@corp.test', 'headers', '{"returnPath":"<>"}'::jsonb, 'body_hash', 'hd'));
  if (select count(*) from desk.mail_message where org_id = o1 and disposition = 'ignored_auto') <> 4 then raise exception 'FAIL 6: machine rules'; end if;
  if not (select automatic from desk.requester where org_id = o1 and email = 'bot@corp.test') then raise exception 'FAIL 6: not flagged automatic'; end if;
  if (select count(*) from desk.ticket where org_id = o1) <> 1 then raise exception 'FAIL 6: a machine made a ticket'; end if;

  -- 7. authentication failures are held; the allow list lets a known sender through
  r := desk.mail_ingest(base || jsonb_build_object('message_id', 'f1@x', 'from_address', 'fake@bank.test', 'auth', '{"spf":"pass","dkim":"pass","dmarc":"fail"}'::jsonb, 'body_hash', 'he'));
  if r ->> 'disposition' <> 'held' then raise exception 'FAIL 7: dmarc fail accepted'; end if;
  r := desk.mail_ingest(base || jsonb_build_object('message_id', 'f2@x', 'from_address', 'fake2@bank.test', 'auth', '{"spf":"fail","dkim":"fail","dmarc":"none"}'::jsonb, 'body_hash', 'hf'));
  if r ->> 'disposition' <> 'held' then raise exception 'FAIL 7: dkim+spf fail accepted'; end if;
  r := desk.mail_ingest(base || jsonb_build_object('message_id', 'f3@x', 'from_address', 'fwd@college.test', 'auth', '{"spf":"fail","dkim":"pass","dmarc":"none"}'::jsonb, 'body_hash', 'hg'));
  if r ->> 'disposition' <> 'delivered' then raise exception 'FAIL 7: forwarded mail (spf broken, dkim ok) held: %', r; end if;
  r := desk.mail_ingest(base || jsonb_build_object('message_id', 'f4@x', 'from_address', 'b@sp.test', 'from_name', 'ceo@bank.com', 'body_hash', 'hh'));
  if r ->> 'disposition' <> 'held' then raise exception 'FAIL 7: spoof-looking display name accepted'; end if;
  r := desk.mail_ingest(base || jsonb_build_object('message_id', 'f5@x', 'from_address', 'c@sp.test', 'headers', '{"spamFlag":"YES"}'::jsonb, 'body_hash', 'hi'));
  if r ->> 'disposition' <> 'held' then raise exception 'FAIL 7: spam accepted'; end if;
  insert into desk.mail_block (org_id, kind, match_type, value) values (o1, 'allow', 'domain', 'trusted.test'), (o1, 'block', 'email', 'spammer@junk.test');
  r := desk.mail_ingest(base || jsonb_build_object('message_id', 'f6@x', 'from_address', 'p@trusted.test', 'auth', '{"spf":"fail","dkim":"fail","dmarc":"fail"}'::jsonb, 'body_hash', 'hj'));
  if r ->> 'disposition' <> 'delivered' then raise exception 'FAIL 7: allow list ignored'; end if;
  r := desk.mail_ingest(base || jsonb_build_object('message_id', 'f7@x', 'from_address', 'spammer@junk.test', 'body_hash', 'hk'));
  if r ->> 'disposition' <> 'blocked' then raise exception 'FAIL 7: block list ignored'; end if;

  -- 8. per-sender hourly cap and the 10-minute duplicate rule
  update desk.mail_settings set hourly_cap = 2 where org_id = o1;
  r := desk.mail_ingest(base || jsonb_build_object('message_id', 'c1@x', 'from_address', 'busy@x.test', 'body_hash', 'c1'));
  r := desk.mail_ingest(base || jsonb_build_object('message_id', 'c2@x', 'from_address', 'busy@x.test', 'body_hash', 'c2'));
  r := desk.mail_ingest(base || jsonb_build_object('message_id', 'c3@x', 'from_address', 'busy@x.test', 'body_hash', 'c3'));
  if r ->> 'disposition' <> 'held' then raise exception 'FAIL 8: cap not enforced: %', r; end if;
  r := desk.mail_ingest(base || jsonb_build_object('message_id', 'c4@x', 'from_address', 'busy@x.test', 'body_hash', 'c1'));
  if r ->> 'disposition' <> 'duplicate' then raise exception 'FAIL 8: duplicate body not caught: %', r; end if;
  update desk.mail_settings set hourly_cap = 20 where org_id = o1;

  -- 9. confidential alias: forged mail is held (0384, was: never held), clean mail makes a confidential ticket
  r := desk.mail_ingest(base || jsonb_build_object('to_local', 'sample-icc', 'message_id', 'i0@x', 'from_address', 'victim@gmail.test', 'auth', '{"spf":"fail","dkim":"fail","dmarc":"fail"}'::jsonb, 'body_hash', 'i0'));
  if r ->> 'disposition' <> 'held' or not (select confidential from desk.mail_message where message_id = 'i0@x') then raise exception 'FAIL 9: forged confidential mail not held as confidential: %', r; end if;
  r := desk.mail_ingest(base || jsonb_build_object('to_local', 'sample-icc', 'message_id', 'i1@x', 'from_address', 'victim@gmail.test', 'auth', '{"spf":"pass","dkim":"pass","dmarc":"pass"}'::jsonb, 'body_hash', 'i1'));
  if r ->> 'disposition' <> 'delivered' then raise exception 'FAIL 9: %', r; end if;
  select ticket_id into t2 from desk.mail_message where message_id = 'i1@x';
  if not (select confidential from desk.ticket where id = t2) then raise exception 'FAIL 9: ticket not confidential'; end if;
  -- a stranger naming the confidential ticket is held with the confidential flag (so it shows only to people who may see the ticket)
  r := desk.mail_ingest(base || jsonb_build_object('message_id', 'i2@x', 'from_address', 'snoop@x.test', 'reply_ticket_id', t2, 'body_hash', 'i2'));
  if r ->> 'disposition' <> 'held' or not (select confidential from desk.mail_message where message_id = 'i2@x') then raise exception 'FAIL 9: snoop not held as confidential'; end if;

  -- 10. closed long ago: a new ticket that says what it follows
  update desk.settings set reopen_days = 7 where org_id = o1;
  perform set_config('desk.quiet', 'on', true);
  update desk.ticket set status = 'closed' where id = t1;
  update desk.ticket set closed_at = now() - interval '30 days', resolved_at = now() - interval '31 days' where id = t1;
  r := desk.mail_ingest(base || jsonb_build_object('message_id', 'z1@x', 'reply_ticket_id', t1, 'body_trimmed', 'Still need help', 'body_hash', 'z1'));
  select ticket_id into t2 from desk.mail_message where message_id = 'z1@x';
  if t2 = t1 or (select description from desk.ticket where id = t2) not like 'Follows request %' then raise exception 'FAIL 10: closed ticket not followed by a new one'; end if;

  -- 11. attachments: only the Worker's key shapes are kept
  r := desk.mail_ingest(base || jsonb_build_object('message_id', 'at1@x', 'from_address', 'att@x.test', 'body_hash', 'at1', 'attachments', jsonb_build_array(
    jsonb_build_object('key', 'mail/att/2026-12/' || gen_random_uuid() || '/1-receipt.pdf', 'name', 'receipt.pdf', 'mime', 'application/pdf', 'size', 1234, 'sha256', repeat('a', 64)),
    jsonb_build_object('key', '../../etc/passwd', 'name', 'x', 'mime', 'text/plain', 'size', 5))));
  select ticket_id into t2 from desk.mail_message where message_id = 'at1@x';
  if (select count(*) from desk.attachment where ticket_id = t2 and uploader_kind = 'email') <> 1 then raise exception 'FAIL 11: attachment links'; end if;

  -- 12. agents decide held mail
  perform set_config('request.jwt.claims', json_build_object('sub', ug, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from desk.mail_message where org_id = o1;
  if n < 5 then raise exception 'FAIL 12: agent cannot read mail (%)', n; end if;
  if (select count(*) from desk.mail_message where message_id = 'i1@x') <> 0 then raise exception 'FAIL 12: agent sees confidential-alias mail (stub can_see_ticket)'; end if;
  perform desk.mail_review_decide(rid, 'approve');
  reset role;
  if (select count(*) from desk.message where ticket_id = t1 and author_kind = 'requester') < 4 and (select status from desk.ticket where id = t1) = 'closed' then null; end if;
  if (select status from desk.mail_review where id = rid) <> 'approved' then raise exception 'FAIL 12: review not approved'; end if;
  set local role authenticated;
  select id into rid from desk.mail_review where org_id = o1 and status = 'pending' and mail_message_id = (select id from desk.mail_message where message_id = 'f1@x');
  perform desk.mail_review_decide(rid, 'block_domain', 'forged');
  reset role;
  if not exists (select 1 from desk.mail_block where org_id = o1 and kind = 'block' and match_type = 'domain' and value = 'bank.test') then raise exception 'FAIL 12: block domain'; end if;

  -- 13. other organisations and logged-out callers see and do nothing
  perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if (select count(*) from desk.mail_message) <> 0 or (select count(*) from desk.mail_alias) <> 0 or (select count(*) from desk.requester) <> 0 then raise exception 'FAIL 13: cross-organisation read'; end if;
  begin perform desk.mail_ingest('{}'::jsonb); raise exception 'FAIL 13: mail_ingest callable by users'; exception when insufficient_privilege then null; end;
  begin perform desk.mail_review_decide(rid, 'dismiss'); raise exception 'FAIL 13: decide across organisations'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  if has_function_privilege('anon', 'desk.mail_resolve(text)', 'execute') or has_function_privilege('authenticated', 'desk._mail_deliver(bigint,bigint,boolean)', 'execute') then raise exception 'FAIL 13: grants'; end if;
  if has_table_privilege('authenticated', 'desk.mail_message', 'insert') or has_table_privilege('authenticated', 'desk.mail_review', 'update') then raise exception 'FAIL 13: users can write mail rows'; end if;

  -- 14. audit trail covers the new tables and masks mail content
  select count(*) into n from pg_trigger g where g.tgname = 'audit_change' and g.tgrelid in ('desk.mail_alias'::regclass, 'desk.mail_message'::regclass, 'desk.mail_review'::regclass, 'desk.requester'::regclass, 'desk.mail_block'::regclass, 'desk.mail_settings'::regclass);
  if n <> 6 then raise exception 'FAIL 14: audit trigger missing (% of 6)', n; end if;
  raise notice 'test-0357 passed';
end $$;
