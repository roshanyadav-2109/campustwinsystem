-- Self-test for 1166 (admission sessions: selector, lock, carry forward). Rolled back.
begin;
create or replace function pg_temp.as_user(u uuid, ses bigint default null) returns void language plpgsql as $$
begin perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal2')::text, true); perform set_config('adm.wok', '', true);
  perform set_config('request.headers', case when ses is null then '{}' else json_build_object('x-adm-session', ses::text)::text end, true); end $$;
do $$
declare u uuid := gen_random_uuid(); uc uuid := gen_random_uuid(); ux uuid := gen_random_uuid(); o uuid; ox uuid; c1 bigint; c2 bigint; cx bigint; a bigint; b bigint; c bigint; d bigint; e bigint; r jsonb; n int; m text;
begin
  insert into auth.users (id, email, aud, role) values (u, 'admissions@qa1166.example.org', 'authenticated', 'authenticated'), (uc, 'counsellor@qa1166.example.org', 'authenticated', 'authenticated'), (ux, 'admissions@qa1166b.example.org', 'authenticated', 'authenticated');
  o := adm.signup_organisation('QA 1166 College', 'college', 'admissions@qa1166.example.org'); ox := adm.signup_organisation('QA 1166 Other', 'college', 'admissions@qa1166b.example.org');
  insert into core.official_domain (account_id, domain) values (core.account_of_org(o), 'qa1166.example.org');
  select id into c1 from adm.cycle where org_id = o; select id into cx from adm.cycle where org_id = ox;
  perform pg_temp.as_user(u);
  perform adm.grant_role(o, 'counsellor@qa1166.example.org', 'counsellor', '{}');
  a := (adm.add_lead(o, '{"full_name":"Asha Goes","phone":"9876511661","consent":true}') ->> 'id')::bigint;
  b := (adm.add_lead(o, '{"full_name":"Bina Admitted","phone":"9876511662","consent":true}') ->> 'id')::bigint;
  c := (adm.add_lead(o, '{"full_name":"Chitra Elsewhere","phone":"9876511663","consent":true}') ->> 'id')::bigint;
  d := (adm.add_lead(o, '{"full_name":"Divya Optout","phone":"9876511664","consent":true}') ->> 'id')::bigint;
  e := (adm.add_lead(o, '{"full_name":"Esha Fees","phone":"9876511665","consent":true}') ->> 'id')::bigint;
  set local session_replication_role = replica;
  update adm.lead set stage = 'admitted' where id = b; update adm.lead set stage = 'lost', lost_reason = 'joined_elsewhere' where id = c;
  update adm.lead set opted_out_at = now() where id = d; update adm.lead set stage = 'lost', lost_reason = 'fees' where id = e;
  set local session_replication_role = origin;
  begin perform adm.lock_session(o, c1, true); raise exception 'FAIL 1: locked the running session'; exception when others then if sqlerrm not like 'This is the running%' then raise; end if; end;
  c2 := adm.save_cycle(o, '{"name":"2099-00","is_current":true}');
  if adm._current_cycle(o) <> c2 then raise exception 'FAIL 2: running session'; end if;
  -- the selector
  perform pg_temp.as_user(u, c1);
  if adm._current_cycle(o) <> c1 or (adm.funnel(o) ->> 'total')::int <> 5 then raise exception 'FAIL 3: the chosen session is not shown'; end if;
  if (select s ->> 'name' from jsonb_array_elements(adm.sessions(o)) s where (s ->> 'shown')::boolean) = '2099-00' then raise exception 'FAIL 4: shown flag'; end if;
  n := (adm.add_lead(o, '{"full_name":"Farah New","phone":"9876511666","consent":true}') ->> 'id')::int;
  if not exists (select 1 from adm.lead where id = n and cycle_id = c2) then raise exception 'FAIL 5: a new enquiry went to an old session'; end if;
  perform pg_temp.as_user(u, cx);
  if adm._current_cycle(o) <> c2 then raise exception 'FAIL 6: a session of another college was accepted'; end if;
  perform set_config('request.jwt.claims', '{"role":"anon"}', true); perform set_config('request.headers', json_build_object('x-adm-session', c1::text)::text, true);
  if adm._current_cycle(o) <> c2 then raise exception 'FAIL 7: the public can switch the session'; end if;
  -- carry forward: only Asha and Esha
  perform pg_temp.as_user(u);
  r := adm.carry_count(o, c1, c2, '{"leave":["joined_elsewhere"]}');
  if (r ->> 'go')::int <> 2 or (r ->> 'all')::int <> 5 or (r ->> 'admitted')::int <> 1 or (r ->> 'elsewhere')::int <> 1 then raise exception 'FAIL 8: count %', r; end if;
  if (adm.carry_count(o, c1, c2, '{"leave":["joined_elsewhere","fees"]}') ->> 'go')::int <> 1 then raise exception 'FAIL 9: leaving out another reason'; end if;
  r := adm.carry_forward(o, c1, c2, '{"leave":["joined_elsewhere"]}');
  if (r ->> 'done')::int <> 2 or (r ->> 'left')::int <> 0 then raise exception 'FAIL 10: carried %', r; end if;
  select count(*) into n from adm.lead where cycle_id = c2 and carried_from in (a, e) and stage = 'new' and consent_at is not null; if n <> 2 then raise exception 'FAIL 11: % carried', n; end if;
  if exists (select 1 from adm.lead where cycle_id = c2 and full_name in ('Bina Admitted', 'Chitra Elsewhere', 'Divya Optout')) then raise exception 'FAIL 12: carried someone who must stay'; end if;
  if (adm.carry_forward(o, c1, c2, '{}') ->> 'done')::int <> 1 then raise exception 'FAIL 13: the second time only Chitra is left'; end if;
  if (select stage from adm.lead where id = a) <> 'new' or (select count(*) from adm.lead where cycle_id = c1) <> 5 then raise exception 'FAIL 14: the old session changed'; end if;
  -- lock
  perform adm.lock_session(o, c1, true);
  begin update adm.lead set city = 'Jaipur' where id = a; raise exception 'FAIL 15: changed a locked session'; exception when others then get stacked diagnostics m = message_text; if m not like 'Session % is locked%' then raise; end if; end;
  begin perform adm.save_cycle(o, jsonb_build_object('id', c1, 'name', 'New name')); raise exception 'FAIL 16: renamed a locked session'; exception when others then if sqlerrm not like 'Session % is locked%' then raise; end if; end;
  begin insert into adm.activity (org_id, lead_id, kind, note) values (o, a, 'note', 'x'); raise exception 'FAIL 17: wrote on a locked student'; exception when others then if sqlerrm not like 'Session % is locked%' then raise; end if; end;
  perform adm.opt_out(o, a, 'asked'); if (select opted_out_at from adm.lead where id = a) is null then raise exception 'FAIL 18: could not withdraw consent'; end if;
  update adm.lead set city = 'Jaipur' where id = (select id from adm.lead where carried_from = a and cycle_id = c2);
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true); update adm.lead set city = 'Ajmer' where id = a;
  perform pg_temp.as_user(uc);
  begin perform adm.lock_session(o, c1, false); raise exception 'FAIL 19: a counsellor opened a session'; exception when others then if sqlerrm not like 'Only an admissions head%' then raise; end if; end;
  begin perform adm.carry_forward(o, c1, c2, '{}'); raise exception 'FAIL 20: a counsellor carried people'; exception when others then if sqlerrm not like 'Only an admissions head%' then raise; end if; end;
  if jsonb_array_length(adm.sessions(o)) <> 2 then raise exception 'FAIL 21: a counsellor cannot see the sessions'; end if;
  if adm.sessions(ox) is not null then raise exception 'FAIL 22: another college''s sessions'; end if;
  perform pg_temp.as_user(u); perform adm.lock_session(o, c1, false); update adm.lead set city = 'Jaipur' where id = a;
  raise notice '1166 ok';
end $$;
rollback;
