-- Self-test for 1144 (Paytm, SabPaisa, Instamojo): the one list, live mode refused on both sides of the database, test mode and the
-- gateways that already work unchanged, lifting the list, and an outsider. Rolled back.
begin;
create function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', u, 'aal', 'aal2', 'session_id', gen_random_uuid(),
    'amr', jsonb_build_array(jsonb_build_object('method', 'totp')))::text, true);
end $$;
create function pg_temp.su() returns void language plpgsql as $$
begin perform set_config('request.jwt.claims', '{}', true); end $$;
create function pg_temp.try(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'ok'; exception when others then return sqlerrm; end $$;

do $$
declare
  own uuid := gen_random_uuid(); ofc uuid := gen_random_uuid(); out_ uuid := gen_random_uuid();
  s1 bigint; v_staff bigint; o uuid; v_org text; r text; v text; g bigint; gl bigint; p text; keys jsonb; sec jsonb;
begin
  -- what the gateways that already work take is exactly what it was
  if fin._gw_fields('razorpay') <> '{"public": ["key_id"], "secret": ["key_secret", "webhook_secret"], "required": ["key_secret"]}'::jsonb
     or fin._gw_fields('payu') <> '{"public": ["key"], "secret": ["salt"], "required": ["salt"]}'::jsonb
     or fin._gw_fields('cashfree') <> '{"public": ["app_id"], "secret": ["secret_key"], "required": ["secret_key"]}'::jsonb
     or fin._gw_fields('ccavenue') <> '{"public": ["merchant_id", "access_code"], "secret": ["working_key"], "required": ["working_key"]}'::jsonb
     or fin._gw_fields('hdfc') <> '{"public": ["merchant_id", "reseller_id"], "secret": ["api_key"], "required": ["api_key"]}'::jsonb
     or fin._gw_fields('easebuzz') <> '{"public": ["key"], "secret": ["salt"], "required": ["salt"]}'::jsonb
     or fin._gw_fields('test') <> '{"public": [], "secret": [], "required": []}'::jsonb
     or fin._gw_fields('nobody') is not null then raise exception 'FAIL an old gateway''s fields changed'; end if;
  if app.gateway_awaiting_trial() <> array['paytm', 'sabpaisa', 'instamojo'] then raise exception 'FAIL the list: %', app.gateway_awaiting_trial(); end if;
  if has_function_privilege('anon', 'public.gateways_awaiting_trial()', 'execute') or not has_function_privilege('authenticated', 'public.gateways_awaiting_trial()', 'execute')
     or has_function_privilege('anon', 'public.set_active_gateway(bigint, text[])', 'execute') then raise exception 'FAIL grants'; end if;

  insert into auth.users (id, email, instance_id, aud, role)
  select u, 'qa-1144-' || i || '@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'
    from unnest(array[own, ofc, out_]) with ordinality t(u, i);
  update core.fin_basic_config set auto_provision = true where id;
  insert into public.school (name, slug, is_sample) values ('Sample - QA 1144', 'sample-qa-1144', true) returning id into s1;
  update core.fin_basic_config set auto_provision = false where id;
  select org_id into o from public.school where id = s1;
  select name into v_org from core.organisation where id = o;
  insert into core.membership (org_id, user_id, role, status) values (o, own, 'owner', 'active') on conflict do nothing;
  insert into public.staff (school_id, full_name, email, role) values (s1, 'QA Office', 'qa-1144-2@example.test', 'office') returning id into v_staff;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (ofc, 'staff', 'QA Office', s1, v_staff)
    on conflict (id) do update set role = 'staff', school_id = s1, staff_id = v_staff;
  update public.school set address = '1 QA Road', phone = '9000001144' where id = s1;

  -- ===================================================================================== CampusTwin (fees)
  foreach p in array array['paytm', 'sabpaisa', 'instamojo', 'payu'] loop
    keys := case p when 'instamojo' then '{"client_id": "QA"}'::jsonb when 'payu' then '{"key": "QA"}'::jsonb else '{"merchant_id": "QA"}'::jsonb end;
    perform pg_temp.su();
    insert into fees.payment_gateway (school_id, provider, mode, config, secret_id) values (s1, p, 'test', keys, gen_random_uuid()) returning id into g;
    insert into fees.payment_gateway (school_id, provider, mode, config, secret_id) values (s1, p, 'live', keys, gen_random_uuid()) returning id into gl;
    perform set_config('request.jwt.claims', json_build_object('sub', ofc, 'role', 'authenticated')::text, true); set local role authenticated;
    r := pg_temp.try(format('select public.set_active_gateway(%s, array[%L])', g, p));
    if r <> 'ok' then raise exception 'FAIL % test mode at a sample institution: %', p, r; end if;
    r := pg_temp.try(format('select public.set_active_gateway(%s, array[%L])', gl, p));
    reset role;
    if p = 'payu' and r <> 'ok' then raise exception 'FAIL PayU live no longer switches on: %', r; end if;
    if p <> 'payu' and r <> 'Waiting for a trial payment by CampusTwin' then raise exception 'FAIL % live: %', p, r; end if;
    if p <> 'payu' and (select active from fees.payment_gateway where id = gl) then raise exception 'FAIL % is live', p; end if;
    -- the refusal leaves what was on as it was
    if p <> 'payu' and not (select active from fees.payment_gateway where id = g) then raise exception 'FAIL % test gateway was switched off', p; end if;
  end loop;
  perform pg_temp.su();
  r := pg_temp.try(format('insert into fees.payment_gateway (school_id, provider, mode, config, active) values (%s, ''paytm'', ''live'', ''{}'', true)', s1));
  if r <> 'Waiting for a trial payment by CampusTwin' then raise exception 'FAIL a new row written switched on: %', r; end if;
  update fees.payment_gateway set config = '{}' where school_id = s1 and provider = 'paytm' and mode = 'live' returning id into g;
  perform set_config('request.jwt.claims', json_build_object('sub', ofc, 'role', 'authenticated')::text, true); set local role authenticated;
  r := pg_temp.try(format('select public.set_active_gateway(%s, array[''paytm''])', g));
  if r <> 'Save the gateway keys first' then raise exception 'FAIL Paytm without a merchant ID: %', r; end if;
  -- an outsider (signed in, no part in any institution)
  perform set_config('request.jwt.claims', json_build_object('sub', out_, 'role', 'authenticated')::text, true);
  r := pg_temp.try(format('select public.set_active_gateway(%s, array[''paytm''])', g));
  if r = 'ok' then raise exception 'FAIL an outsider switched a gateway'; end if;
  reset role;

  -- ===================================================================================== Finance (fin)
  foreach p in array array['paytm', 'sabpaisa', 'instamojo', 'easebuzz'] loop
    keys := case p when 'instamojo' then '{"client_id": "QA1144"}'::jsonb when 'easebuzz' then '{"key": "QA1144"}'::jsonb else '{"merchant_id": "QA1144"}'::jsonb end;
    sec := case p when 'paytm' then '{"merchant_key": "QAmerchantKEY144"}'::jsonb when 'sabpaisa' then '{"api_key": "QAapiKEY1144", "secret_key": "QAsecretKEY1144"}'::jsonb
                  when 'instamojo' then '{"client_secret": "QAclientSEC1144"}'::jsonb else '{"salt": "QAsalt1144"}'::jsonb end;
    perform pg_temp.as_user(own);
    g := fin.fee_gw_add(o, p, 'test', null);
    v := fin.fee_gw_save_keys(o, g, keys, sec);
    perform fin.fee_gw_activate(o, g);
    gl := fin.fee_gw_add(o, p, 'live', null);
    v := fin.fee_gw_save_keys(o, gl, keys, sec, null, v_org);
    perform fin.gateway_profile_save(o, '{"legal_name": "QA Trust", "address": "1 QA Road", "contact_phone": "9000001144"}'::jsonb);
    r := pg_temp.try(format('select fin.fee_gw_activate(%L, %s)', o, gl));
    if p = 'easebuzz' and r <> 'ok' then raise exception 'FAIL Easebuzz live no longer switches on: %', r; end if;
    if p <> 'easebuzz' and r <> 'Waiting for a trial payment by CampusTwin' then raise exception 'FAIL % live in Finance: %', p, r; end if;
    perform pg_temp.su();
    if p <> 'easebuzz' and ((select active from fin.gateway_setting where id = gl) or not (select active from fin.gateway_setting where id = g)) then
      raise exception 'FAIL % after the refusal', p;
    end if;
  end loop;
  perform pg_temp.as_user(out_);
  r := pg_temp.try(format('select fin.fee_gw_add(%L, ''paytm'', ''live'')', o));
  if r = 'ok' then raise exception 'FAIL an outsider added a gateway'; end if;
  perform pg_temp.su();

  -- ===================================================================================== lifting one gateway: the one list
  create or replace function app.gateway_awaiting_trial() returns text[] language sql immutable set search_path = '' as 'select array[''sabpaisa'', ''instamojo'']::text[]';
  select id into gl from fin.gateway_setting where org_id = o and provider = 'paytm' and mode = 'live';
  perform pg_temp.as_user(own);
  r := pg_temp.try(format('select fin.fee_gw_activate(%L, %s)', o, gl));
  if r <> 'ok' then raise exception 'FAIL Paytm after lifting: %', r; end if;
  select id into gl from fin.gateway_setting where org_id = o and provider = 'sabpaisa' and mode = 'live';
  r := pg_temp.try(format('select fin.fee_gw_activate(%L, %s)', o, gl));
  if r <> 'Waiting for a trial payment by CampusTwin' then raise exception 'FAIL SabPaisa lifted with Paytm: %', r; end if;
  perform pg_temp.su();
  raise notice '1144 ok';
end $$;
rollback;
