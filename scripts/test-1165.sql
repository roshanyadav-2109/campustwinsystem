-- Self-test for 1165 (AI switches and balance). Rolled back.
begin;
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal2')::text, true); perform set_config('adm.wok', '', true); end $$;
create or replace function pg_temp.refused(p_sql text, p_pat text) returns boolean language plpgsql as $$
begin execute p_sql; return false; exception when others then if sqlerrm !~* p_pat then raise exception 'WRONG REASON for %: %', p_sql, sqlerrm; end if; return true; end $$;
do $$
declare h uuid := gen_random_uuid(); c uuid := gen_random_uuid(); x uuid := gen_random_uuid(); o uuid; o2 uuid; r jsonb; s jsonb;
begin
  insert into auth.users (id, email, aud, role) values (h, 'admissions@qa1165.example.org', 'authenticated', 'authenticated'), (c, 'counsellor@qa1165.example.org', 'authenticated', 'authenticated'), (x, 'admissions@qa1165b.example.org', 'authenticated', 'authenticated');
  o := adm.signup_organisation('QA 1165 College', 'college', 'admissions@qa1165.example.org'); o2 := adm.signup_organisation('QA 1165 Other', 'college', 'admissions@qa1165b.example.org');
  insert into core.official_domain (account_id, domain) values (core.account_of_org(o), 'qa1165.example.org');
  perform pg_temp.as_user(h); perform adm.grant_role(o, 'counsellor@qa1165.example.org', 'counsellor', '{}');
  if adm.ai_state(o) is not null or adm.ai_statement(o) is not null then raise exception 'FAIL 1: shown while off'; end if;
  if not pg_temp.refused(format('select core.ai_charge(%L, ''ready_reply'', ''a'', 100, 0, 5, null)', o), 'not switched on') then raise exception 'FAIL 2'; end if;
  perform core.ai_set_feature(o, 'ready_reply', true, 'QA'); perform core.ai_set_feature(o, 'ai_calling', true, 'QA'); perform core.ai_set_feature(o, 'lesson_plan', true, 'QA');
  s := adm.ai_state(o);
  if s -> 'features' <> '["ai_calling", "ready_reply"]' or (s ->> 'free_left')::int <> 20000 then raise exception 'FAIL 3: %', s; end if;
  -- free first, then the balance, in proportion
  r := core.ai_charge(o, 'ready_reply', 'a', 15000, 0, 750, 'QA'); if (r ->> 'paise')::int <> 0 or (r ->> 'free_tokens')::int <> 15000 then raise exception 'FAIL 4: %', r; end if;
  if not pg_temp.refused(format('select core.ai_charge(%L, ''ready_reply'', ''b'', 10000, 0, 500, null)', o), 'balance is over') then raise exception 'FAIL 5: used without a balance'; end if;
  if not pg_temp.refused(format('select core.ai_charge(%L, ''ai_calling'', ''c'', 0, 60, 800, null)', o), 'balance is over') then raise exception 'FAIL 6: a call without a balance'; end if;
  if core.ai_recharge(o, 1000, 'UPI1', 'QA') <> 1000 then raise exception 'FAIL 7'; end if;
  if not pg_temp.refused(format('select core.ai_recharge(%L, 1000, ''UPI1'', ''QA'')', o), 'already added') then raise exception 'FAIL 8: a payment counted twice'; end if;
  r := core.ai_charge(o, 'ready_reply', 'b', 10000, 0, 500, 'QA'); if (r ->> 'paise')::int <> 250 or (r ->> 'free_tokens')::int <> 5000 or (r ->> 'balance_paise')::int <> 750 then raise exception 'FAIL 9: %', r; end if;
  r := core.ai_charge(o, 'ready_reply', 'b', 10000, 0, 500, 'QA'); if (r ->> 'balance_paise')::int <> 750 then raise exception 'FAIL 10: charged twice'; end if;
  if core.ai_refund(o, 'b') <> 1000 or core.ai_refund(o, 'b') <> 1000 then raise exception 'FAIL 11: refund'; end if;
  if (adm.ai_state(o) ->> 'free_left')::int <> 5000 then raise exception 'FAIL 12: free tokens not given back'; end if;
  update core.ai_account set daily_limit_paise = 300 where account_id = core.account_of_org(o);
  if not pg_temp.refused(format('select core.ai_charge(%L, ''ai_calling'', ''d'', 0, 60, 800, null)', o), 'limit is reached') then raise exception 'FAIL 13'; end if;
  s := adm.ai_statement(o); if jsonb_array_length(s -> 'lines') <> 4 or jsonb_array_length(s -> 'days') <> 14 or (s -> 'month' -> 0 ->> 'uses')::int <> 1 then raise exception 'FAIL 14: %', s; end if;
  perform pg_temp.as_user(c); s := adm.ai_state(o); if s ? 'balance_paise' or not s ? 'features' or adm.ai_statement(o) is not null then raise exception 'FAIL 15: a counsellor sees money: %', s; end if;
  perform pg_temp.as_user(x); if adm.ai_state(o) is not null or adm.ai_state(o2) is not null then raise exception 'FAIL 16: another college'; end if;
  if has_function_privilege('authenticated', 'core.ai_recharge(uuid, bigint, text, text, text)', 'execute') or has_table_privilege('authenticated', 'core.ai_account', 'select') or has_function_privilege('anon', 'adm.ai_state(uuid)', 'execute') then raise exception 'FAIL 17: open'; end if;
  perform core.ai_set_feature(o, 'ready_reply', false, 'QA'); perform core.ai_set_feature(o, 'ai_calling', false, 'QA'); perform pg_temp.as_user(h);
  if adm.ai_state(o) is not null then raise exception 'FAIL 18: still shown after switching off'; end if;
  raise notice '1165 ok';
end $$;
rollback;
