-- Self-test for 0379 (Alumni E: elections with a secret ballot, committee, engagement score). Run (0370-0372 live):
--   SUPABASE_REF=uiakimzaixtfcklqlwqz python scripts/dry-run.py supabase/migrations/0379_alum_elections_committee_engagement.sql scripts/test-0379.sql
do $$
declare
  ua uuid := gen_random_uuid(); u1 uuid := gen_random_uuid(); u2 uuid := gen_random_uuid(); u3 uuid := gen_random_uuid(); u4 uuid := gen_random_uuid(); u5 uuid := gen_random_uuid(); ux uuid := gen_random_uuid();
  o1 uuid := gen_random_uuid(); o2 uuid := gen_random_uuid();
  m1 bigint; m2 bigint; m3 bigint; m4 bigint; m5 bigint; el bigint; pp bigint; pt bigint; pm bigint; n1 bigint; n2 bigint; n3 bigint; n4 bigint; n5 bigint; n6 bigint;
  j jsonb; n int; cm bigint; camp bigint; ev bigint; sc int;
begin
  insert into auth.users (id, email, aud, role) select x, 'qa-e4-' || substr(x::text, 1, 8) || '@example.com', 'authenticated', 'authenticated' from unnest(array[ua, u1, u2, u3, u4, u5, ux]) x;
  insert into core.organisation (id, name) values (o1, 'Sample — alum E vote'), (o2, 'Sample — alum E vote 2');
  insert into core.subscription (org_id, product_code, status) values (o1, 'alumni', 'active'), (o2, 'alumni', 'active');
  insert into alum.settings (org_id, display_name) values (o1, 'Sample College'), (o2, 'y');
  insert into alum.member (org_id, full_name, email, batch_year, status, user_id) values
    (o1, 'V One', 'v1@example.com', 2008, 'verified', u1), (o1, 'V Two', 'v2@example.com', 2009, 'verified', u2), (o1, 'V Three', 'v3@example.com', 2010, 'verified', u3),
    (o1, 'V Four', 'v4@example.com', 2011, 'verified', u4), (o1, 'V Five', 'v5@example.com', 2012, 'pending', u5);
  select id into m1 from alum.member where org_id = o1 and email = 'v1@example.com'; select id into m2 from alum.member where org_id = o1 and email = 'v2@example.com';
  select id into m3 from alum.member where org_id = o1 and email = 'v3@example.com'; select id into m4 from alum.member where org_id = o1 and email = 'v4@example.com';
  select id into m5 from alum.member where org_id = o1 and email = 'v5@example.com';
  insert into alum.role_grant (org_id, user_id, role, scope) values (o1, ua, 'office_admin', '{}');
  insert into core.membership (org_id, user_id, role) values (o2, ux, 'owner');
  -- paid association membership for m1..m3 only
  insert into alum.member_plan (org_id, name, kind, amount) values (o1, 'Annual', 'annual', 500);
  insert into alum.membership (org_id, member_id, plan_id, plan_name, kind, amount, status, starts_on, ends_on, mode)
  select o1, m, (select id from alum.member_plan where org_id = o1 limit 1), 'Annual', 'annual', 500, 'active', current_date - 10, current_date + 300, 'upi' from unnest(array[m1, m2, m3]) m;

  -- 1. setup: only the office; dates must be in order; needs a post
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform alum.election_save(o1, null, 'x', null, 'association', null, 'all_verified', now() + interval '1 day', now() + interval '2 days', now() + interval '3 days', now() + interval '4 days'); raise exception 'FAIL 1: alumnus made an election';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform alum.election_save(o1, null, 'x', null, 'association', null, 'all_verified', now() + interval '3 day', now() + interval '2 days', now() + interval '3 days', now() + interval '4 days'); raise exception 'FAIL 1: bad dates';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  el := alum.election_save(o1, null, 'Committee election', 'Two years', 'association', null, 'paid_members', now() + interval '1 hour', now() + interval '2 days', now() + interval '3 days', now() + interval '4 days');
  begin perform alum.election_publish(o1, el); raise exception 'FAIL 1: published without posts'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  pp := alum.election_post_save(o1, el, null, 'President', 1);
  pt := alum.election_post_save(o1, el, null, 'Treasurer', 1);
  pm := alum.election_post_save(o1, el, null, 'Executive member', 1);
  perform alum.election_publish(o1, el);
  begin perform alum.election_post_save(o1, el, null, 'Late post', 1); raise exception 'FAIL 1: post added after publishing'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  update alum.election set nom_opens = now() - interval '1 day', nom_closes = now() + interval '1 day', vote_opens = now() + interval '2 days', vote_closes = now() + interval '3 days' where id = el;

  -- 2. nominations and eligibility
  perform set_config('request.jwt.claims', json_build_object('sub', u4, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform alum.election_nominate(o1, el, pp); raise exception 'FAIL 2: unpaid member stood'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true); set local role authenticated;
  n1 := alum.election_nominate(o1, el, pp, null, 'I will serve');
  n2 := alum.election_nominate(o1, el, pm, null, null);
  begin perform alum.election_nominate(o1, el, pp); raise exception 'FAIL 2: nominated twice'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform alum.election_nominate(o1, el, pt, m2); raise exception 'FAIL 2: alumnus nominated someone else'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u2, 'role', 'authenticated')::text, true); set local role authenticated;
  n3 := alum.election_nominate(o1, el, pp); n4 := alum.election_nominate(o1, el, pm);
  j := alum.election_get(o1, el);
  if jsonb_array_length(j -> 'posts' -> 0 -> 'candidates') <> 1 then raise exception 'FAIL 2: pending candidates visible to others %', j -> 'posts' -> 0; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true); set local role authenticated;
  perform alum.election_nomination_decide(o1, n1, true); perform alum.election_nomination_decide(o1, n2, true); perform alum.election_nomination_decide(o1, n3, true); perform alum.election_nomination_decide(o1, n4, true);
  n5 := alum.election_nominate(o1, el, pt, m3, 'Added by the office');
  begin perform alum.election_nominate(o1, el, pt, m5); raise exception 'FAIL 2: pending member added'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform alum.election_vote(o1, el, '{}'); raise exception 'FAIL 2: voted before voting opened'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;

  -- 3. voting: complete ballots only, once, eligible only
  update alum.election set nom_opens = now() - interval '3 days', nom_closes = now() - interval '2 days', vote_opens = now() - interval '1 hour', vote_closes = now() + interval '1 day' where id = el;
  perform set_config('request.jwt.claims', json_build_object('sub', u4, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform alum.election_vote(o1, el, jsonb_build_object(pp::text, n1, pt::text, n5, pm::text, null)); raise exception 'FAIL 3: unpaid member voted'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform alum.election_vote(o1, el, jsonb_build_object(pp::text, n1)); raise exception 'FAIL 3: partial ballot accepted'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform alum.election_vote(o1, el, jsonb_build_object(pp::text, n4, pt::text, n5, pm::text, null)); raise exception 'FAIL 3: candidate of another post accepted'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform alum.election_vote(o1, el, jsonb_build_object(pp::text, n1, pt::text, n5, pm::text, n2));
  begin perform alum.election_vote(o1, el, jsonb_build_object(pp::text, n1, pt::text, n5, pm::text, n2)); raise exception 'FAIL 3: voted twice'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u2, 'role', 'authenticated')::text, true); set local role authenticated;
  perform alum.election_vote(o1, el, jsonb_build_object(pp::text, n3, pt::text, null, pm::text, n4));
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u3, 'role', 'authenticated')::text, true); set local role authenticated;
  perform alum.election_vote(o1, el, jsonb_build_object(pp::text, n1, pt::text, n5, pm::text, null));
  begin perform alum.election_results(o1, el); raise exception 'FAIL 3: results before close'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform 1 from alum.election_ballot; raise exception 'FAIL 3: ballot table readable'; exception when insufficient_privilege then null; end;
  reset role;

  -- 4. the ballot cannot be tied to a voter
  if exists (select 1 from information_schema.columns where table_schema = 'alum' and table_name = 'election_ballot' and column_name in ('member_id', 'voter_id', 'created_at', 'at', 'created_by')) then raise exception 'FAIL 4: ballot has an identifying column'; end if;
  if exists (select 1 from pg_trigger g where g.tgrelid = 'alum.election_ballot'::regclass and not g.tgisinternal and g.tgname = 'audit_change') then raise exception 'FAIL 4: ballot is audited'; end if;
  if exists (select 1 from alum.audit_event where org_id = o1 and entity = 'election_ballot') then raise exception 'FAIL 4: ballot rows in the audit trail'; end if;
  select count(*) into n from alum.election_voted where election_id = el; if n <> 3 then raise exception 'FAIL 4: voters %', n; end if;
  select count(*) into n from alum.election_ballot where election_id = el; if n <> 9 then raise exception 'FAIL 4: ballot rows %', n; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform 1 from alum.election_ballot; raise exception 'FAIL 4: office reads ballots'; exception when insufficient_privilege then null; end;
  j := alum.election_audit(o1, el);
  if (j ->> 'voted')::int <> 3 or not (j ->> 'ballots_consistent')::boolean or j -> 'voters' is not null and j ->> 'voters' <> 'null' then raise exception 'FAIL 4: audit before close %', j; end if;
  reset role;

  -- 5. results, ties, finalise
  update alum.election set vote_opens = now() - interval '1 day', vote_closes = now() - interval '1 hour' where id = el;
  perform set_config('request.jwt.claims', json_build_object('sub', u4, 'role', 'authenticated')::text, true); set local role authenticated;
  j := alum.election_results(o1, el);
  if (j ->> 'voted')::int <> 3 or (j ->> 'eligible')::int <> 3 then raise exception 'FAIL 5: turnout %', j; end if;
  if (j -> 'posts' -> 0 -> 'candidates' -> 0 ->> 'votes')::int <> 2 or not (j -> 'posts' -> 0 -> 'candidates' -> 0 ->> 'elected')::boolean then raise exception 'FAIL 5: president %', j -> 'posts' -> 0; end if;
  if not (j -> 'posts' -> 2 ->> 'tie')::boolean or (j -> 'posts' -> 2 ->> 'abstained')::int <> 1 then raise exception 'FAIL 5: tie not reported %', j -> 'posts' -> 2; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true); set local role authenticated;
  j := alum.election_audit(o1, el);
  if jsonb_array_length(j -> 'voters') <> 3 or (j::text like '%nomination%') then raise exception 'FAIL 5: audit after close %', j; end if;
  j := alum.election_finalise(o1, el, 2);
  if (j ->> 'added')::int <> 2 or j -> 'tied_posts' <> '["Executive member"]'::jsonb then raise exception 'FAIL 5: finalise %', j; end if;
  begin perform alum.election_finalise(o1, el); raise exception 'FAIL 5: finalised twice'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  cm := (j ->> 'committee_id')::bigint;
  select count(*) into n from alum.committee_member where committee_id = cm and role = 'president' and member_id = m1 and election_id = el; if n <> 1 then raise exception 'FAIL 5: president not on the roster'; end if;
  select count(*) into n from alum.committee_member where committee_id = cm and role = 'treasurer' and member_id = m3; if n <> 1 then raise exception 'FAIL 5: unopposed treasurer'; end if;
  perform alum.committee_member_save(o1, cm, null, m2, null, 'member', 'Executive member', current_date, null, true);   -- the office settles the tie by hand
  perform alum.committee_member_save(o1, cm, null, null, 'Prof. Rao', 'patron', null, current_date, null, false);
  perform alum.committee_meeting_save(o1, cm, null, 'agm', current_date, 'Annual general meeting', null, 'Minutes text', null, null, true);
  perform alum.committee_meeting_save(o1, cm, null, 'resolution', current_date, 'Closed resolution', 'R-1', 'Private', null, null, false);
  perform alum.committee_save(o1, cm, 'Alumni Association Committee', null, 'Our elected committee', true, 'sample-committee');
  reset role;

  -- 6. public page: current, consenting office-bearers and public records only
  j := alum.committee_public('sample-committee');
  if jsonb_array_length(j -> 'members') <> 3 or j -> 'members' -> 0 ->> 'role' <> 'president' then raise exception 'FAIL 6: public members %', j -> 'members'; end if;
  if j::text like '%Prof. Rao%' then raise exception 'FAIL 6: hidden person shown'; end if;
  if jsonb_array_length(j -> 'records') <> 1 or j::text like '%Private%' then raise exception 'FAIL 6: private minutes public'; end if;
  if alum.committee_public('nope-nope') is not null then raise exception 'FAIL 6: unknown slug'; end if;
  update alum.committee set is_public = false where id = cm;
  if alum.committee_public('sample-committee') is not null then raise exception 'FAIL 6: switched-off page still public'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', u4, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from alum.committee_meeting; if n <> 1 then raise exception 'FAIL 6: member sees % minutes (want only the public one)', n; end if;
  begin perform alum.committee_member_save(o1, cm, null, m4, null, 'member', null, current_date, null, true); raise exception 'FAIL 6: alumnus edited roster'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from alum.election where org_id = o1; if n <> 0 then raise exception 'FAIL 6: other organisation sees elections'; end if;
  reset role;

  -- 7. engagement score
  insert into alum.campaign (org_id, title, fund_type) values (o1, 'Fund', 'corpus') returning id into camp;
  insert into alum.donation (org_id, campaign_id, member_id, donor_name, donor_citizenship, amount, mode, donated_on, eligible_80g, status) values (o1, camp, m1, 'V One', 'indian', 500, 'upi', current_date - 3, false, 'recorded');
  insert into alum.event (org_id, title, starts_at, kind, status) values (o1, 'Meet', now() - interval '5 days', 'meetup', 'published') returning id into ev;
  insert into alum.registration (org_id, event_id, member_id, status, checked_in_at) values (o1, ev, m1, 'confirmed', now() - interval '5 days');
  update alum.member set headline = 'Engineer', bio = 'Hello' where id = m1;
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true); set local role authenticated;
  j := alum.engagement_my(o1);
  sc := (j ->> 'score')::int;
  if sc <> 5 + 10 + round(20 * 2 / 9.0)::int or (j ->> 'events')::int <> 1 or (j ->> 'donations')::int <> 1 then raise exception 'FAIL 7: score %', j; end if;
  if jsonb_array_length(alum.engagement_leaderboard(o1)) <> 0 then raise exception 'FAIL 7: leaderboard shown while off'; end if;
  begin perform alum.engagement_scores(o1); raise exception 'FAIL 7: alumnus read all scores'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform alum.consent_set(o1, 'leaderboard', true);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true); set local role authenticated;
  perform alum.engagement_setting_save(o1, 5, 10, 10, 5, 20, 12, true);
  j := alum.engagement_scores(o1);
  if (j -> 0 ->> 'member_id')::bigint <> m1 or jsonb_array_length(j) <> 4 then raise exception 'FAIL 7: scores %', j; end if;
  j := alum.engagement_summary(o1);
  if (j ->> 'alumni')::int <> 4 or (j ->> 'engaged')::int <> 1 or (j ->> 'engaged_pct')::numeric <> 25 then raise exception 'FAIL 7: summary %', j; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u2, 'role', 'authenticated')::text, true); set local role authenticated;
  j := alum.engagement_leaderboard(o1);
  if jsonb_array_length(j) <> 1 or (j -> 0 ->> 'name') <> 'V One' then raise exception 'FAIL 7: leaderboard %', j; end if;
  reset role;

  -- 8. moderation queue lists held group posts
  insert into alum.chapter (org_id, name, kind) values (o1, 'City', 'city');
  insert into alum.group_post (org_id, chapter_id, member_id, body, status) select o1, id, m1, 'held post', 'held' from alum.chapter where org_id = o1 limit 1;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true); set local role authenticated;
  j := alum.moderation_queue(o1);
  if not exists (select 1 from jsonb_array_elements(j) x where x ->> 'kind' = 'group_post') then raise exception 'FAIL 8: held post missing from queue %', j; end if;
  reset role;
end $$;
