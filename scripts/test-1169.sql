-- Self-test for 1169 (on and off by the main account). Rolled back.
begin;
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal2')::text, true); perform set_config('adm.wok', '', true); end $$;
do $$
declare u uuid := gen_random_uuid(); uc uuid := gen_random_uuid(); ux uuid := gen_random_uuid(); o uuid; v uuid;
begin
  insert into auth.users (id, email, aud, role) values (u, 'admissions@qa1169.example.org', 'authenticated', 'authenticated'), (uc, 'counsellor@qa1169.example.org', 'authenticated', 'authenticated'), (ux, 'admissions@qa1169b.example.org', 'authenticated', 'authenticated');
  o := adm.signup_organisation('QA 1169 College', 'college', 'admissions@qa1169.example.org'); perform adm.signup_organisation('QA 1169 Other', 'college', 'admissions@qa1169b.example.org');
  v := core.account_of_org(o); insert into core.official_domain (account_id, domain) values (v, 'qa1169.example.org');
  perform pg_temp.as_user(u); perform adm.grant_role(o, 'counsellor@qa1169.example.org', 'counsellor', '{}');
  begin perform adm.ai_toggle(o, 'ai_calling', true); raise exception 'FAIL 1: on with an empty wallet'; exception when others then if sqlerrm not like 'Recharge the wallet%' then raise; end if; end;
  perform adm.ai_ask(o, 'ai_calling', null); perform adm.ai_ask(o, 'call_first', null); perform adm.ai_ask(o, null, 1000);
  perform adm.ai_toggle(o, 'call_first', false);
  if adm.ai_state(o) -> 'asked' <> '["ai_calling"]'::jsonb then raise exception 'FAIL 2: a cancelled one still waits'; end if;
  perform core.ai_recharge(o, 100000, 'QA1169', 'qa');
  if adm.ai_state(o) -> 'features' <> '["ai_calling"]'::jsonb or adm.ai_state(o) -> 'asked' <> '[]'::jsonb then raise exception 'FAIL 3: waiting one did not switch on: %', adm.ai_state(o); end if;
  perform adm.ai_toggle(o, 'ready_reply', true); perform adm.ai_toggle(o, 'ai_calling', false);
  if adm.ai_state(o) -> 'features' <> '["ready_reply"]'::jsonb then raise exception 'FAIL 4'; end if;
  begin perform adm.ai_toggle(o, 'bills', true); raise exception 'FAIL 5: another product''s feature'; exception when others then if sqlerrm not like 'Unknown feature' then raise; end if; end;
  perform pg_temp.as_user(uc);
  begin perform adm.ai_toggle(o, 'ai_calling', true); raise exception 'FAIL 6: a counsellor switched it'; exception when others then if sqlerrm not like 'Only an admissions head%' then raise; end if; end;
  perform pg_temp.as_user(ux);
  begin perform adm.ai_toggle(o, 'ready_reply', false); raise exception 'FAIL 7: another college switched it'; exception when others then if sqlerrm not like 'Only an admissions head%' then raise; end if; end;
  raise notice '1169 ok';
end $$;
rollback;
