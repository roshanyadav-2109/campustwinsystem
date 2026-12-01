-- Self-test for 0367 (Alumni jobs, moderation, referrals, mentorship). Run through (0366 must be live):
--   SUPABASE_REF=uiakimzaixtfcklqlwqz python scripts/dry-run.py supabase/migrations/0367_alum_jobs_mentoring.sql scripts/test-0367.sql
-- Rolled back; any failure raises 'FAIL ...'.
do $$
declare
  ua uuid := gen_random_uuid(); um uuid := gen_random_uuid(); ux uuid := gen_random_uuid();
  u1 uuid := gen_random_uuid(); u2 uuid := gen_random_uuid(); u3 uuid := gen_random_uuid(); u4 uuid := gen_random_uuid(); us uuid := gen_random_uuid();
  o1 uuid := gen_random_uuid(); o2 uuid := gen_random_uuid();
  m1 bigint; m2 bigint; m3 bigint; m4 bigint; ms bigint; j1 bigint; j2 bigint; jo bigint; rq bigint; q1 bigint; q2 bigint; pr bigint; pr2 bigint; ses bigint;
  n int; st text; r record; missing text; t text;
begin
  insert into auth.users (id, email, aud, role) select x, 'qa-c3-' || substr(x::text, 1, 8) || '@example.com', 'authenticated', 'authenticated' from unnest(array[ua, um, ux, u1, u2, u3, u4, us]) x;
  insert into core.organisation (id, name) values (o1, 'Sample — alum C jobs'), (o2, 'Sample — alum C jobs other');
  insert into core.subscription (org_id, product_code, status) values (o1, 'alumni', 'active'), (o2, 'alumni', 'active');
  insert into alum.settings (org_id, display_name) values (o1, 'Sample — alum C jobs'), (o2, 'Sample — alum C jobs other');
  insert into alum.member (org_id, full_name, email, batch_year, programme, city, status, user_id, show_in_directory) values
    (o1, 'J One', 'j1@example.com', 2008, 'MBA', 'Pune', 'verified', u1, true), (o1, 'J Two', 'j2@example.com', 2012, 'MBA', 'Pune', 'verified', u2, true),
    (o1, 'J Three', 'j3@example.com', 2015, 'BTech', 'Delhi', 'verified', u3, true), (o1, 'J Four', 'j4@example.com', 2016, 'MBA', 'Pune', 'verified', u4, true);
  insert into alum.member (org_id, full_name, email, batch_year, programme, status, user_id, kind, adult_attested, source) values (o1, 'J Student', 'js@example.com', 2027, 'MBA', 'verified', us, 'student', true, 'admin');
  select id into m1 from alum.member where org_id = o1 and email = 'j1@example.com'; select id into m2 from alum.member where org_id = o1 and email = 'j2@example.com';
  select id into m3 from alum.member where org_id = o1 and email = 'j3@example.com'; select id into m4 from alum.member where org_id = o1 and email = 'j4@example.com';
  select id into ms from alum.member where org_id = o1 and email = 'js@example.com';
  insert into alum.role_grant (org_id, user_id, role, scope) values (o1, ua, 'office_admin', '{}'), (o1, um, 'moderator', '{}');

  -- 1. audit trail
  select string_agg(c.relname, ', ') into missing from pg_class c
  where c.relnamespace = 'alum'::regnamespace and c.relname in ('saved_job', 'referral_request', 'mentor_profile', 'mentor_program', 'mentee_request', 'mentor_pair', 'mentor_session', 'mentor_session_note', 'mentor_feedback')
    and not exists (select 1 from pg_trigger g where g.tgrelid = c.oid and not g.tgisinternal and g.tgname = 'audit_change');
  if missing is not null then raise exception 'FAIL 1: no audit trigger on %', missing; end if;

  -- 2. an alumnus posts: pending, hidden from others, cannot approve themselves; the moderator approves; an edit goes back to pending
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true); set local role authenticated;
  insert into alum.job (org_id, title, company, job_type, member_id, industry, remote) values (o1, 'Analyst', 'Acme', 'job', m1, 'finance', 'hybrid') returning id into j1;
  select moderation into st from alum.job where id = j1; if st <> 'pending' then raise exception 'FAIL 2: new post is %', st; end if;
  update alum.job set moderation = 'approved' where id = j1;
  select moderation into st from alum.job where id = j1; if st <> 'pending' then raise exception 'FAIL 2: poster approved own post'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u2, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from alum.job_board(o1); if n <> 0 then raise exception 'FAIL 2: pending post on the board (%)', n; end if;
  select count(*) into n from alum.job; if n <> 0 then raise exception 'FAIL 2: pending post readable (%)', n; end if;
  begin perform alum.job_moderate(j1, true); raise exception 'FAIL 2: alumnus moderated'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', um, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform alum.job_moderate(j1, false); raise exception 'FAIL 2: rejected without reason'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform alum.job_moderate(j1, true);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u2, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from alum.job_board(o1); if n <> 1 then raise exception 'FAIL 2: approved post missing (%)', n; end if;
  select count(*) into n from alum.job_board(o1, 'acm', 'job', 'hybrid', 'FINANCE'); if n <> 1 then raise exception 'FAIL 2: filters (%)', n; end if;
  select count(*) into n from alum.job_board(o1, null, 'internship'); if n <> 0 then raise exception 'FAIL 2: type filter (%)', n; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true); set local role authenticated;
  update alum.job set description = 'new text' where id = j1;
  select moderation into st from alum.job where id = j1; if st <> 'pending' then raise exception 'FAIL 2: edit stayed live (%)', st; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', um, 'role', 'authenticated')::text, true); set local role authenticated;
  perform alum.job_moderate(j1, true); reset role;

  -- 3. the office posts live at once; auto-approve for verified alumni when switched on
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true); set local role authenticated;
  insert into alum.job (org_id, title, company, job_type) values (o1, 'Office internship', 'Campus', 'internship') returning id into jo;
  select moderation into st from alum.job where id = jo; if st <> 'approved' then raise exception 'FAIL 3: office post %', st; end if;
  insert into alum.community_setting (org_id, jobs_auto_approve) values (o1, true);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u3, 'role', 'authenticated')::text, true); set local role authenticated;
  insert into alum.job (org_id, title, company, member_id, job_type) values (o1, 'Referral at Zeta', 'Zeta', m3, 'referral_offer') returning id into j2;
  select moderation into st from alum.job where id = j2; if st <> 'approved' then raise exception 'FAIL 3: auto-approve %', st; end if;
  reset role;

  -- 4. referrals: ask once, not on own or office posts, poster answers, others cannot, asker sees the answer
  perform set_config('request.jwt.claims', json_build_object('sub', us, 'role', 'authenticated')::text, true); set local role authenticated;
  rq := alum.referral_ask(j2, 'I am a final-year student interested in Zeta');
  begin perform alum.referral_ask(j2, 'again'); raise exception 'FAIL 4: asked twice'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform alum.referral_ask(jo, 'office post'); raise exception 'FAIL 4: referral on office post'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  select count(*) into n from alum.referral_list(o1, true); if n <> 1 then raise exception 'FAIL 4: my requests %', n; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u3, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform alum.referral_ask(j2, 'own post'); raise exception 'FAIL 4: asked on own post'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  select count(*) into n from alum.referral_list(o1); if n <> 1 then raise exception 'FAIL 4: poster inbox %', n; end if;
  perform alum.referral_decide(rq, true, 'Send me your CV');
  begin perform alum.referral_decide(rq, false); raise exception 'FAIL 4: answered twice'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u4, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from alum.referral_list(o1); if n <> 0 then raise exception 'FAIL 4: stranger sees requests'; end if;
  select count(*) into n from alum.referral_request; if n <> 0 then raise exception 'FAIL 4: stranger reads requests directly'; end if;
  begin perform alum.referral_decide(rq, false); raise exception 'FAIL 4: stranger answered'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  insert into alum.saved_job (org_id, job_id, member_id) values (o1, j1, m4);
  select count(*) into n from alum.job_board(o1, null, null, null, null, false, true); if n <> 1 then raise exception 'FAIL 4: saved jobs %', n; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', us, 'role', 'authenticated')::text, true); set local role authenticated;
  select my_referral into st from alum.job_board(o1) where id = j2; if st <> 'accepted' then raise exception 'FAIL 4: asker state %', st; end if;
  reset role;

  -- 5. mentoring: students cannot mentor; profile; suggestions score and exclude full or inactive mentors
  perform set_config('request.jwt.claims', json_build_object('sub', us, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform alum.mentor_profile_save(o1, array['career'], null, null, 1, true); raise exception 'FAIL 5: student mentor'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  q1 := alum.mentee_request_create(o1, 'Career', 'Need help choosing a path');
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true); set local role authenticated;
  perform alum.mentor_profile_save(o1, array['Career', 'finance'], 'Ten years in banking', 'Weekends', 1, true);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u2, 'role', 'authenticated')::text, true); set local role authenticated;
  perform alum.mentor_profile_save(o1, array['career planning'], null, null, 2, true);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u4, 'role', 'authenticated')::text, true); set local role authenticated;
  perform alum.mentor_profile_save(o1, array['career'], null, null, 2, false);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', us, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from alum.mentor_suggest(q1); if n <> 2 then raise exception 'FAIL 5: suggestions % (inactive mentor must not appear)', n; end if;
  select mentor_id into pr from alum.mentor_suggest(q1) limit 1; if pr <> m1 then raise exception 'FAIL 5: best match is not the exact-topic mentor'; end if;
  select count(*) into n from alum.mentor_suggest(q1) where company is not null; if n <> 0 then raise exception 'FAIL 5: employer shown against privacy default'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u3, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from alum.mentor_suggest(q1); if n <> 0 then raise exception 'FAIL 5: someone else sees my suggestions'; end if;
  reset role;

  -- 6. the mentee asks the mentor; the mentor accepts; capacity 1 means the next request is refused; notes stay private; office sees hours, not notes
  perform set_config('request.jwt.claims', json_build_object('sub', us, 'role', 'authenticated')::text, true); set local role authenticated;
  pr := alum.mentor_pair_request(q1, m1, 'Learn about banking');
  begin perform alum.mentor_pair_request(q1, m1); raise exception 'FAIL 6: asked twice'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from alum.mentor_inbox(o1); if n <> 1 then raise exception 'FAIL 6: inbox %', n; end if;
  perform alum.mentor_pair_respond(pr, true);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u3, 'role', 'authenticated')::text, true); set local role authenticated;
  q2 := alum.mentee_request_create(o1, 'Career', null);
  begin perform alum.mentor_pair_request(q2, m1); raise exception 'FAIL 6: mentor over capacity'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform alum.mentor_pair_respond(pr, false); raise exception 'FAIL 6: stranger answered'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  select count(*) into n from alum.mentor_pair; if n <> 0 then raise exception 'FAIL 6: stranger reads pairs'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', us, 'role', 'authenticated')::text, true); set local role authenticated;
  ses := alum.mentor_session_add(pr, now() - interval '2 days', 'online', 60);
  perform alum.mentor_session_set(ses, 'done');
  perform alum.mentor_note_save(ses, 'mentee private note');
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true); set local role authenticated;
  perform alum.mentor_note_save(ses, 'mentor private note');
  select count(*) into n from alum.mentor_session_note; if n <> 1 then raise exception 'FAIL 6: mentor sees % notes', n; end if;
  select body into t from alum.mentor_session_note; if t <> 'mentor private note' then raise exception 'FAIL 6: wrong note'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from alum.mentor_session_note; if n <> 0 then raise exception 'FAIL 6: office reads private notes'; end if;
  select * into r from alum.mentor_coordinator(o1) limit 1;
  if r.sessions <> 1 or r.hours <> 1.0 or r.quiet then raise exception 'FAIL 6: coordinator row % % %', r.sessions, r.hours, r.quiet; end if;
  pr2 := alum.mentor_pair_create(o1, m2, m4, 'Office pairing');
  select count(*) into n from alum.mentor_coordinator(o1, 'active'); if n <> 2 then raise exception 'FAIL 6: active pairs %', n; end if;
  reset role;
  -- a pair with no session for 30+ days is quiet
  update alum.mentor_pair set started_at = now() - interval '40 days' where id = pr2;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from alum.mentor_coordinator(o1) where quiet; if n <> 1 then raise exception 'FAIL 6: quiet pairs %', n; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u4, 'role', 'authenticated')::text, true); set local role authenticated;
  perform alum.mentor_pair_end(pr2, true, 5, 'Great');
  begin perform alum.mentor_pair_end(pr2, true); raise exception 'FAIL 6: ended twice'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;

  -- 7. nothing leaks to another organisation
  perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from alum.job_board(o1); if n <> 0 then raise exception 'FAIL 7: stranger job board'; end if;
  select count(*) into n from alum.mentor_coordinator(o1); if n <> 0 then raise exception 'FAIL 7: stranger coordinator'; end if;
  reset role;
end $$;
