-- Self-test for 0444 (shared email rule + Placement, M9, calendar subscription links).
--   python scripts/dry-run.py supabase/migrations/0444_plc_g_email_calendar.sql scripts/test-0444.sql
do $$
declare
  uh uuid := gen_random_uuid(); us uuid := gen_random_uuid(); ux uuid := gen_random_uuid(); o1 uuid := gen_random_uuid();
  s1 bigint; c1 bigint; tag text := substr(gen_random_uuid()::text, 1, 8); tok text; tok2 text; j jsonb;
begin
  insert into auth.users (id, email, aud, role) select x, 'qa-plcg4-' || substr(x::text, 1, 8) || '@example.com', 'authenticated', 'authenticated' from unnest(array[uh, us, ux]) x;
  insert into core.organisation (id, name) values (o1, 'Sample — plc G email');
  insert into core.subscription (org_id, product_code, status) values (o1, 'placement', 'active');
  insert into core.membership (org_id, user_id, role) values (o1, uh, 'owner');
  insert into plc.student (org_id, roll_number, full_name, email, batch_year, user_id) values (o1, 'E1', 'Email Stu', 'qa-g4-stu-' || tag || '@example.com', 2027, us) returning id into s1;
  insert into plc.company (org_id, name) values (o1, 'Mail Co') returning id into c1;
  insert into plc.contact (org_id, company_id, name, email) values (o1, c1, 'CEO', 'qa-g4-ceo-' || tag || '@example.com');
  insert into plc.recruiter_invite (org_id, company_id, email, token_hash, expires_at) values (o1, c1, 'qa-g4-inv-' || tag || '@example.com', 'x' || tag, now() + interval '1 day');
  insert into plc.signup_intent (email, org_name, kind, created_at, expires_at) values ('qa-g4-su-' || tag || '@example.com', 'X', 'college', now(), now() + interval '30 minutes');

  -- gap 12: the shared rule sees Placement students and open invitations
  if not core.email_has_record('QA-G4-STU-' || tag || '@example.com') then raise exception 'FAIL 12a: student email'; end if;
  if not core.email_has_record('qa-g4-inv-' || tag || '@example.com') then raise exception 'FAIL 12b: open invitation'; end if;
  update plc.recruiter_invite set status = 'revoked' where org_id = o1;
  if core.email_has_record('qa-g4-inv-' || tag || '@example.com') then raise exception 'FAIL 12c: revoked invitation still counts'; end if;
  -- M9: contacts and Placement sign-up intents never block
  if core.email_has_record('qa-g4-ceo-' || tag || '@example.com') or plc._email_on_record('qa-g4-ceo-' || tag || '@example.com') then raise exception 'FAIL M9a: contact blocks'; end if;
  if plc._email_on_record('qa-g4-su-' || tag || '@example.com') then raise exception 'FAIL M9b: sign-up intent blocks'; end if;
  -- a password sign-up in any product with a contact's email now goes through both triggers
  insert into auth.users (id, email, aud, role, raw_app_meta_data) values (gen_random_uuid(), 'qa-g4-ceo-' || tag || '@example.com', 'authenticated', 'authenticated', '{"pw_signup": true}');
  begin
    insert into auth.users (id, email, aud, role, raw_app_meta_data) values (gen_random_uuid(), 'qa-g4-stu-' || tag || '@example.com', 'authenticated', 'authenticated', '{"pw_signup": true}');
    raise exception 'FAIL 12d: student email signed up with a password';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;

  -- gap 10: links, re-checks, revocation
  perform set_config('request.jwt.claims', json_build_object('sub', us, 'role', 'authenticated')::text, true); set local role authenticated;
  tok := plc.calendar_feed_issue(o1, false);
  begin perform plc.calendar_feed_issue(o1, true); raise exception 'FAIL 10a: student got an office feed'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform plc.calendar_feed_read(tok); raise exception 'FAIL 10b: read open to authenticated'; exception when insufficient_privilege then null; end;
  reset role;
  perform set_config('request.jwt.claims', '{"role": "service_role"}', true); set local role service_role;
  j := plc.calendar_feed_read(tok);
  if j ->> 'kind' <> 'student' or jsonb_typeof(j -> 'events') <> 'array' then raise exception 'FAIL 10c: student feed %', j; end if;
  if plc.calendar_feed_read('pcal_' || repeat('0', 48)) is not null then raise exception 'FAIL 10d: unknown token'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', us, 'role', 'authenticated')::text, true); set local role authenticated;
  tok2 := plc.calendar_feed_issue(o1, false);
  reset role;
  perform set_config('request.jwt.claims', '{"role": "service_role"}', true); set local role service_role;
  if plc.calendar_feed_read(tok) is not null then raise exception 'FAIL 10e: old link still works'; end if;
  if plc.calendar_feed_read(tok2) is null then raise exception 'FAIL 10f: new link'; end if;
  reset role;
  update plc.student set user_id = null where id = s1;   -- unlinked: the feed stops
  perform set_config('request.jwt.claims', '{"role": "service_role"}', true); set local role service_role;
  if plc.calendar_feed_read(tok2) is not null then raise exception 'FAIL 10g: feed after access ended'; end if;
  reset role;
  -- office link
  perform set_config('request.jwt.claims', json_build_object('sub', uh, 'role', 'authenticated')::text, true); set local role authenticated;
  tok := plc.calendar_feed_issue(o1, true);
  reset role;
  perform set_config('request.jwt.claims', '{"role": "service_role"}', true); set local role service_role;
  j := plc.calendar_feed_read(tok);
  if j ->> 'kind' <> 'office' or j -> 'cal' -> 'rounds' is null then raise exception 'FAIL 10h: office feed %', j; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uh, 'role', 'authenticated')::text, true); set local role authenticated;
  perform plc.calendar_feed_revoke(o1, true);
  reset role;
  perform set_config('request.jwt.claims', '{"role": "service_role"}', true); set local role service_role;
  if plc.calendar_feed_read(tok) is not null then raise exception 'FAIL 10i: revoked link works'; end if;
  reset role;
  raise notice 'test-0444 passed';
end $$;
