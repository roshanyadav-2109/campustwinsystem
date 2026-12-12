-- Self-test for 0883 (explicit main and backup admin of an account). Rolled-back dry run; raises on failure.
-- The person who signs up a new Desk organisation becomes its account's main admin; they hand over to another admin
-- login, who sets them as backup; the backup approves but cannot hand over; strangers cannot; the console sets both;
-- every change is logged.
do $t$
declare x uuid := gen_random_uuid(); y uuid := gen_random_uuid(); z uuid := gen_random_uuid(); d uuid; a uuid; r jsonb; n int;
  ex text := 'qa-883x-' || gen_random_uuid() || '@example.com'; ey text := 'qa-883y-' || gen_random_uuid() || '@example.com';
begin
  if has_table_privilege('authenticated', 'core.account_admin_log', 'SELECT') then raise exception '0883: log open to clients'; end if;
  if has_function_privilege('authenticated', 'core.account_set_admins(uuid, text, text[], text)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.account_admin_handover(text, uuid, uuid)', 'EXECUTE') then raise exception '0883: grants wrong'; end if;

  insert into auth.users (id, email, aud, role) values (x, ex, 'authenticated', 'authenticated'), (y, ey, 'authenticated', 'authenticated'),
    (z, 'qa-883z-' || z || '@example.com', 'authenticated', 'authenticated');
  d := desk.signup_organisation('QA 883 Desk', 'school', ex);
  a := core.account_of_org(d);
  if (select main_admin_user_id from core.institution_account where id = a) is distinct from x then raise exception '0883: signer is not main admin'; end if;
  insert into core.membership (org_id, user_id, role) values (d, y, 'admin');
  if (select main_admin_user_id from core.institution_account where id = a) is distinct from x then raise exception '0883: a later admin took over'; end if;

  -- a stranger
  perform set_config('request.jwt.claims', json_build_object('sub', z, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  if core.account_main_admin(a) or public.account_admin_handover('desk', d, z) ->> 'error' is null then raise exception '0883: stranger is main admin'; end if;

  -- X hands over to Y
  perform set_config('request.jwt.claims', json_build_object('sub', x, 'role', 'authenticated', 'aal', 'aal2', 'email', ex)::text, true);
  if not core.account_main_admin(a) then raise exception '0883: main admin not recognised'; end if;
  r := public.account_admins('desk', d);
  if not (r ->> 'me_main')::boolean or jsonb_array_length(r -> 'candidates') <> 2 then raise exception '0883: admin view wrong: %', r; end if;
  if public.account_admin_handover('desk', d, z) ->> 'error' is null then raise exception '0883: handed over to a non-admin'; end if;
  r := public.account_admin_handover('desk', d, y);
  if r ->> 'error' is not null then raise exception '0883: handover: %', r ->> 'error'; end if;
  if core.account_main_admin(a) then raise exception '0883: old main admin still main'; end if;

  -- Y makes X a co-admin (0992 replaced the backup admin): X approves again but cannot hand over
  insert into core.official_domain (account_id, domain) values (a, 'example.com') on conflict do nothing;
  perform set_config('request.jwt.claims', json_build_object('sub', y, 'role', 'authenticated', 'aal', 'aal2', 'email', ey)::text, true);
  r := public.account_co_admin_add('desk', d, ex);
  if r ->> 'error' is not null then raise exception '0883: co-admin: %', r ->> 'error'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', x, 'role', 'authenticated', 'aal', 'aal2', 'email', ex)::text, true);
  if not core.account_main_admin(a) then raise exception '0883: co-admin cannot approve'; end if;
  if public.account_admin_handover('desk', d, x) ->> 'error' is null then raise exception '0883: co-admin handed over'; end if;

  -- the console
  perform core.account_set_admins(a, ex, array[]::text[], 'console@example.com');
  if (select main_admin_user_id from core.institution_account where id = a) is distinct from x
     or exists (select 1 from core.account_co_admin where account_id = a) then raise exception '0883: console change not applied'; end if;
  select count(*) into n from core.account_admin_log where account_id = a;
  if n < 4 or not exists (select 1 from core.account_admin_log where account_id = a and by_email = 'console@example.com') then raise exception '0883: changes not logged (%)', n; end if;
  raise notice '0883: ok';
end $t$;
