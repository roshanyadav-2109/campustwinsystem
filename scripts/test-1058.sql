-- Self-test for 1058 (Eternity Admissions partner portal: codes, access link, adding students, no stealing existing enquiries, only own
-- students, commission; one-time codes sent through the email connector and scrubbed). Rolled back by migrate.sh.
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
  uown uuid := gen_random_uuid(); o uuid; code text; p1 bigint; p2 bigint; tok text; tok2 text; r jsonb; l bigint; otp text; ob bigint; att int; cm bigint;
begin
  insert into auth.users (id, email, aud, role, raw_user_meta_data) values (uown, 'admissions@qa1058.example.org', 'authenticated', 'authenticated', '{"full_name":"Head"}');
  o := adm.signup_organisation('QA 1058 College', 'college', 'admissions@qa1058.example.org');
  insert into core.official_domain (account_id, domain) values (core.account_of_org(o), 'qa1058.example.org');
  code := (select public_code from adm.settings where org_id = o);
  perform pg_temp.as_user(uown);
  perform adm.save_programme(o, '{"code":"BBA","name":"BBA"}');
  p1 := adm.save_partner(o, '{"name":"Ravi Kumar","firm":"Bright Future Consultants","email":"Ravi@BrightFuture.example.com","commission_kind":"flat","commission_value":5000}');
  p2 := adm.save_partner(o, '{"name":"Other Agent","email":"other@agent.example.com"}');
  if (select s.kind from adm.partner x join adm.source s on s.id = x.source_id where x.id = p1) <> 'agent' then raise exception 'FAIL A1'; end if;
  l := (adm.add_lead(o, jsonb_build_object('full_name', 'Existing Student', 'phone', '9811700009', 'consent', true)) ->> 'id')::bigint;

  -- A. without an email provider the code cannot be sent; an access link works; unknown emails get the same answer
  perform pg_temp.as_user(null);
  r := adm.partner_code_request(code, 'ravi@brightfuture.example.com');
  if (r ->> 'sent')::boolean or r ->> 'reason' <> 'no_sender' then raise exception 'FAIL A2 %', r; end if;
  if not (adm.partner_code_request(code, 'nobody@example.com') ->> 'sent')::boolean then raise exception 'FAIL A3'; end if;
  perform pg_temp.as_user(uown);
  tok := adm.partner_access_link(o, p1);
  tok2 := adm.partner_access_link(o, p2);
  perform pg_temp.as_user(null);

  -- B. adding students: consent needed; an existing enquiry is not given to the partner
  if not pg_temp.refused(format('select adm.partner_add_lead(%L, %L, %L)', code, tok, '{"full_name":"New One","phone":"9811700001"}'), 'agreed to be contacted') then raise exception 'FAIL B1'; end if;
  r := adm.partner_add_lead(code, tok, '{"full_name":"New One","phone":"9811700001","consent":true}');
  if not (r ->> 'added')::boolean then raise exception 'FAIL B2 %', r; end if;
  r := adm.partner_add_lead(code, tok, '{"full_name":"Existing Student","phone":"9811700009","consent":true}');
  if (r ->> 'added')::boolean or (select partner_id from adm.lead where id = l) is not null then raise exception 'FAIL B3'; end if;

  -- C. each partner sees only their own; commission when admitted
  if jsonb_array_length(adm.partner_me(code, tok) -> 'students') <> 1 or jsonb_array_length(adm.partner_me(code, tok2) -> 'students') <> 0 then raise exception 'FAIL C1'; end if;
  if (adm.partner_me(code, tok) ->> 'earned')::numeric <> 0 then raise exception 'FAIL C2'; end if;
  update adm.lead set stage = 'admitted' where phone = '9811700001' and org_id = o;
  if (adm.partner_me(code, tok) ->> 'earned')::numeric <> 5000 then raise exception 'FAIL C3'; end if;
  if (adm.partner_me(code, tok) -> 'students' -> 0) ? 'phone' then raise exception 'FAIL C4: partner sees contact details back'; end if;

  -- D. a paused partner is signed out
  perform pg_temp.as_user(uown);
  perform adm.save_partner(o, jsonb_build_object('id', p2, 'name', 'Other Agent', 'email', 'other@agent.example.com', 'status', 'paused'));
  perform pg_temp.as_user(null);
  if not pg_temp.refused(format('select adm.partner_me(%L, %L)', code, tok2), 'session has ended') then raise exception 'FAIL D1'; end if;

  -- E. with an email provider, codes go out through it, and the code leaves the outbox once sent
  perform pg_temp.as_user(uown);
  cm := adm.connector_save(o, '{"provider":"resend","config":{"from_email":"admissions@qa1058.example.org"},"secret":{"api_key":"re_test_1"}}');
  perform adm.connector_activate(o, cm, true);
  perform pg_temp.as_user(null);
  r := adm.portal_code_request(code, 'student@example.com');
  if not (r ->> 'sent')::boolean then raise exception 'FAIL E1 %', r; end if;
  select x.id, x.attempt into ob, att from adm.sender_claim(50) x where x.org_id = o and x.to_addr = 'student@example.com';
  if ob is null then raise exception 'FAIL E2'; end if;
  perform adm.sender_settle(ob, att, true, 'resend-1', null);
  if (select body from adm.outbox where id = ob) ~ '[0-9]{6}' then raise exception 'FAIL E3: the code stayed in the outbox'; end if;
  perform pg_temp.as_user(uown);
  if exists (select 1 from adm.outbox_list(o) where why = 'otp') then raise exception 'FAIL E4'; end if;
  raise notice 'test-1058: all passed';
end $$;
