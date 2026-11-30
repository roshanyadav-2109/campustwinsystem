-- self-test for 0298 (run inside a rolled-back transaction)
do $$
declare
  u uuid := gen_random_uuid(); u2 uuid := gen_random_uuid(); s1 uuid := gen_random_uuid(); s2 uuid := gen_random_uuid(); s3 uuid := gen_random_uuid();
  k1 text := repeat('a', 64); k2 text := repeat('b', 64);
  r jsonb; l jsonb; n int; d1 uuid; d2 uuid; nm text;
begin
  insert into auth.users (id, email, instance_id, aud, role) values (u, 'test-0298@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
                                                                   (u2, 'test-0298b@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  insert into auth.sessions (id, user_id) values (s1, u), (s2, u), (s3, u2);

  r := core.device_register(u, k1, s1, '203.0.113.5', 'Mozilla/5.0 test', 'Chrome', 'Windows', 'Delhi', 'DL');
  if not (r ->> 'is_new')::boolean or r ->> 'name' is not null or (r ->> 'prompted')::boolean then raise exception 'first sign-in must be new and unnamed: %', r; end if;
  d1 := (r ->> 'device_id')::uuid;
  r := core.device_register(u, k1, s1, '203.0.113.6', null, null, null, null, null);
  if (r ->> 'is_new')::boolean then raise exception 'same device must not be new'; end if;
  if (select count(*) from core.device_signin where device_id = d1) <> 1 then raise exception 'same session must log one sign-in'; end if;
  r := core.device_register(u, k2, s2, '198.51.100.7', 'ua2', 'Firefox', 'Mac', null, null);
  d2 := (r ->> 'device_id')::uuid;
  if d1 = d2 then raise exception 'two keys, two devices'; end if;
  -- a session of another person is never linked
  r := core.device_register(u, k2, s3, '198.51.100.7', 'ua2', null, null, null, null);
  if exists (select 1 from core.device_session where session_id = s3) then raise exception 'foreign session linked'; end if;

  if not core.device_rename(u, d1, '  Registrar desk ') then raise exception 'rename failed'; end if;
  if core.device_rename(u2, d1, 'Hijack') then raise exception 'rename of another person''s device'; end if;
  if core.device_rename(u, d1, '') then raise exception 'empty name accepted'; end if;
  if core.device_name(u, k1) <> 'Registrar desk' then raise exception 'name not trimmed/saved'; end if;
  l := core.device_list(u, k1);
  if jsonb_array_length(l) <> 2 then raise exception 'two devices expected: %', l; end if;
  if not exists (select 1 from jsonb_array_elements(l) e where (e ->> 'this')::boolean and e ->> 'name' = 'Registrar desk') then raise exception 'this-device marker'; end if;
  if jsonb_array_length(core.device_list(u2, null)) <> 0 then raise exception 'lists must be per person'; end if;

  -- the access log takes the device from the request header
  perform set_config('request.headers', jsonb_build_object('x-campustwin-device', k1)::text, true);
  perform core.device_skip(u, k2);
  if not (select prompted from core.device where id = d2) then raise exception 'skip not saved'; end if;

  -- revoke: only that device's sessions die
  if core.device_revoke(u2, d2) <> 0 then raise exception 'revoked another person''s device'; end if;
  if core.device_revoke(u, d2) <> 1 then raise exception 'revoke must delete the device session'; end if;
  if exists (select 1 from auth.sessions where id = s2) or not exists (select 1 from auth.sessions where id = s1) then raise exception 'wrong sessions deleted'; end if;
  r := core.device_register(u, k2, null, null, null, null, null, null, null);
  if (select revoked_at from core.device where id = d2) is not null then raise exception 'signing in again must clear revoked_at'; end if;
  insert into auth.sessions (id, user_id) values (s2, u);
  perform core.device_register(u, k2, s2, null, null, null, null, null, null);
  if core.device_revoke_others(u, k1) <> 1 then raise exception 'revoke others must keep this device'; end if;
  if not exists (select 1 from auth.sessions where id = s1) then raise exception 'this device signed out'; end if;

  -- purge: history older than 90 days; old unused devices
  update core.device_signin set at = now() - interval '91 days' where device_id = d1;
  update core.device set last_seen = now() - interval '200 days' where id = d2;
  delete from core.device_session where device_id = d2;
  n := core.device_purge();
  if n < 2 then raise exception 'purge removed %', n; end if;
  if exists (select 1 from core.device where id = d2) then raise exception 'old device kept'; end if;

  -- close the grants: nobody but the service role runs these
  if has_function_privilege('authenticated', 'core.device_revoke(uuid, uuid)', 'execute') or has_function_privilege('anon', 'core.device_list(uuid, text)', 'execute') then raise exception 'device functions must be service-only'; end if;
  if has_table_privilege('authenticated', 'core.device', 'select') then raise exception 'authenticated must have no table grant'; end if;
  -- trigger: a sign-in row carries the given device
  perform public.access_log_sign_in(null, null, 'x@example.test', false, 'self-test', '203.0.113.9', 'ua', 'IN', 'Fingerprint', null, 'Registrar desk');
  raise notice 'device self-test OK';
end $$;
