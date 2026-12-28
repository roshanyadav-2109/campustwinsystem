-- Self-test for 1167 (AI: switch-on and recharge requests, always visible). Rolled back.
begin;
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal2')::text, true); perform set_config('adm.wok', '', true); end $$;
do $$
declare u uuid := gen_random_uuid(); uc uuid := gen_random_uuid(); ux uuid := gen_random_uuid(); o uuid; v uuid; s jsonb; l bigint;
begin
  insert into auth.users (id, email, aud, role) values (u, 'admissions@qa1167.example.org', 'authenticated', 'authenticated'), (uc, 'counsellor@qa1167.example.org', 'authenticated', 'authenticated'), (ux, 'admissions@qa1167b.example.org', 'authenticated', 'authenticated');
  o := adm.signup_organisation('QA 1167 College', 'college', 'admissions@qa1167.example.org'); perform adm.signup_organisation('QA 1167 Other', 'college', 'admissions@qa1167b.example.org');
  v := core.account_of_org(o); insert into core.official_domain (account_id, domain) values (v, 'qa1167.example.org');
  perform pg_temp.as_user(u); perform adm.grant_role(o, 'counsellor@qa1167.example.org', 'counsellor', '{}');
  s := adm.ai_state(o);
  if s -> 'features' <> '[]'::jsonb or (s ->> 'balance_paise')::int <> 0 or (s ->> 'free_daily')::int <> 20000 or s -> 'asked' <> '[]'::jsonb then raise exception 'FAIL 1: nothing on yet: %', s; end if;
  perform adm.ai_ask(o, 'ai_calling', null); perform adm.ai_ask(o, 'ai_calling', null); perform adm.ai_ask(o, null, 5000); perform adm.ai_ask(o, null, 10000);
  if (select count(*) from core.ai_ask where account_id = v) <> 2 then raise exception 'FAIL 2: asked twice is listed twice'; end if;
  s := adm.ai_state(o); if s -> 'asked' <> '["ai_calling"]'::jsonb or (s ->> 'asked_paise')::bigint <> 1000000 then raise exception 'FAIL 3: %', s; end if;
  if s -> 'features' <> '[]'::jsonb or (s ->> 'balance_paise')::int <> 0 then raise exception 'FAIL 4: a request switched something on or added money'; end if;
  begin perform adm.ai_ask(o, null, 5); raise exception 'FAIL 5: too small'; exception when others then if sqlerrm not like 'Enter an amount%' then raise; end if; end;
  begin perform adm.ai_ask(o, 'bills', null); raise exception 'FAIL 6: another product''s feature'; exception when others then if sqlerrm not like 'Unknown feature' then raise; end if; end;
  l := (adm.add_lead(o, '{"full_name":"Asha One","phone":"9876511671","consent":true}') ->> 'id')::bigint;
  insert into adm.activity (org_id, lead_id, kind, outcome, duration_sec, detail) values (o, l, 'call', 'connected', 90, '{"summary":"Asked about fees","by_ai":true}');
  if (select count(*) from adm.ai_calls(o) where summary = 'Asked about fees' and by_ai) <> 1 then raise exception 'FAIL 7: call list'; end if;
  perform core.ai_set_feature(o, 'ai_calling', true, 'qa'); perform core.ai_recharge(o, 1000000, 'QA1167', 'qa');
  s := adm.ai_state(o);
  if s -> 'features' <> '["ai_calling"]'::jsonb or s -> 'asked' <> '[]'::jsonb or s ->> 'asked_paise' is not null or (s ->> 'balance_paise')::bigint <> 1000000 then raise exception 'FAIL 8: after our console did it: %', s; end if;
  begin perform adm.ai_ask(o, 'ai_calling', null); raise exception 'FAIL 9: asked for what is on'; exception when others then if sqlerrm not like 'This is already%' then raise; end if; end;
  perform pg_temp.as_user(uc);
  if adm.ai_state(o) ? 'balance_paise' then raise exception 'FAIL 10: a counsellor sees the money'; end if;
  begin perform adm.ai_ask(o, null, 5000); raise exception 'FAIL 11: a counsellor asked'; exception when others then if sqlerrm not like 'Only an admissions head%' then raise; end if; end;
  perform pg_temp.as_user(ux);
  if adm.ai_state(o) is not null or (select count(*) from adm.ai_calls(o)) <> 0 then raise exception 'FAIL 12: another college'; end if;
  raise notice '1167 ok';
end $$;
rollback;
