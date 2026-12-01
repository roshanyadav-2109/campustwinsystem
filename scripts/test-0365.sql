-- Self-test for 0365 (Alumni chapters, batch groups, group wall). Run through:
--   SUPABASE_REF=uiakimzaixtfcklqlwqz python scripts/dry-run.py supabase/migrations/0365_alum_chapters_groups.sql scripts/test-0365.sql
-- Rolled back; any failure raises 'FAIL ...'.
do $$
declare
  ua uuid := gen_random_uuid(); uc uuid := gen_random_uuid(); uc2 uuid := gen_random_uuid(); um uuid := gen_random_uuid();
  u1 uuid := gen_random_uuid(); u2 uuid := gen_random_uuid(); u3 uuid := gen_random_uuid(); u4 uuid := gen_random_uuid(); u5 uuid := gen_random_uuid(); ux uuid := gen_random_uuid();
  o1 uuid := gen_random_uuid(); o2 uuid := gen_random_uuid();
  m1 bigint; m2 bigint; m3 bigint; m4 bigint; m5 bigint; ch bigint; ch2 bigint; bch bigint; p1 bigint; p2 bigint; n int; st text; r record; missing text;
begin
  insert into auth.users (id, email, aud, role) select x, 'qa-c1-' || substr(x::text, 1, 8) || '@example.com', 'authenticated', 'authenticated'
    from unnest(array[ua, uc, uc2, um, u1, u2, u3, u4, u5, ux]) x;
  insert into core.organisation (id, name) values (o1, 'Sample — alum C'), (o2, 'Sample — alum C other');
  insert into core.subscription (org_id, product_code, status) values (o1, 'alumni', 'active'), (o2, 'alumni', 'active');
  insert into alum.settings (org_id, display_name) values (o1, 'Sample — alum C'), (o2, 'Sample — alum C other');
  insert into alum.member (org_id, full_name, email, batch_year, status, user_id, show_in_directory) values
    (o1, 'C One', 'c1@example.com', 2010, 'verified', u1, true), (o1, 'C Two', 'c2@example.com', 2010, 'verified', u2, false),
    (o1, 'C Three', 'c3@example.com', 2011, 'verified', u3, true), (o1, 'C Four', 'c4@example.com', 2012, 'verified', u4, true),
    (o1, 'C Five', 'c5@example.com', 2012, 'pending', u5, true);
  select id into m1 from alum.member where org_id = o1 and email = 'c1@example.com'; select id into m2 from alum.member where org_id = o1 and email = 'c2@example.com';
  select id into m3 from alum.member where org_id = o1 and email = 'c3@example.com'; select id into m4 from alum.member where org_id = o1 and email = 'c4@example.com';
  select id into m5 from alum.member where org_id = o1 and email = 'c5@example.com';
  insert into alum.role_grant (org_id, user_id, role, scope) values (o1, ua, 'office_admin', '{}'), (o1, um, 'moderator', '{}');

  -- 1. every new table has the audit trail
  select string_agg(c.relname, ', ') into missing from pg_class c
  where c.relnamespace = 'alum'::regnamespace and c.relname in ('chapter', 'chapter_member', 'group_post', 'group_report')
    and not exists (select 1 from pg_trigger g where g.tgrelid = c.oid and not g.tgisinternal and g.tgname = 'audit_change');
  if missing is not null then raise exception 'FAIL 1: no audit trigger on %', missing; end if;

  -- 2. the office makes batch groups in one call; a verified alumnus is in theirs, a pending one is not
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true); set local role authenticated;
  select * into r from alum.chapter_sync_batches(o1);
  reset role;
  if r.chapters_made <> 3 or r.members_added <> 4 then raise exception 'FAIL 2: sync made %/%', r.chapters_made, r.members_added; end if;
  if exists (select 1 from alum.chapter_member where member_id = m5) then raise exception 'FAIL 2: pending alumnus placed'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true); set local role authenticated;
  select * into r from alum.chapter_sync_batches(o1); reset role;
  if r.chapters_made <> 0 or r.members_added <> 0 then raise exception 'FAIL 2: sync not idempotent'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform alum.chapter_sync_batches(o1); raise exception 'FAIL 2: alumnus synced batches'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;

  -- 3. only an office admin creates a chapter; alumni read, cannot write
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true); set local role authenticated;
  begin insert into alum.chapter (org_id, name, kind) values (o1, 'Sneaky', 'city'); raise exception 'FAIL 3: alumnus made a chapter'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  select count(*) into n from alum.chapter; reset role;
  if n <> 3 then raise exception 'FAIL 3: alumnus sees % chapters', n; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true); set local role authenticated;
  insert into alum.chapter (org_id, name, kind, join_policy) values (o1, 'Pune', 'city', 'open'), (o1, 'Robotics club', 'interest', 'approval');
  reset role;
  select id into ch from alum.chapter where org_id = o1 and name = 'Pune'; select id into ch2 from alum.chapter where org_id = o1 and name = 'Robotics club';
  select id into bch from alum.chapter where org_id = o1 and batch_year = 2010;

  -- 4. join: open is active at once, approval waits; a pending record cannot join; a stranger sees nothing
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true); set local role authenticated;
  if alum.chapter_join(ch) <> 'active' then raise exception 'FAIL 4: open join'; end if;
  if alum.chapter_join(ch2) <> 'pending' then raise exception 'FAIL 4: approval join'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u5, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform alum.chapter_join(ch); raise exception 'FAIL 4: pending alumnus joined'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from alum.chapter; reset role;
  if n <> 0 then raise exception 'FAIL 4: stranger sees chapters'; end if;

  -- 5. chapter admin with scope decides; one with another scope cannot
  insert into alum.role_grant (org_id, user_id, role, scope) values (o1, uc, 'chapter_admin', jsonb_build_object('chapters', jsonb_build_array(ch2))), (o1, uc2, 'chapter_admin', '{"chapters":[999999]}');
  perform set_config('request.jwt.claims', json_build_object('sub', uc2, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform alum.chapter_member_action(ch2, m1, 'approve'); raise exception 'FAIL 5: wrong scope approved'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true); set local role authenticated;
  perform alum.chapter_member_action(ch2, m1, 'approve');
  perform alum.chapter_member_action(ch2, m1, 'make_admin');
  reset role;
  if (select role from alum.chapter_member where chapter_id = ch2 and member_id = m1) <> 'admin' then raise exception 'FAIL 5: decision not applied'; end if;

  -- 6. the wall: members post, outsiders cannot, announcements only by admins, comments
  perform set_config('request.jwt.claims', json_build_object('sub', u3, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform alum.group_post_create(ch, 'Hello Pune'); raise exception 'FAIL 6: non-member posted'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform alum.chapter_join(ch);
  p1 := alum.group_post_create(ch, 'Meetup next week?');
  begin perform alum.group_post_create(ch, 'Notice', null, 'announcement'); raise exception 'FAIL 6: member made an announcement'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true); set local role authenticated;
  p2 := alum.group_post_create(ch, 'I am in', p1);
  select count(*) into n from alum.group_feed(ch); if n <> 1 then raise exception 'FAIL 6: feed shows % top posts', n; end if;
  select replies into n from alum.group_feed(ch) limit 1; if n <> 1 then raise exception 'FAIL 6: reply count %', n; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u4, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from alum.group_feed(ch); if n <> 0 then raise exception 'FAIL 6: outsider reads the wall'; end if;
  select count(*) into n from alum.group_post; if n <> 0 then raise exception 'FAIL 6: outsider reads posts directly'; end if;
  reset role;

  -- 7. reports: three different members hold the post; the moderator hides with a reason and restores
  insert into alum.chapter_member (org_id, chapter_id, member_id) values (o1, ch, m2), (o1, ch, m4) on conflict do nothing;
  perform set_config('request.jwt.claims', json_build_object('sub', u2, 'role', 'authenticated')::text, true); set local role authenticated;
  perform alum.group_post_report(p1, 'spam'); perform alum.group_post_report(p1, 'spam again');
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u4, 'role', 'authenticated')::text, true); set local role authenticated;
  perform alum.group_post_report(p1, 'rude');
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true); set local role authenticated;
  perform alum.group_post_report(p1, 'third');
  reset role;
  select status into st from alum.group_post where id = p1;
  if st <> 'held' then raise exception 'FAIL 7: post is % after 3 reporters', st; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform alum.group_post_action(p1, 'hide', 'no'); raise exception 'FAIL 7: member moderated'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', um, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform alum.group_post_action(p1, 'hide', ''); raise exception 'FAIL 7: hid without a reason'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform alum.group_post_action(p1, 'hide', 'Spam');
  reset role;
  select status into st from alum.group_post where id = p1; if st <> 'hidden' then raise exception 'FAIL 7: not hidden'; end if;
  if exists (select 1 from alum.group_report where post_id = p1 and status = 'open') then raise exception 'FAIL 7: reports left open'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', u3, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from alum.group_feed(ch); if n <> 1 then raise exception 'FAIL 7: author cannot see own hidden post'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u2, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from alum.group_feed(ch); if n <> 0 then raise exception 'FAIL 7: hidden post visible to members'; end if;
  reset role;

  -- 8. roster: members see directory-listed people only (C Two opted out), admins see everyone
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from alum.chapter_roster(ch); reset role;
  if n <> 3 then raise exception 'FAIL 8: roster shows % to a member (expected 3)', n; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from alum.chapter_roster(ch); reset role;
  if n <> 4 then raise exception 'FAIL 8: admin roster %', n; end if;

  -- 9. only active people are in chapter_member; a pending ask, a leaver and a removed person are not; leavers are not put back by the sync
  if exists (select 1 from alum.chapter_member where chapter_id = ch2 and member_id <> m1) then raise exception 'FAIL 9: pending person is a member'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', u2, 'role', 'authenticated')::text, true); set local role authenticated;
  perform alum.chapter_leave(bch); perform alum.chapter_sync_me(o1);
  reset role;
  if exists (select 1 from alum.chapter_member where chapter_id = bch and member_id = m2) then raise exception 'FAIL 9: leaver put back'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true); set local role authenticated;
  perform alum.chapter_member_action(bch, m1, 'remove'); select * into r from alum.chapter_sync_batches(o1);
  reset role;
  if exists (select 1 from alum.chapter_member where chapter_id = bch and member_id = m1) then raise exception 'FAIL 9: removed person put back'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform alum.chapter_join(bch); raise exception 'FAIL 9: removed person rejoined'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
end $$;
