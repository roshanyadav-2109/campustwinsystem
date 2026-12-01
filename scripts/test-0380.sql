-- Self-test for 0380 (Alumni E: demo hook, committee roster, moderation queue ref). Run (0379 live; demo logins exist):
--   SUPABASE_REF=uiakimzaixtfcklqlwqz python scripts/dry-run.py supabase/migrations/0380_alum_e_demo_roster.sql scripts/test-0380.sql
-- Rebuilds the demo organisation inside the transaction (rolled back afterwards).
do $$
declare r jsonb; o uuid; n int; j jsonb; ua uuid; ual uuid;
begin
  select u.id into ua from auth.users u where lower(u.email) = 'admin@alum-demo.example.test';
  select u.id into ual from auth.users u where lower(u.email) = 'alumnus@alum-demo.example.test';
  if ua is null then raise exception 'SETUP: run scripts/demo-alumni.mjs first'; end if;
  r := alum.demo_rebuild();
  if r -> 'extensions_failed' <> '[]'::jsonb then raise exception 'FAIL 1: demo hooks failed %', r -> 'extensions_failed'; end if;
  o := (r ->> 'org')::uuid;
  select count(*) into n from alum.survey_done where org_id = o; if n < 10 then raise exception 'FAIL 2: survey answers %', n; end if;
  select count(*) into n from alum.election_voted where org_id = o; if n <> 8 then raise exception 'FAIL 2: votes %', n; end if;
  select count(*) into n from alum.election_ballot where org_id = o; if n <> 24 then raise exception 'FAIL 2: ballot rows %', n; end if;
  if alum.committee_public('demo-committee') is null then raise exception 'FAIL 3: public committee page'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', ual, 'role', 'authenticated')::text, true); set local role authenticated;
  j := alum.committee_roster(o); if jsonb_array_length(j) <> 6 then raise exception 'FAIL 3: roster %', j; end if;
  j := alum.election_list(o);
  if jsonb_array_length(j) <> 1 or (j -> 0 ->> 'phase') <> 'voting' or (j -> 0 ->> 'voted')::boolean or not (j -> 0 ->> 'eligible')::boolean then raise exception 'FAIL 4: demo alumnus election state %', j; end if;
  if alum.notification_count(o) < 3 then raise exception 'FAIL 4: demo alumnus bell %', alum.notification_count(o); end if;
  j := alum.chat_threads(o); if jsonb_array_length(j) <> 1 then raise exception 'FAIL 4: demo conversation'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true); set local role authenticated;
  j := alum.moderation_queue(o);
  if not exists (select 1 from jsonb_array_elements(j) x where x ->> 'kind' = 'achievement') then raise exception 'FAIL 5: pending achievement missing from the queue'; end if;
  j := alum.naac_54(o, (extract(year from current_date - interval '3 months')::int) - 1, (extract(year from current_date - interval '3 months')::int));
  if (j ->> 'total_inr')::numeric < 725000 or j -> 'band' is null then raise exception 'FAIL 6: naac pack %', j; end if;
  reset role;
end $$;
