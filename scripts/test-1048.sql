-- Self-test for 1048 (Admissions automatic messages setting, linked products). Run rolled back by migrate.sh.
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', case when u is null then '' else json_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal2')::text end, true);
  perform set_config('adm.wok', '', true);
end $$;

do $$
declare uown uuid := gen_random_uuid(); o uuid; m text; ok boolean := false;
begin
  insert into auth.users (id, email, aud, role) values (uown, 'admissions@qa1048.example.org', 'authenticated', 'authenticated');
  o := adm.signup_organisation('QA 1048 College', 'college', 'admissions@qa1048.example.org');
  perform pg_temp.as_user(uown);
  perform adm.set_auto_messages(o, '{"offer":true,"received":false}');
  if (select auto_messages from adm.settings where org_id = o) <> '{"offer":true,"received":false,"waitlist":false,"accepted":false,"admitted":false,"reminder":false}'::jsonb then
    raise exception 'FAIL A1 %', (select auto_messages from adm.settings where org_id = o);
  end if;
  if (select count(*) from adm.my_links(o)) <> 2 or not (select bool_and(is_on) from adm.my_links(o)) then raise exception 'FAIL B1'; end if;
  if not core.link_can_manage('admissions', o) then raise exception 'FAIL B2: the head manages Admissions links'; end if;
  m := public.link_set('admissions', o, 'admissions_finance_fees', false, null);
  if m is not null then raise exception 'FAIL B3 %', m; end if;
  if adm._link_ok(o, 'admissions_finance_fees') or adm._fin_org(o) is not null then raise exception 'FAIL B4: switched off'; end if;
  perform pg_temp.as_user(null);
  if core.link_can_manage('admissions', o) then raise exception 'FAIL B5'; end if;
  raise notice 'test-1048: all passed';
end $$;
