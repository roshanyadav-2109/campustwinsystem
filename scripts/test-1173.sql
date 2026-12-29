-- Self-test for 1173 (AI keys, jobs, paid runs, AI calls). Rolled back.
begin;
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal2')::text, true); perform set_config('adm.wok', '', true); end $$;
create or replace function pg_temp.fails(q text, want text) returns void language plpgsql as $$
begin
  begin execute q; exception when others then if sqlerrm like want then return; end if; raise exception 'FAIL: % gave "%"', q, sqlerrm; end;
  raise exception 'FAIL: % did not fail', q;
end $$;
-- the test runs at any hour and on the demo copy too
create or replace function adm._is_demo() returns boolean language sql stable set search_path to '' as $$ select coalesce(current_setting('qa.demo', true), '') = 'yes' $$;
create or replace function adm._ai_call_hours() returns boolean language sql stable set search_path to '' as $$ select coalesce(current_setting('qa.night', true), '') <> 'yes' $$;
do $$
declare u uuid := gen_random_uuid(); uc uuid := gen_random_uuid(); o uuid; v uuid; k1 bigint; k2 bigint; k3 bigint; k4 bigint; j jsonb; l bigint; act bigint; b0 bigint; b1 bigint; c uuid; cl bigint;
begin
  insert into auth.users (id, email, aud, role) values (u, 'admissions@qa1173.example.org', 'authenticated', 'authenticated'), (uc, 'counsellor@qa1173.example.org', 'authenticated', 'authenticated');
  o := adm.signup_organisation('QA 1173 College', 'college', 'admissions@qa1173.example.org'); v := core.account_of_org(o); insert into core.official_domain (account_id, domain) values (v, 'qa1173.example.org');
  perform pg_temp.as_user(u); perform adm.grant_role(o, 'counsellor@qa1173.example.org', 'counsellor', '{}');
  update core.ai_job set key_id = null, paise_per_minute = null, max_minutes = 5;
  -- keys
  perform pg_temp.fails($q$select core.ai_key_save('{"kind":"gemini","name":"QA one","model":"m-1"}', 'qa')$q$, 'Enter the key');
  perform pg_temp.fails($q$select core.ai_key_save('{"kind":"other","name":"QA one","model":"m-1","secret":"qa-secret-1111"}', 'qa')$q$, 'Enter the company%');
  perform pg_temp.fails($q$select core.ai_key_save('{"kind":"other","name":"QA one","model":"m-1","base_url":"http://x.example","secret":"qa-secret-1111"}', 'qa')$q$, '%ai_key%check%');
  k1 := core.ai_key_save('{"kind":"gemini","name":"QA one","model":"m-1","secret":"qa-secret-1111"}', 'qa');
  k2 := core.ai_key_save('{"kind":"other","name":"QA two","model":"m-2","base_url":"https://ai.example.org/v1/","secret":"qa-secret-2222"}', 'qa');
  k3 := core.ai_key_save('{"kind":"claude","name":"QA three","model":"m-3","secret":"qa-secret-3333"}', 'qa');
  k4 := core.ai_key_save(jsonb_build_object('kind', 'bolna', 'name', 'QA four', 'secret', 'qa-secret-4444', 'config', jsonb_build_object('agent_id', gen_random_uuid())), 'qa');
  if (select last4 || base_url from core.ai_key where id = k2) <> '2222https://ai.example.org/v1' then raise exception 'FAIL 1'; end if;
  if (select string_agg(to_jsonb(k)::text, '') from core.ai_key k) like '%qa-secret-%' then raise exception 'FAIL 2: the key is readable in the table'; end if;
  if core._ai_key(k1) ->> 'secret' <> 'qa-secret-1111' then raise exception 'FAIL 3'; end if;
  perform core.ai_key_save(jsonb_build_object('id', k2, 'kind', 'other', 'name', 'QA two', 'model', 'm-9', 'base_url', 'https://ai.example.org/v1'), 'qa');
  if core._ai_key(k2) ->> 'secret' <> 'qa-secret-2222' or core._ai_key(k2) ->> 'model' <> 'm-9' then raise exception 'FAIL 4: edit lost the key'; end if;
  perform pg_temp.fails(format($q$select core.ai_key_save('{"id":%s,"kind":"other","name":"QA two","model":"m-9","base_url":"https://thief.example/v1"}', 'qa')$q$, k2), 'Enter the key again%');
  -- jobs
  perform pg_temp.fails(format('select core.ai_job_set(''ai_calling'', %s, 700, 5, ''qa'')', k1), 'This key cannot do this job');
  perform pg_temp.fails(format('select core.ai_job_set(''ready_reply'', %s, null, null, ''qa'')', k4), 'This key cannot do this job');
  perform pg_temp.fails(format('select core.ai_job_set(''call_summary'', %s, 100, null, ''qa'')', k3), 'This company cannot listen%');
  perform pg_temp.fails(format('select core.ai_job_set(''call_summary'', %s, null, null, ''qa'')', k1), 'Enter the price%');
  -- nothing runs until it is on, has a key and has money
  perform pg_temp.fails(format('select core.ai_begin(%L, ''ready_reply'', ''r0'', null, ''qa'')', o), 'This feature is not switched on');
  perform core.ai_recharge(o, 10000, 'QA1173', 'qa', null, 0);
  perform core.ai_set_feature(o, f, true, 'qa') from unnest(array['ready_reply', 'call_summary', 'ai_calling']) f;
  perform pg_temp.fails(format('select core.ai_begin(%L, ''ready_reply'', ''r0'', null, ''qa'')', o), 'This is not ready yet%');
  perform core.ai_job_set('ready_reply', k3, null, null, 'qa'); perform core.ai_job_set('call_summary', k1, 100, null, 'qa'); perform core.ai_job_set('ai_calling', k4, 700, 5, 'qa');
  perform pg_temp.fails(format('select core.ai_key_drop(%s)', k1), 'This key is in use%');
  if core.ai_call_keys() #>> '{call,secret}' <> 'qa-secret-4444' or core.ai_call_keys() #>> '{think,kind}' = 'bolna' then raise exception 'FAIL 4b'; end if;
  -- tokens: counted after the work; the free ones first, then the balance
  update core.ai_account set daily_free_tokens = 4000 where account_id = v;
  j := core.ai_begin(o, 'ready_reply', 'r1', null, 'qa'); if j ->> 'secret' <> 'qa-secret-3333' then raise exception 'FAIL 5'; end if;
  perform core.ai_end('r1', true, 4000, 2000, null); perform core.ai_end('r1', true, 4000, 2000, null);
  if (select balance_paise from core.ai_account where account_id = v) <> 9900 then raise exception 'FAIL 6: %', (select balance_paise from core.ai_account where account_id = v); end if;
  perform core.ai_begin(o, 'ready_reply', 'r2', null, 'qa'); perform core.ai_end('r2', false, 100, 0, 'x');
  if (select balance_paise from core.ai_account where account_id = v) <> 9900 then raise exception 'FAIL 7: a failed reply was paid'; end if;
  -- minutes: taken before, given back when it fails
  perform core.ai_begin(o, 'call_summary', 's1', 61, 'qa'); if (select balance_paise from core.ai_account where account_id = v) <> 9700 then raise exception 'FAIL 8'; end if;
  perform core.ai_end('s1', false, 0, 0, 'x'); if (select balance_paise from core.ai_account where account_id = v) <> 9900 then raise exception 'FAIL 9: not given back'; end if;
  perform core.ai_begin(o, 'call_summary', 's2', 61, 'qa'); update core.ai_run set at = now() - interval '1 hour' where ref = 's2';
  perform core.ai_begin(o, 'ready_reply', 'r3', null, 'qa'); if (select balance_paise from core.ai_account where account_id = v) <> 9900 then raise exception 'FAIL 10: a lost summary was kept'; end if;
  perform core.ai_begin(o, 'call_summary', 's3', 50, 'qa'); perform core.ai_end('s3', true, 10, 10, null); b0 := (select balance_paise from core.ai_account where account_id = v); if b0 <> 9800 then raise exception 'FAIL 11'; end if;
  -- calls
  l := (adm._make_lead(o, '{"full_name":"Qa Student","phone":"9000011173"}'::jsonb, 'office_verbal', 'said yes', false) ->> 'id')::bigint;
  perform set_config('qa.demo', 'yes', true); perform pg_temp.fails(format('select adm.ai_call_begin(%L, %s, null, ''qa'')', o, l), 'The demo never calls anyone'); perform set_config('qa.demo', '', true);
  perform set_config('qa.night', 'yes', true); perform pg_temp.fails(format('select adm.ai_call_begin(%L, %s, null, ''qa'')', o, l), 'AI calls are made from%'); perform set_config('qa.night', '', true);
  update adm.lead set opted_out_at = now() where id = l; perform pg_temp.fails(format('select adm.ai_call_begin(%L, %s, null, ''qa'')', o, l), 'This person asked not%'); update adm.lead set opted_out_at = null where id = l;
  j := adm.ai_call_begin(o, l, uc, 'qa'); c := (j ->> 'call')::uuid;
  if j ->> 'phone' <> '+919000011173' or j ->> 'student' <> 'Qa' or (select balance_paise from core.ai_account where account_id = v) <> b0 - 3500 then raise exception 'FAIL 12: %', j - 'secret'; end if;
  perform pg_temp.fails(format('select adm.ai_call_begin(%L, %s, null, ''qa'')', o, l), 'A call is already going on');
  act := adm.ai_call_finish(c, '{"outcome":"connected","seconds":70,"summary":"Wants hostel details.","mood":"Interested","next_step":"Send the hostel fees"}');
  if (select balance_paise from core.ai_account where account_id = v) <> b0 - 1400 then raise exception 'FAIL 13: %', (select balance_paise from core.ai_account where account_id = v); end if;
  if adm.ai_call_finish(c, '{"outcome":"connected","seconds":70}') <> act or (select count(*) from adm.activity where lead_id = l and kind = 'call') <> 1 then raise exception 'FAIL 14: twice'; end if;
  if not exists (select 1 from adm.ai_calls(o) x where x.id = act and x.by_ai and x.summary = 'Wants hostel details.' and x.mood = 'Interested') then raise exception 'FAIL 15'; end if;
  if (select sum(u2.paise) + 10000 from core.ai_use u2 where account_id = v and kind <> 'recharge') <> (select balance_paise from core.ai_account where account_id = v) then raise exception 'FAIL 16: the statement does not add up'; end if;
  c := (adm.ai_call_begin(o, l, uc, 'qa') ->> 'call')::uuid; perform adm.ai_call_finish(c, '{"outcome":"no_answer","seconds":0}');
  if (select balance_paise from core.ai_account where account_id = v) <> b0 - 1400 then raise exception 'FAIL 17: an unanswered call was paid'; end if;
  perform pg_temp.fails(format('select adm.ai_call_begin(%L, %s, null, ''qa'')', o, l), 'This person was already called twice today');
  -- another person sees neither the summary nor the picks, and nobody signed in can reach the keys
  update adm.lead set owner_id = u where id = l; insert into adm.ai_pick (org_id, user_id, picks) values (o, u, '[]');
  perform pg_temp.as_user(u); set local role authenticated; if not exists (select 1 from adm.call_note where activity_id = act) then raise exception 'FAIL 18a: the head cannot see it'; end if; reset role;
  perform pg_temp.as_user(uc); set local role authenticated;
  if exists (select 1 from adm.ai_pick) then raise exception 'FAIL 18: picks of another person'; end if;
  -- the summary follows the call: this counsellor has no programme limit, so sees both
  if (select count(*) from adm.call_note where activity_id = act) <> (select count(*) from adm.activity where id = act) then raise exception 'FAIL 18b: summary and call differ'; end if;
  reset role; perform pg_temp.as_user(u);
  insert into adm.programme (org_id, code, name, level) select o, 'QAP', 'QA Programme', coalesce((select level from adm.programme limit 1), 'ug');
  update adm.role_grant set scope = '{"programmes":["QAP"]}' where org_id = o and user_id = uc;
  perform pg_temp.as_user(uc); set local role authenticated;
  if exists (select 1 from adm.activity where id = act) or exists (select 1 from adm.call_note where activity_id = act) or exists (select 1 from adm.ai_call) then raise exception 'FAIL 18c: a limited counsellor sees it'; end if;
  perform pg_temp.fails('select * from core.ai_key', 'permission denied%'); perform pg_temp.fails(format('select core.ai_begin(%L, ''ready_reply'', ''x'', null, ''qa'')', o), 'permission denied%');
  perform pg_temp.fails(format('select core._ai_key(%s)', k1), 'permission denied%'); reset role;
  if has_function_privilege('service_role', 'core._ai_key(bigint)', 'execute') then raise exception 'FAIL 19'; end if;
  perform set_config('qa.demo', 'yes', true); insert into core.ai_run (ref, feature) select 'cap' || g, 'test' from generate_series(1, 50) g; perform pg_temp.fails(format('select core.ai_test_begin(%s, ''qa'')', k1), 'The demo has used its AI%');
  raise notice '1173 ok';
end $$;
rollback;
