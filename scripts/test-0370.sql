-- Self-test for 0370 (Alumni E: news, achievements, notifications, newsletter, chat, surveys, moderation). Run (0361-0367 live):
--   SUPABASE_REF=uiakimzaixtfcklqlwqz python scripts/dry-run.py supabase/migrations/0370_alum_news_surveys_chat.sql scripts/test-0370.sql
-- Rolled back; any failure raises 'FAIL ...'.
do $$
declare
  ua uuid := gen_random_uuid(); um uuid := gen_random_uuid(); ux uuid := gen_random_uuid(); uv uuid := gen_random_uuid();
  u1 uuid := gen_random_uuid(); u2 uuid := gen_random_uuid(); u3 uuid := gen_random_uuid(); u4 uuid := gen_random_uuid(); u5 uuid := gen_random_uuid(); u6 uuid := gen_random_uuid(); u7 uuid := gen_random_uuid();
  o1 uuid := gen_random_uuid(); o2 uuid := gen_random_uuid();
  m1 bigint; m2 bigint; m3 bigint; m4 bigint; m5 bigint; m6 bigint; m7 bigint; ch bigint;
  p1 bigint; p2 bigint; p3 bigint; th bigint; msg bigint; rp bigint; sv bigint; sa bigint; q1 bigint; q2 bigint; q3 bigint; nl bigint; sn bigint;
  n int; t text; j jsonb; r record; missing text;
