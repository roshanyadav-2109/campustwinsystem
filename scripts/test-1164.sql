-- Self-test for 1164 (Admissions dashboard). Rolled back.
begin;
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal2')::text, true); perform set_config('adm.wok', '', true); end $$;
do $$
declare uown uuid := gen_random_uuid(); uc uuid := gen_random_uuid(); uout uuid := gen_random_uuid(); o uuid; pb bigint; pm bigint; r jsonb; d jsonb; f jsonb; l1 bigint; l2 bigint; l3 bigint; s1 bigint;
begin
  insert into auth.users (id, email, aud, role) values (uown, 'admissions@qa1164.example.org', 'authenticated', 'authenticated'), (uc, 'counsellor@qa1164.example.org', 'authenticated', 'authenticated'), (uout, 'admissions@qa1164b.example.org', 'authenticated', 'authenticated');
  o := adm.signup_organisation('QA 1164 College', 'college', 'admissions@qa1164.example.org');
  perform adm.signup_organisation('QA 1164 Other', 'college', 'admissions@qa1164b.example.org');
  insert into core.official_domain (account_id, domain) values (core.account_of_org(o), 'qa1164.example.org');
  perform pg_temp.as_user(uown);
  d := adm.dashboard(o);
  if (d ->> 'total')::int <> 0 or jsonb_array_length(d -> 'buckets') <> 6 or d -> 'latest' <> '[]'::jsonb then raise exception 'FAIL 1: an empty college: %', d; end if;
  pb := adm.save_programme(o, '{"code":"BTECH","name":"B.Tech","level":"ug"}'); pm := adm.save_programme(o, '{"code":"MBA","name":"MBA","level":"pg"}');
  perform adm.grant_role(o, 'counsellor@qa1164.example.org', 'counsellor', '{"programmes":["MBA"]}');
  l1 := (adm.add_lead(o, jsonb_build_object('full_name', 'Asha One', 'phone', '9876511601', 'programme_id', pb, 'consent', true)) ->> 'id')::bigint;
  l2 := (adm.add_lead(o, jsonb_build_object('full_name', 'Bina Two', 'phone', '9876511602', 'programme_id', pm, 'consent', true)) ->> 'id')::bigint;
  l3 := (adm.add_lead(o, jsonb_build_object('full_name', 'Chitra Three', 'phone', '9876511603', 'programme_id', pm, 'consent', true)) ->> 'id')::bigint;
  perform set_config('adm.wok', '1', true); set local session_replication_role = replica;
  update adm.lead set stage = 'visited', next_follow_up_at = now() - interval '1 hour', last_contact_at = now() - interval '2 days' where id = l1;
  update adm.lead set stage = 'admitted', created_at = now() - interval '20 days' where id = l2;
  update adm.lead set opted_out_at = now() where id = l3;
  set local session_replication_role = origin;
  d := adm.dashboard(o); f := adm.funnel(o);
  if d -> 'total' <> f -> 'total' or d -> 'stages' <> f -> 'stages' or d -> 'late' <> f -> 'overdue' or d -> 'today' <> f -> 'today' or d -> 'unassigned' <> f -> 'unassigned' then raise exception 'FAIL 2: not the same counts as the funnel: % / %', d, f; end if;
  if (d -> 'call_first' -> 0 ->> 'id')::bigint <> l1 then raise exception 'FAIL 3: who to call first: %', d -> 'call_first'; end if;
  if d -> 'call_first' @> jsonb_build_array(jsonb_build_object('id', l3)) or d -> 'call_first' @> jsonb_build_array(jsonb_build_object('id', l2)) then raise exception 'FAIL 4: an opted-out or admitted person is listed for a call'; end if;
  if (d -> 'follow' -> 0 ->> 'id')::bigint <> l1 then raise exception 'FAIL 5: late follow-up missing'; end if;
  if (select sum(v::int) from jsonb_array_elements(d -> 'series') s, jsonb_array_elements_text(s -> 'values') v) <> 3 then raise exception 'FAIL 6: the chart lost an enquiry: %', d -> 'series'; end if;
  d := adm.dashboard(o, 7);
  if (d ->> 'total')::int <> 2 or jsonb_array_length(d -> 'buckets') <> 7 then raise exception 'FAIL 7: 7 days'; end if;
  d := adm.dashboard(o, 30);
  if (d ->> 'total')::int <> 3 or (select sum(v::int) from jsonb_array_elements(d -> 'series') s, jsonb_array_elements_text(s -> 'values') v) <> 3 then raise exception 'FAIL 8: 30 days: %', d; end if;
  if (adm.dashboard(o, null, pm) ->> 'total')::int <> 2 then raise exception 'FAIL 9: programme filter'; end if;
  begin perform adm.dashboard(o, 9999); raise exception 'FAIL 10: any number of days'; exception when others then if sqlerrm not like 'Choose%' then raise; end if; end;
  -- a counsellor for MBA sees MBA only; another college sees nothing
  perform pg_temp.as_user(uc);
  d := adm.dashboard(o);
  if (d ->> 'total')::int <> 2 or d::text like '%Asha One%' then raise exception 'FAIL 11: outside the scope: %', d; end if;
  perform pg_temp.as_user(uout);
  if adm.dashboard(o) is not null then raise exception 'FAIL 12: another college reads it'; end if;
  if has_function_privilege('anon', 'adm.dashboard(uuid, int, bigint, bigint, uuid)', 'execute') then raise exception 'FAIL 13: open to signed-out visitors'; end if;
  raise notice '1164 ok';
end $$;
rollback;
