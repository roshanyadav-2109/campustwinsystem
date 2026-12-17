-- Self-test for 1050 (Eternity Admissions calling: counsellor lines, click-to-call tickets, call events through a calls connector). Rolled back.
create or replace function pg_temp.refused(p_sql text, p_pat text) returns boolean language plpgsql as $$
begin
  execute p_sql;
  return false;
exception when others then
  if sqlerrm ~* 'syntax error|does not exist|ambiguous|invalid input|unrecognized|column .* is of type' then raise exception 'TEST BUG: % in %', sqlerrm, p_sql; end if;
  if sqlerrm !~* p_pat then raise exception 'WRONG REASON for %: % (wanted %)', p_sql, sqlerrm, p_pat; end if;
  return true;
end $$;
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', case when u is null then '' else json_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal2')::text end, true);
  perform set_config('adm.wok', '', true);
end $$;

do $$
declare
  uown uuid := gen_random_uuid(); ucs uuid := gen_random_uuid(); ucs2 uuid := gen_random_uuid();
  o uuid; l1 bigint; cx bigint; tk text; r jsonb; skey text;
begin
  insert into auth.users (id, email, aud, role, raw_user_meta_data) values
    (uown, 'admissions@qa1050.example.org', 'authenticated', 'authenticated', '{"full_name":"Head"}'),
    (ucs, 'counsellor@qa1050.example.org', 'authenticated', 'authenticated', '{"full_name":"Neha"}'),
    (ucs2, 'counsellor2@qa1050.example.org', 'authenticated', 'authenticated', '{"full_name":"Ravi"}');
  o := adm.signup_organisation('QA 1050 College', 'college', 'admissions@qa1050.example.org');
  insert into core.official_domain (account_id, domain) values (core.account_of_org(o), 'qa1050.example.org');
  perform pg_temp.as_user(uown);
  perform adm.grant_role(o, 'counsellor@qa1050.example.org', 'counsellor', '{}');
  perform adm.grant_role(o, 'counsellor2@qa1050.example.org', 'counsellor', '{}');
  l1 := (adm.add_lead(o, jsonb_build_object('full_name', 'Riya Sharma', 'phone', '9811300001', 'consent', true, 'owner_id', ucs)) ->> 'id')::bigint;

  -- A. no provider: click-to-call is refused in words; lines are per person
  perform pg_temp.as_user(ucs);
  if not pg_temp.refused(format('select adm.call_ticket_start(%L, %s)', o, l1), 'No calling provider') then raise exception 'FAIL A1'; end if;
  perform adm.set_agent_line(o, null, '+91 98113 99999', 'neha_agent');
  if (select phone from adm.agent_line where org_id = o and user_id = ucs) <> '9811399999' then raise exception 'FAIL A2'; end if;
  if not pg_temp.refused(format('select adm.set_agent_line(%L, %L, %L, null)', o, ucs2, '9811388888'), 'Only an admissions head sets another') then raise exception 'FAIL A3'; end if;
  if (select count(*) from adm.agent_lines(o)) <> 1 then raise exception 'FAIL A4'; end if;

  -- B. an Exotel connector (keys in the vault), switched on; the ticket is for one call; the server's load uses it up
  perform pg_temp.as_user(uown);
  cx := adm.connector_save(o, '{"provider":"exotel","label":"Exotel","config":{"account_sid":"qacollege1","subdomain":"api.in.exotel.com","caller_id":"08040001111","api_key":"k1"},"secret":{"api_token":"tok_secret_1234"}}');
  perform adm.connector_activate(o, cx, true);
  perform pg_temp.as_user(ucs2);
  if not pg_temp.refused(format('select adm.call_ticket_start(%L, %s)', o, l1), 'Set your calling line') then raise exception 'FAIL B1'; end if;
  perform pg_temp.as_user(ucs);
  if (adm.call_ready(o) ->> 'provider') <> 'Exotel' then raise exception 'FAIL B2'; end if;
  tk := adm.call_ticket_start(o, l1);
  perform pg_temp.as_user(null);
  r := adm.call_ticket_load(tk);
  if r ->> 'to' <> '9811300001' or r ->> 'agent_phone' <> '9811399999' or (r ->> 'secret') not like '%tok_secret_1234%' then raise exception 'FAIL B3 %', r - 'secret'; end if;
  if adm.call_ticket_load(tk) is not null then raise exception 'FAIL B4: ticket used twice'; end if;
  perform adm.call_ticket_done((r ->> 'ticket_id')::bigint, true, 'Exotel call sid abc');
  if not exists (select 1 from adm.activity where lead_id = l1 and note like 'Call placed through Exotel%') then raise exception 'FAIL B5'; end if;

  -- C. the call event comes back through the connector's address: on the timeline, with the counsellor found by their line
  select status_key into skey from adm.connector where id = cx;
  r := adm.connector_call(skey, '{"from":"08040001111","to":"9811300001","direction":"out","duration_sec":95,"status":"answered","ref":"exo-1","agent_phone":"9811399999"}');
  if r ->> 'lead_no' is null then raise exception 'FAIL C1 %', r; end if;
  if (select by_id from adm.activity where lead_id = l1 and kind = 'call' and detail ->> 'ref' = 'exo-1') is distinct from ucs then raise exception 'FAIL C2'; end if;
  if (select duration_sec from adm.activity where lead_id = l1 and kind = 'call' and detail ->> 'ref' = 'exo-1') <> 95 then raise exception 'FAIL C3'; end if;
  r := adm.connector_call(skey, '{"from":"+91 98113 00077","direction":"missed","ref":"exo-2"}');
  if not exists (select 1 from adm.lead where org_id = o and phone = '9811300077') then raise exception 'FAIL C4: missed call did not make an enquiry'; end if;
  perform pg_temp.as_user(uown);
  perform adm.connector_activate(o, cx, false);
  perform pg_temp.as_user(null);
  if not pg_temp.refused(format('select adm.connector_call(%L, %L)', skey, '{"from":"9811300078","direction":"missed","ref":"exo-3"}'), 'Unknown or closed feed') then raise exception 'FAIL C5'; end if;
  raise notice 'test-1050: all passed';
end $$;