begin
  insert into auth.users (id, email, aud, role) select x, 'qa-e1-' || substr(x::text, 1, 8) || '@example.com', 'authenticated', 'authenticated'
    from unnest(array[ua, um, ux, uv, u1, u2, u3, u4, u5, u6, u7]) x;
  insert into core.organisation (id, name) values (o1, 'Sample — alum E one'), (o2, 'Sample — alum E two');
  insert into core.subscription (org_id, product_code, status) values (o1, 'alumni', 'active'), (o2, 'alumni', 'active');
  insert into alum.settings (org_id, display_name) values (o1, 'Sample — alum E one'), (o2, 'Sample — alum E two');
  insert into alum.member (org_id, full_name, email, batch_year, programme, city, status, user_id, show_in_directory) values
    (o1, 'E One', 'e1@example.com', 2008, 'MBA', 'Pune', 'verified', u1, true), (o1, 'E Two', 'e2@example.com', 2012, 'MBA', 'Pune', 'verified', u2, true),
    (o1, 'E Three', 'e3@example.com', 2015, 'BTech', 'Delhi', 'verified', u3, true), (o1, 'E Four', 'e4@example.com', 2016, 'MBA', 'Pune', 'verified', u4, true),
    (o1, 'E Five', 'e5@example.com', 2016, 'MBA', 'Pune', 'verified', u5, true), (o1, 'E Six', 'e6@example.com', 2016, 'MBA', 'Pune', 'verified', u6, true),
    (o1, 'E Seven', 'e7@example.com', 2016, 'MBA', 'Pune', 'pending', u7, true);
  select id into m1 from alum.member where org_id = o1 and email = 'e1@example.com'; select id into m2 from alum.member where org_id = o1 and email = 'e2@example.com';
  select id into m3 from alum.member where org_id = o1 and email = 'e3@example.com'; select id into m4 from alum.member where org_id = o1 and email = 'e4@example.com';
  select id into m5 from alum.member where org_id = o1 and email = 'e5@example.com'; select id into m6 from alum.member where org_id = o1 and email = 'e6@example.com';
  select id into m7 from alum.member where org_id = o1 and email = 'e7@example.com';
  insert into alum.role_grant (org_id, user_id, role, scope) values (o1, ua, 'office_admin', '{}'), (o1, um, 'moderator', '{}'), (o1, uv, 'viewer', '{}');
  insert into core.membership (org_id, user_id, role) values (o2, ux, 'owner');
  insert into alum.chapter (org_id, name, kind) values (o1, 'Pune chapter', 'city') returning id into ch;
  insert into alum.chapter_member (org_id, chapter_id, member_id) values (o1, ch, m1), (o1, ch, m2);

  -- 1. private tables carry no audit trigger; every other new table has one
  select string_agg(c.relname, ', ') into missing from pg_class c
   where c.relnamespace = 'alum'::regnamespace and c.relname in ('member_sanction', 'notification', 'newsletter', 'outbox', 'chat_pref', 'chat_thread', 'chat_participant', 'chat_block', 'survey', 'survey_question', 'survey_done')
     and not exists (select 1 from pg_trigger g where g.tgrelid = c.oid and not g.tgisinternal and g.tgname = 'audit_change');
  if missing is not null then raise exception 'FAIL 1: no audit trigger on %', missing; end if;
  if exists (select 1 from pg_trigger g where g.tgname = 'audit_change' and g.tgrelid in ('alum.chat_message'::regclass, 'alum.survey_response'::regclass, 'alum.chat_report'::regclass)) then
    raise exception 'FAIL 1: audit trigger on a private table'; end if;

  -- 2. posts: office announcement to chapter only; others never see it; draft hidden; achievement flow
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true); set local role authenticated;
  insert into alum.post (org_id, title, body, kind, audience, chapter_id) values (o1, 'Pune meet', 'Come', 'announcement', 'chapter', ch) returning id into p1;
  insert into alum.post (org_id, title, body, kind, audience, status) values (o1, 'Draft', 'x', 'news', 'all', 'draft') returning id into p2;
  insert into alum.post (org_id, title, body) values (o1, 'Plain news', 'n');
  reset role;
  select count(*) into n from alum.notification where kind = 'announcement' and ref = p1::text; if n <> 2 then raise exception 'FAIL 2: announcement notified % (want 2 chapter members)', n; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from alum.post where org_id = o1; if n <> 2 then raise exception 'FAIL 2: chapter member sees % posts (want 2)', n; end if;
  select count(*) into n from alum.notification; if n <> 1 then raise exception 'FAIL 2: own bell has % (want 1)', n; end if;
  if alum.notification_count(o1) <> 1 then raise exception 'FAIL 2: count'; end if;
  perform alum.notification_read(o1);
  if alum.notification_count(o1) <> 0 then raise exception 'FAIL 2: not marked read'; end if;
  begin insert into alum.post (org_id, title, body) values (o1, 'Sneaky', 'x'); raise exception 'FAIL 2: alumnus wrote news'; exception when insufficient_privilege or check_violation then null; end;
  p3 := alum.achievement_submit(o1, 'Promoted to VP', 'Big day', 'https://example.com/proof');
  begin perform alum.achievement_submit(o1, 'Bad proof', 'x', 'http://example.com'); raise exception 'FAIL 2: http proof accepted'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  select count(*) into n from alum.post where kind = 'achievement'; if n <> 1 then raise exception 'FAIL 2: author cannot see own pending achievement'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u3, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from alum.post where kind = 'achievement'; if n <> 0 then raise exception 'FAIL 2: pending achievement visible to others'; end if;
  begin perform alum.post_moderate(o1, p3, 'approve'); raise exception 'FAIL 2: alumnus approved'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', um, 'role', 'authenticated')::text, true); set local role authenticated;
  j := alum.moderation_queue(o1); if jsonb_array_length(j) <> 1 then raise exception 'FAIL 2: queue has % items (want 1)', jsonb_array_length(j); end if;
  begin perform alum.post_moderate(o1, p3, 'reject'); raise exception 'FAIL 2: reject without reason'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform alum.post_moderate(o1, p3, 'approve');
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u3, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from alum.post where kind = 'achievement'; if n <> 1 then raise exception 'FAIL 2: approved achievement not visible'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u7, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from alum.post; if n <> 0 then raise exception 'FAIL 2: pending alumnus reads posts (%)', n; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from alum.post where org_id = o1; if n <> 0 then raise exception 'FAIL 2: other organisation reads posts'; end if;
  reset role;

  -- 3. newsletter: office builds and publishes; bell for everyone verified; mail queued only with consent
  insert into alum.consent (org_id, member_id, purpose, granted, at) values (o1, m1, 'communications', true, now()), (o1, m2, 'communications', true, now() - interval '1 hour'), (o1, m2, 'communications', false, now());
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true); set local role authenticated;
  j := alum.newsletter_build(o1, 30);
  if jsonb_array_length(j -> 'posts') < 2 then raise exception 'FAIL 3: build found % posts', jsonb_array_length(j -> 'posts'); end if;
  nl := alum.newsletter_save(o1, null, 'December news', 'Hello', j -> 'posts');
  j := alum.newsletter_publish(o1, nl);
  if (j ->> 'bell')::int <> 6 then raise exception 'FAIL 3: bell % (want 6 verified)', j ->> 'bell'; end if;
  if (j ->> 'queued_mail')::int <> 1 then raise exception 'FAIL 3: mail queued % (want 1: m2 withdrew)', j ->> 'queued_mail'; end if;
  begin perform alum.newsletter_publish(o1, nl); raise exception 'FAIL 3: published twice'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u4, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from alum.newsletter; if n <> 1 then raise exception 'FAIL 3: member cannot read the archive'; end if;
  select count(*) into n from alum.outbox; if n <> 0 then raise exception 'FAIL 3: member reads the outbox'; end if;
  reset role;

  -- 4. chat: rules, privacy, reports, rate limit
  perform set_config('request.jwt.claims', json_build_object('sub', u3, 'role', 'authenticated')::text, true); set local role authenticated;
  th := alum.chat_start(o1, m4);
  msg := alum.chat_send(o1, th, 'Hello Four');
  begin perform alum.chat_start(o1, m7); raise exception 'FAIL 4: messaged a pending member'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform 1 from alum.chat_message; raise exception 'FAIL 4: chat table readable directly'; exception when insufficient_privilege then null; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u5, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform alum.chat_send(o1, th, 'I am not in this'); raise exception 'FAIL 4: outsider sent'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform alum.chat_messages(o1, th); raise exception 'FAIL 4: outsider read'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u4, 'role', 'authenticated')::text, true); set local role authenticated;
  if alum.chat_unread(o1) <> 1 then raise exception 'FAIL 4: unread %', alum.chat_unread(o1); end if;
  j := alum.chat_messages(o1, th);
  if jsonb_array_length(j) <> 1 or alum.chat_unread(o1) <> 0 then raise exception 'FAIL 4: read'; end if;
  perform alum.chat_report(o1, msg, 'rude');
  perform alum.chat_pref_set(o1, false);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u3, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform alum.chat_send(o1, th, 'again'); raise exception 'FAIL 4: sent to someone who switched messages off'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  -- staff read only the reported message; audit trail holds no chat text
  select count(*) into n from alum.audit_event where org_id = o1 and (new_data::text like '%Hello Four%'); if n <> 0 then raise exception 'FAIL 4: chat text in audit trail'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform 1 from alum.chat_message; raise exception 'FAIL 4: office reads chat table'; exception when insufficient_privilege then null; end;
  begin perform alum.chat_messages(o1, th); raise exception 'FAIL 4: office read the thread'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  j := alum.chat_reports(o1); if jsonb_array_length(j) <> 1 or (j -> 0 ->> 'body') <> 'Hello Four' then raise exception 'FAIL 4: report view %', j; end if;
  rp := (j -> 0 ->> 'id')::bigint;
  perform alum.chat_report_action(o1, rp, 'mute', 'abuse');
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u3, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform alum.chat_send(o1, th, 'muted?'); raise exception 'FAIL 4: muted member sent'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  select count(*) into n from alum.access_event where org_id = o1 and entity = 'chat_report'; if n < 1 then raise exception 'FAIL 4: report look not logged'; end if;
  -- chapter group
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true); set local role authenticated;
  th := alum.chat_open_chapter(o1, ch); perform alum.chat_send(o1, th, 'Hi chapter');
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u4, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform alum.chat_open_chapter(o1, ch); raise exception 'FAIL 4: non-member joined chapter chat'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u2, 'role', 'authenticated')::text, true); set local role authenticated;
  th := alum.chat_open_chapter(o1, ch);
  if jsonb_array_length(alum.chat_messages(o1, th)) <> 1 then raise exception 'FAIL 4: chapter chat history'; end if;
  reset role;
  -- new members: 20 a day
  update alum.member set created_at = now() where id = m5;
  perform set_config('request.jwt.claims', json_build_object('sub', u5, 'role', 'authenticated')::text, true); set local role authenticated;
  th := alum.chat_start(o1, m6);
  for n in 1..20 loop perform alum.chat_send(o1, th, 'm' || n); end loop;
  begin perform alum.chat_send(o1, th, 'one too many'); raise exception 'FAIL 4: 21st message sent'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;

  -- 5. surveys
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true); set local role authenticated;
  sv := alum.survey_from_template(o1, 'naac_feedback');
  select count(*) into n from alum.survey_question where survey_id = sv; if n <> 8 then raise exception 'FAIL 5: template made % questions', n; end if;
  begin perform alum.survey_respond(o1, sv, '{}'); raise exception 'FAIL 5: draft survey answered'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform alum.survey_publish(o1, sv);
  sa := alum.survey_save(o1, null, 'Anon pulse', 'custom', null, 'all', null, null, true, null, null);
  q1 := alum.survey_question_save(o1, sa, null, 1, 'scale', 'How was it?', '["1","2","3","4","5"]', true);
  q2 := alum.survey_question_save(o1, sa, null, 2, 'text', 'Tell us', null, false);
  q3 := alum.survey_question_save(o1, sa, null, 3, 'multi', 'Pick', '["a","b","c"]', false);
  perform alum.survey_publish(o1, sa);
  reset role;
  select count(*) into n from alum.notification where org_id = o1 and kind = 'survey'; if n <> 12 then raise exception 'FAIL 5: survey notified % (want 12)', n; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true); set local role authenticated;
  perform alum.survey_respond(o1, sa, jsonb_build_object(q1::text, 4, q2::text, 'fine', q3::text, '["a","c"]'::jsonb));
  begin perform alum.survey_respond(o1, sa, jsonb_build_object(q1::text, 4)); raise exception 'FAIL 5: answered twice'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform 1 from alum.survey_response; raise exception 'FAIL 5: responses readable'; exception when insufficient_privilege then null; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u2, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform alum.survey_respond(o1, sa, jsonb_build_object(q1::text, 9)); raise exception 'FAIL 5: out-of-range rating'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform alum.survey_respond(o1, sa, '{}'); raise exception 'FAIL 5: required skipped'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform alum.survey_respond(o1, sa, jsonb_build_object(q1::text, 5));
  reset role;
  -- anonymous: the answer row has no member; staff see counts only until five answers
  select count(*) into n from alum.survey_response where survey_id = sa and member_id is not null; if n <> 0 then raise exception 'FAIL 5: anonymous answer linked'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true); set local role authenticated;
  j := alum.survey_results(o1, sa);
  if not (j ->> 'suppressed')::boolean or (j ->> 'responses')::int <> 2 then raise exception 'FAIL 5: small anonymous results shown %', j; end if;
  begin perform alum.survey_export(o1, sa); raise exception 'FAIL 5: small anonymous export'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform alum.survey_question_save(o1, sa, null, 4, 'text', 'late', null, false); raise exception 'FAIL 5: edited after answers'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  for r in select u from unnest(array[u3, u4, u5]) u loop
    perform set_config('request.jwt.claims', json_build_object('sub', r.u, 'role', 'authenticated')::text, true); set local role authenticated;
    perform alum.survey_respond(o1, sa, jsonb_build_object(q1::text, 3));
    reset role;
  end loop;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true); set local role authenticated;
  j := alum.survey_results(o1, sa);
  if (j ->> 'suppressed')::boolean or (j -> 'questions' -> 0 ->> 'avg')::numeric <> 3.6 then raise exception 'FAIL 5: results %', j; end if;
  if (j ->> 'eligible')::int <> 6 then raise exception 'FAIL 5: eligible %', j ->> 'eligible'; end if;
  j := alum.survey_export(o1, sa);
  if jsonb_array_length(j -> 'rows') <> 5 or exists (select 1 from jsonb_array_elements(j -> 'rows') x where x ->> 'name' is not null) then raise exception 'FAIL 5: anonymous export carries names'; end if;
  perform alum.survey_publish(o1, sv, true);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u4, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform alum.survey_respond(o1, sv, '{}'); raise exception 'FAIL 5: closed survey answered'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  j := alum.my_surveys(o1); if jsonb_array_length(j) <> 1 then raise exception 'FAIL 5: my_surveys %', j; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uv, 'role', 'authenticated')::text, true); set local role authenticated;
  j := alum.survey_results(o1, sv);
  begin perform alum.survey_save(o1, null, 'x', 'custom', null, 'all', null, null, false, null, null); raise exception 'FAIL 5: viewer edited surveys'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;

  -- 6. sanctions: suspend blocks achievements; lift restores
  perform set_config('request.jwt.claims', json_build_object('sub', um, 'role', 'authenticated')::text, true); set local role authenticated;
  sn := alum.sanction_set(o1, m6, 'suspend', 'spam', null);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u6, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform alum.achievement_submit(o1, 'x', 'y'); raise exception 'FAIL 6: suspended member posted'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', um, 'role', 'authenticated')::text, true); set local role authenticated;
  perform alum.sanction_lift(o1, sn);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u6, 'role', 'authenticated')::text, true); set local role authenticated;
  perform alum.achievement_submit(o1, 'ok', 'y');
  reset role;
end $$;
