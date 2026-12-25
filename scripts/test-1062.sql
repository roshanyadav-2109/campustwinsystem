-- Self-test for 1062 (email + PIN sign-in). Rolled back by the runner; raises on failure.

do $$
declare
  v_user uuid := gen_random_uuid();
  v_email text := 'selftest-1062-' || substr(v_user::text, 1, 8) || '@example.test';
  v_hash text := repeat('ab', 32);
  v_old_pw text := extensions.crypt('old password 123', extensions.gen_salt('bf', 4));
  v_r jsonb; v_token text; v_i int; v_bad text;
begin
  -- easy PINs are refused, ordinary ones pass
  foreach v_bad in array array['000000', '111111', '123456', '654321', '345678', '987654', '012345', '121212', '123123', '12345', '1234567', 'abcdef', '12 456'] loop
    assert core.pin_problem(v_bad) is not null, 'should be refused: ' || v_bad;
  end loop;
  assert core.pin_problem('480913') is null, 'an ordinary PIN';
  assert core.pin_problem('112358') is null, 'another ordinary PIN';

  insert into auth.users (id, email, encrypted_password, raw_app_meta_data) values (v_user, v_email, v_old_pw, '{"pw_set": true}');
  v_r := core.pin_state(v_user);
  assert not (v_r ->> 'has_pin')::boolean and (v_r ->> 'has_password')::boolean, 'an old password login is asked for a PIN';

  -- setting a PIN: an easy one raises; a good one replaces the password and marks the login
  begin
    perform core.pin_set(v_user, '111111');
    raise exception 'an easy PIN was accepted';
  exception when raise_exception then
    if sqlerrm = 'an easy PIN was accepted' then raise; end if;
  end;
  assert core.pin_set(v_user, '480913'), 'pin_set';
  assert (select encrypted_password <> v_old_pw from auth.users where id = v_user), 'the old password is replaced';
  assert (select raw_app_meta_data ->> 'pw_set' = 'false' and raw_app_meta_data ->> 'pin_set' = 'true' from auth.users where id = v_user), 'marks';
  assert (select pin_hash not like '%480913%' from core.sign_in_pin where user_id = v_user), 'never stored plainly';
  v_r := core.pin_state(v_user);
  assert (v_r ->> 'has_pin')::boolean and not (v_r ->> 'has_password')::boolean, 'state after a PIN';

  -- checking: right PIN (any case of email), wrong PIN, unknown email
  v_r := core.pin_check(upper(v_email), '480913');
  assert (v_r ->> 'ok')::boolean and (v_r ->> 'user')::uuid = v_user, 'right PIN';
  v_r := core.pin_check('nobody-1062@example.test', '480913');
  assert not (v_r ->> 'ok')::boolean and (v_r ->> 'wait')::int = 0, 'unknown email';
  -- 4 wrong tries: not locked; the 5th locks for 15 minutes, and then even the right PIN is refused
  for v_i in 1..4 loop
    v_r := core.pin_check(v_email, '999990');
    assert not (v_r ->> 'ok')::boolean and (v_r ->> 'wait')::int = 0, 'wrong try ' || v_i;
  end loop;
  v_r := core.pin_check(v_email, '999990');
  assert (v_r ->> 'wait')::int between 890 and 900, 'locked after 5: ' || v_r::text;
  v_r := core.pin_check(v_email, '480913');
  assert not (v_r ->> 'ok')::boolean and (v_r ->> 'wait')::int > 0, 'locked refuses the right PIN';
  -- once the lock has passed the right PIN works and clears the count
  update core.sign_in_pin set locked_until = now() - interval '1 second' where user_id = v_user;
  v_r := core.pin_check(v_email, '480913');
  assert (v_r ->> 'ok')::boolean, 'right PIN after the lock';
  assert (select fails = 0 from core.sign_in_pin where user_id = v_user), 'count cleared';
  -- a right PIN in between resets the count: 4 wrong, 1 right, 4 wrong is still not locked
  for v_i in 1..4 loop perform core.pin_check(v_email, '999990'); end loop;
  perform core.pin_check(v_email, '480913');
  for v_i in 1..4 loop v_r := core.pin_check(v_email, '999990'); end loop;
  assert (v_r ->> 'wait')::int = 0, 'count restarts after a right PIN';

  -- confirmed devices: trust, check, forgotten on sign-out (and not brought back by a later sign-in), and by the 2-step reset
  assert not core.pin_device_trusted(v_user, v_hash), 'unknown device';
  assert not core.pin_device_trust(v_user, 'not-a-hash', 'google'), 'bad hash refused';
  assert core.pin_device_trust(v_user, v_hash, 'google', 'UA', 'Chrome', 'Windows'), 'trust';
  assert core.pin_device_trusted(v_user, v_hash), 'trusted';
  assert not core.pin_device_trusted(v_user, repeat('cd', 32)), 'another device is not';
  perform core.device_revoke(v_user, (select id from core.device where user_id = v_user and device_key_hash = v_hash));
  assert not core.pin_device_trusted(v_user, v_hash), 'signed out = forgotten';
  update core.device set revoked_at = null where user_id = v_user and device_key_hash = v_hash;
  assert not core.pin_device_trusted(v_user, v_hash), 'a later sign-in does not bring it back';
  perform core.pin_device_trust(v_user, v_hash, 'microsoft');
  perform core.mfa_reset(v_user, null);
  assert not core.pin_device_trusted(v_user, v_hash), '2-step reset forgets devices';
  assert exists (select 1 from core.sign_in_pin where user_id = v_user), 'the 2-step reset keeps the PIN';

  -- the office's link: an easy PIN leaves it unused; a good one sets the PIN once
  v_token := core.pin_link_issue(v_user, null, null);
  assert core.pin_link_peek(v_token) = v_user, 'peek';
  begin
    perform core.pin_link_use(v_token, '222222');
    raise exception 'an easy PIN was accepted by the link';
  exception when raise_exception then
    if sqlerrm = 'an easy PIN was accepted by the link' then raise; end if;
  end;
  assert core.pin_link_peek(v_token) = v_user, 'a refused PIN keeps the link';
  insert into core.device (user_id, device_key_hash, pin_trusted_at, pin_trusted_via) values (v_user, 'test-1062-dev', now(), 'google');
  assert core.pin_link_use(v_token, '527604') = v_user, 'link sets the PIN';
  assert not exists (select 1 from core.device where user_id = v_user and pin_trusted_at is not null), 'a PIN reset kept a remembered device';
  assert core.pin_link_peek(v_token) is null and core.pin_link_use(v_token, '527604') is null, 'used once';
  assert (core.pin_check(v_email, '527604') ->> 'ok')::boolean, 'the new PIN works';
  assert not (core.pin_check(v_email, '480913') ->> 'ok')::boolean, 'the old PIN does not';
  -- a newer link cancels an older one
  v_token := core.pin_link_issue(v_user, null, null);
  perform core.pin_link_issue(v_user, null, null);
  assert core.pin_link_peek(v_token) is null, 'older link cancelled';

  -- nobody but the server may touch these
  assert not has_table_privilege('anon', 'core.sign_in_pin', 'select'), 'anon reads pins';
  assert not has_table_privilege('authenticated', 'core.sign_in_pin', 'select'), 'authenticated reads pins';
  assert not has_function_privilege('anon', 'core.pin_check(text, text)', 'execute'), 'anon runs pin_check';
  assert not has_function_privilege('authenticated', 'core.pin_set(uuid, text)', 'execute'), 'authenticated runs pin_set';
  assert not has_function_privilege('authenticated', 'core.pin_link_use(text, text)', 'execute'), 'authenticated runs pin_link_use';
  assert (select relrowsecurity from pg_class where oid = 'core.sign_in_pin'::regclass), 'row security on';
  assert not has_function_privilege('anon', 'core.pin_known(text)', 'execute') and not has_function_privilege('authenticated', 'core.pin_known(text)', 'execute'), 'pin_known open';
  assert not core.pin_known('nobody-1062@example.com'), 'unknown email has a PIN';
end $$;

-- someone who also works in another Eternity product keeps their password there
do $$
declare v_u uuid := gen_random_uuid(); v_org uuid; v_m uuid; v_pw text := extensions.crypt('Old-Pass-1062', extensions.gen_salt('bf', 4));
begin
  insert into auth.users (id, email, encrypted_password, raw_app_meta_data) values (v_u, 'pin-1062-hr@example.com', v_pw, '{"pw_set": true}');
  select id into v_org from core.organisation limit 1;
  if v_org is null then return; end if;
  insert into core.membership (org_id, user_id) values (v_org, v_u) returning id into v_m;
  insert into core.product_access (membership_id, product_code) values (v_m, 'hr');
  assert core.pin_set(v_u, '480913'), 'pin_set for an HR user';
  assert (select encrypted_password from auth.users where id = v_u) = v_pw, 'an HR user lost their password';
  assert not (core.pin_state(v_u) ->> 'has_password')::boolean, 'CampusTwin still offers the old password';
end $$;
