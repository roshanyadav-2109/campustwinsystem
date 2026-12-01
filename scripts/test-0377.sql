-- Self-test for 0377 (Alumni business connect, yearbook, event photo album, job rule for trusted callers). Run through (0366, 0367 live):
--   SUPABASE_REF=uiakimzaixtfcklqlwqz python scripts/dry-run.py supabase/migrations/0377_alum_business_yearbook.sql scripts/test-0377.sql
do $$
declare
  ua uuid := gen_random_uuid(); um uuid := gen_random_uuid(); ub uuid := gen_random_uuid(); ux uuid := gen_random_uuid();
  u1 uuid := gen_random_uuid(); u2 uuid := gen_random_uuid(); u3 uuid := gen_random_uuid(); u4 uuid := gen_random_uuid();
  o1 uuid := gen_random_uuid(); o2 uuid := gen_random_uuid();
  m1 bigint; m2 bigint; m3 bigint; m4 bigint; b1 bigint; of1 bigint; of2 bigint; en1 bigint; en2 bigint; en3 bigint; ev bigint; ph bigint; n int; st text; k text; missing text; j bigint;
begin
  insert into auth.users (id, email, aud, role) select x, 'qa-c5-' || substr(x::text, 1, 8) || '@example.com', 'authenticated', 'authenticated' from unnest(array[ua, um, ub, ux, u1, u2, u3, u4]) x;
  insert into core.organisation (id, name) values (o1, 'Sample — alum C biz'), (o2, 'Sample — alum C biz other');
  insert into core.subscription (org_id, product_code, status) values (o1, 'alumni', 'active'), (o2, 'alumni', 'active');
  insert into alum.settings (org_id, display_name) values (o1, 'Sample — alum C biz'), (o2, 'Sample — alum C biz other');
  insert into alum.member (org_id, full_name, email, batch_year, programme, status, user_id) values
    (o1, 'B One', 'b1@example.com', 2010, 'MBA', 'verified', u1), (o1, 'B Two', 'b2@example.com', 2010, 'MBA', 'verified', u2),
    (o1, 'B Three', 'b3@example.com', 2011, 'BTech', 'verified', u3), (o1, 'B Four', 'b4@example.com', 2010, 'MBA', 'verified', u4);
  select id into m1 from alum.member where org_id = o1 and email = 'b1@example.com'; select id into m2 from alum.member where org_id = o1 and email = 'b2@example.com';
  select id into m3 from alum.member where org_id = o1 and email = 'b3@example.com'; select id into m4 from alum.member where org_id = o1 and email = 'b4@example.com';
  insert into alum.role_grant (org_id, user_id, role, scope) values (o1, ua, 'office_admin', '{}'), (o1, um, 'moderator', '{}'), (o1, ub, 'batch_admin', '{"batches":[2010]}');

  select string_agg(c.relname, ', ') into missing from pg_class c
  where c.relnamespace = 'alum'::regnamespace and c.relname in ('business', 'business_offer', 'yearbook', 'yearbook_entry', 'event_photo')
    and not exists (select 1 from pg_trigger g where g.tgrelid = c.oid and not g.tgisinternal and g.tgname = 'audit_change');
  if missing is not null then raise exception 'FAIL 1: no audit trigger on %', missing; end if;

  -- 2. a trusted caller with no signed-in person (demo rebuild, service role) publishes jobs at once
  insert into alum.job (org_id, title, company) values (o1, 'Demo job', 'Demo Co') returning id into j;
  select moderation into st from alum.job where id = j; if st <> 'approved' then raise exception 'FAIL 2: trusted job %', st; end if;

  -- 3. business: alumnus lists, pending, invisible to others, moderator approves, offers wait too, "hire an alumnus" service
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true); set local role authenticated;
  b1 := alum.business_save(o1, null, 'B One Consulting', 'consulting', 'Strategy for small firms', 'Pune', 'https://example.com', 'hello@example.com', null);
  of1 := alum.business_offer_save(b1, 'offer', '10 percent for alumni', 'Quote the batch year', '10% off', current_date + 30, 'mailto:hello@example.com');
  of2 := alum.business_offer_save(b1, 'service', 'Hire an alumnus: strategy workshops', null, null, null, null);
  begin perform alum.business_save(o1, null, 'x', null, null, null, 'http://insecure', null, null); raise exception 'FAIL 3: http website'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  select count(*) into n from alum.business_directory(o1, null, null, true); if n <> 1 then raise exception 'FAIL 3: my business %', n; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u2, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from alum.business_directory(o1); if n <> 0 then raise exception 'FAIL 3: pending business listed'; end if;
  select count(*) into n from alum.business; if n <> 0 then raise exception 'FAIL 3: pending business readable'; end if;
  begin perform alum.business_moderate('business', b1, true); raise exception 'FAIL 3: alumnus moderated'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', um, 'role', 'authenticated')::text, true); set local role authenticated;
  perform alum.business_moderate('business', b1, true); perform alum.business_moderate('offer', of1, true);
  begin perform alum.business_moderate('offer', of2, false); raise exception 'FAIL 3: rejected without reason'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform alum.business_moderate('offer', of2, true);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u2, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from alum.business_directory(o1); if n <> 1 then raise exception 'FAIL 3: approved business not listed'; end if;
  select count(*) into n from alum.business_directory(o1, null, 'service'); if n <> 1 then raise exception 'FAIL 3: service filter'; end if;
  select jsonb_array_length(items) into n from alum.business_directory(o1); if n <> 2 then raise exception 'FAIL 3: items %', n; end if;
  begin perform alum.business_close('business', b1); raise exception 'FAIL 3: closed another person''s business'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true); set local role authenticated;
  perform alum.business_save(o1, b1, 'B One Consulting', 'consulting', 'Edited', 'Pune', 'https://example.com', null, null);
  select status into st from alum.business where id = b1; if st <> 'pending' then raise exception 'FAIL 3: edit stayed live'; end if;
  reset role;

  -- 4. yearbook: own batch only; entries wait; batch admin of that batch approves; another batch's admin cannot; photo key shape enforced
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true); set local role authenticated;
  en1 := alum.yearbook_entry_add(o1, 2010, 'message', 'Best years of our lives');
  begin perform alum.yearbook_entry_add(o1, 2011, 'message', 'wrong batch'); raise exception 'FAIL 4: wrote in another batch'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform alum.yearbook_entry_add(o1, 2010, 'photo', null, 'alumni/other/anything.jpg'); raise exception 'FAIL 4: bad photo key'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  en3 := alum.yearbook_entry_add(o1, 2010, 'photo', 'On the lawn', 'alumni/' || o1::text || '/album/yearbook/1/' || m1::text || '/abc-123.jpg');
  select count(*) into n from alum.yearbook_entries(o1, 2010, 'approved'); if n <> 2 then raise exception 'FAIL 4: author sees own pending (%)', n; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u2, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from alum.yearbook_entries(o1, 2010, 'approved'); if n <> 0 then raise exception 'FAIL 4: pending entry visible to batchmate'; end if;
  if alum.yearbook_photo_key(en3) is not null then raise exception 'FAIL 4: pending photo key to batchmate'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from alum.yearbook_entries(o1, 2010, 'pending'); if n <> 2 then raise exception 'FAIL 4: admin pending list %', n; end if;
  perform alum.yearbook_entry_action(en1, 'approve'); perform alum.yearbook_entry_action(en3, 'approve');
  begin perform alum.yearbook_entry_action(en1, 'hide', ''); raise exception 'FAIL 4: hid without reason'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u2, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from alum.yearbook_entries(o1, 2010, 'approved'); if n <> 2 then raise exception 'FAIL 4: batchmate sees % approved', n; end if;
  if alum.yearbook_photo_key(en3) is null then raise exception 'FAIL 4: batchmate cannot open approved photo'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u3, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from alum.yearbook_entries(o1, 2010, 'approved'); if n <> 0 then raise exception 'FAIL 4: other batch reads this yearbook'; end if;
  select count(*) into n from alum.yearbook_entry; if n <> 0 then raise exception 'FAIL 4: other batch reads entries directly'; end if;
  if alum.yearbook_photo_key(en3) is not null then raise exception 'FAIL 4: other batch got the photo key'; end if;
  begin perform alum.yearbook_entry_action(en1, 'hide', 'x'); raise exception 'FAIL 4: other batch moderated'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true); set local role authenticated;
  k := alum.yearbook_entry_remove(en3); if k is null then raise exception 'FAIL 4: removed photo key not returned'; end if;
  reset role;

  -- 5. event album: registered people add, wait, an admin approves, outsiders see nothing
  insert into alum.event (org_id, title, starts_at) values (o1, 'Reunion', now() - interval '1 day') returning id into ev;
  insert into alum.registration (org_id, event_id, member_id, status) values (o1, ev, m1, 'confirmed'), (o1, ev, m2, 'confirmed');
  perform set_config('request.jwt.claims', json_build_object('sub', u3, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform alum.event_photo_add(ev, 'alumni/' || o1::text || '/album/event/' || ev::text || '/' || m3::text || '/a.jpg'); raise exception 'FAIL 5: unregistered added a photo'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true); set local role authenticated;
  ph := alum.event_photo_add(ev, 'alumni/' || o1::text || '/album/event/' || ev::text || '/' || m1::text || '/a.jpg', 'Group photo');
  begin perform alum.event_photo_add(ev, 'alumni/' || o2::text || '/album/event/1/1/a.jpg'); raise exception 'FAIL 5: key of another org accepted'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u2, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from alum.event_photos(ev); if n <> 0 then raise exception 'FAIL 5: pending photo shown'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true); set local role authenticated;
  perform alum.event_photo_action(ph, 'approve');
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u2, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from alum.event_photos(ev); if n <> 1 then raise exception 'FAIL 5: approved photo not shown'; end if;
  if alum.event_photo_key(ph) is null then raise exception 'FAIL 5: registered person cannot open it'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u4, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from alum.event_photos(ev); if n <> 0 then raise exception 'FAIL 5: unregistered sees album'; end if;
  if alum.event_photo_key(ph) is not null then raise exception 'FAIL 5: unregistered got key'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from alum.business_directory(o1); if n <> 0 then raise exception 'FAIL 6: stranger sees businesses'; end if;
  select count(*) into n from alum.yearbook_list(o1); if n <> 0 then raise exception 'FAIL 6: stranger sees yearbooks'; end if;
  reset role;
end $$;
