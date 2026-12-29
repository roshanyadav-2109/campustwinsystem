-- Self-test for 1172 (GST on wallet recharges, switched and set from our console). Rolled back.
begin;
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal2')::text, true); perform set_config('adm.wok', '', true); end $$;
do $$
declare u uuid := gen_random_uuid(); uc uuid := gen_random_uuid(); o uuid; v uuid; s jsonb; j jsonb;
begin
  insert into auth.users (id, email, aud, role) values (u, 'admissions@qa1172.example.org', 'authenticated', 'authenticated'), (uc, 'counsellor@qa1172.example.org', 'authenticated', 'authenticated');
  o := adm.signup_organisation('QA 1172 College', 'college', 'admissions@qa1172.example.org'); v := core.account_of_org(o); insert into core.official_domain (account_id, domain) values (v, 'qa1172.example.org');
  perform pg_temp.as_user(u); perform adm.grant_role(o, 'counsellor@qa1172.example.org', 'counsellor', '{}');
  perform core.gst_set('wallet', true, 18, 'qa');
  if (adm.ai_state(o) ->> 'gst_pct')::numeric <> 18 then raise exception 'FAIL 1: rate'; end if;
  perform adm.ai_ask(o, null, 7500); s := adm.ai_state(o);
  if (s ->> 'asked_paise')::bigint <> 750000 or (s ->> 'asked_gst_paise')::bigint <> 135000 then raise exception 'FAIL 2: %', s; end if;
  -- a new rate does not change what was asked; asking again takes the new one
  perform core.gst_set('wallet', true, 12.5, 'qa'); if (adm.ai_state(o) ->> 'asked_gst_paise')::bigint <> 135000 then raise exception 'FAIL 3: the request changed'; end if;
  perform adm.ai_ask(o, null, 101); if (adm.ai_state(o) ->> 'asked_gst_paise')::bigint <> 1263 then raise exception 'FAIL 4: %', adm.ai_state(o); end if;
  -- the wallet gets the recharge only, never the GST
  if core.ai_recharge(o, 750000, 'QA1172a', 'qa', null, 18) <> 750000 then raise exception 'FAIL 5: GST reached the wallet'; end if;
  perform core.ai_recharge(o, 10000, 'QA1172b', 'qa'); perform core.ai_recharge(o, 10000, 'QA1172c', 'qa', null, 0);
  j := adm.ai_statement(o) -> 'recharges';
  if (select string_agg(x ->> 'gst_paise', ',' order by x ->> 'ref') from jsonb_array_elements(j) x) <> '135000,1250,0' then raise exception 'FAIL 6: %', j; end if;
  -- off: nothing is added
  perform core.gst_set('wallet', false, 18, 'qa'); perform adm.ai_ask(o, null, 5000); s := adm.ai_state(o);
  if (s ->> 'gst_pct')::numeric <> 0 or (s ->> 'asked_gst_paise')::bigint <> 0 or (adm.ai_statement(o) #>> '{waiting,gst_paise}')::bigint <> 0 then raise exception 'FAIL 7: off: %', s; end if;
  begin perform core.gst_set('wallet', true, 0, 'qa'); raise exception 'FAIL 8: rate 0'; exception when others then if sqlerrm not like 'Enter a GST rate%' then raise; end if; end;
  begin perform core.gst_set('other', true, 18, 'qa'); raise exception 'FAIL 9: kind'; exception when others then if sqlerrm <> 'Unknown charge' then raise; end if; end;
  begin perform core.ai_recharge(o, 10000, 'QA1172d', 'qa', null, 51); raise exception 'FAIL 10: rate'; exception when others then if sqlerrm not like 'Enter a GST rate%' then raise; end if; end;
  if has_function_privilege('authenticated', 'core.gst_set(text, boolean, numeric, text)', 'execute') or has_function_privilege('authenticated', 'core.ai_recharge(uuid, bigint, text, text, text, numeric)', 'execute') or has_table_privilege('authenticated', 'core.gst_setting', 'select') then raise exception 'FAIL 11: open to users'; end if;
  perform pg_temp.as_user(uc); if adm.ai_state(o) ? 'gst_pct' or adm.ai_state(o) ? 'asked_gst_paise' then raise exception 'FAIL 12: a counsellor sees money'; end if;
  raise notice '1172 ok';
end $$;
rollback;
