-- Self-test for 1170 (use by period, recharge history). Rolled back.
begin;
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal2')::text, true); perform set_config('adm.wok', '', true); end $$;
create or replace function pg_temp.tok(j jsonb, k text) returns bigint language sql as $$ select coalesce(sum((f ->> 'tokens')::bigint), 0)::bigint from jsonb_array_elements(j -> 'periods') p, jsonb_array_elements(p -> 'features') f where p ->> 'key' = k $$;
do $$
declare u uuid := gen_random_uuid(); uc uuid := gen_random_uuid(); o uuid; v uuid; j jsonb; t timestamp := date_trunc('day', now() at time zone 'Asia/Kolkata'); m timestamp := date_trunc('month', t); want bigint; w1 bigint;
begin
  insert into auth.users (id, email, aud, role) values (u, 'admissions@qa1170.example.org', 'authenticated', 'authenticated'), (uc, 'counsellor@qa1170.example.org', 'authenticated', 'authenticated');
  o := adm.signup_organisation('QA 1170 College', 'college', 'admissions@qa1170.example.org'); v := core.account_of_org(o); insert into core.official_domain (account_id, domain) values (v, 'qa1170.example.org');
  perform pg_temp.as_user(u); perform adm.grant_role(o, 'counsellor@qa1170.example.org', 'counsellor', '{}');
  perform core.ai_recharge(o, 500000, 'QA1170', 'qa');
  insert into core.ai_use (account_id, org_id, kind, feature, tokens, paise, balance_after, ref, at) values
    (v, o, 'use', 'call_summary', 1, -5, 0, 'a', t at time zone 'Asia/Kolkata'), (v, o, 'use', 'call_summary', 10, -5, 0, 'b', (t - interval '1 minute') at time zone 'Asia/Kolkata'),
    (v, o, 'use', 'ready_reply', 100, 0, 0, 'c', (m - interval '1 minute') at time zone 'Asia/Kolkata'), (v, o, 'use', 'ready_reply', 1000, 0, 0, 'd', (m - interval '1 month') at time zone 'Asia/Kolkata'),
    (v, o, 'use', 'ready_reply', 10000, 0, 0, 'e', (m - interval '1 month' - interval '1 minute') at time zone 'Asia/Kolkata'), (v, o, 'use', 'ready_reply', 100000, -7, 0, 'f', t at time zone 'Asia/Kolkata'), (v, o, 'refund', 'ready_reply', 100000, 7, 0, 'f', now());
  j := adm.ai_statement(o);
  w1 := case when t = m then 110 else 10 end;
  if pg_temp.tok(j, 'today') <> 1 or pg_temp.tok(j, 'yesterday') <> w1 then raise exception 'FAIL 1: days %', j -> 'periods'; end if;
  want := 1 + case when t = m then 0 else 10 end;
  if pg_temp.tok(j, 'month') <> want or pg_temp.tok(j, 'last_month') <> 1111 - want or pg_temp.tok(j, 'all') <> 11111 then raise exception 'FAIL 2: months %', j -> 'periods'; end if;
  if jsonb_array_length(j -> 'recharges') <> 1 or j -> 'recharges' -> 0 ->> 'ref' <> 'QA1170' or exists (select 1 from jsonb_array_elements(j -> 'uses') x where x ->> 'kind' = 'recharge') then raise exception 'FAIL 3: recharges'; end if;
  perform adm.ai_ask(o, null, 700); if (adm.ai_statement(o) #>> '{waiting,paise}')::int is distinct from 70000 then raise exception 'FAIL 4: waiting'; end if;
  perform pg_temp.as_user(uc); if adm.ai_statement(o) is not null then raise exception 'FAIL 5: a counsellor sees money'; end if;
  raise notice '1170 ok';
end $$;
rollback;
