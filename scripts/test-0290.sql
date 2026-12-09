-- self-test for 0290 + 0291 (run inside a rolled-back transaction by dry-run.py)
do $$
declare
  u uuid := gen_random_uuid(); s uuid := gen_random_uuid(); s2 uuid := gen_random_uuid();
  codes text[]; ok boolean; t text; n int; r jsonb;
  procedure_dummy int;
begin
  insert into auth.users (id, email, instance_id, aud, role) values (u, 'test-0290@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  insert into auth.sessions (id, user_id) values (s, u), (s2, u);

  -- gate logic
  perform set_config('request.jwt.claims', jsonb_build_object('sub', u, 'aal', 'aal1', 'session_id', s, 'amr', jsonb_build_array(jsonb_build_object('method','password')))::text, true);
  if not app.second_step_pending() then raise exception 'password aal1 must be pending'; end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', u, 'aal', 'aal1', 'session_id', s, 'amr', jsonb_build_array(jsonb_build_object('method','oauth')))::text, true);
  if app.second_step_pending() then raise exception 'oauth must not be pending'; end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', u, 'aal', 'aal2', 'session_id', s, 'amr', jsonb_build_array(jsonb_build_object('method','totp'), jsonb_build_object('method','password')))::text, true);
  if app.second_step_pending() then raise exception 'aal2 must not be pending'; end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', u, 'aal', 'aal1', 'session_id', s, 'app_metadata', jsonb_build_object('demo', true), 'amr', jsonb_build_array(jsonb_build_object('method','password')))::text, true);
  -- 0869: the old demo mark no longer skips the second step
  if not app.second_step_pending() then raise exception 'demo mark must be pending too (0869)'; end if;

  -- passkey mark unlocks only that session
  perform set_config('request.jwt.claims', jsonb_build_object('sub', u, 'aal', 'aal1', 'session_id', s, 'amr', jsonb_build_array(jsonb_build_object('method','password')))::text, true);
  if not core.second_step_mark(s, u, 'passkey') then raise exception 'mark failed'; end if;
  if app.second_step_pending() then raise exception 'marked session must not be pending'; end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', u, 'aal', 'aal1', 'session_id', s2, 'amr', jsonb_build_array(jsonb_build_object('method','password')))::text, true);
  if not app.second_step_pending() then raise exception 'other session must stay pending'; end if;
  if core.second_step_mark(gen_random_uuid(), u, 'passkey') then raise exception 'mark for unknown session must fail'; end if;

  -- backup codes: need a done session
  begin perform core.mfa_backup_issue(); raise exception 'issue allowed while pending'; exception when others then if sqlerrm = 'issue allowed while pending' then raise; end if; end;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', u, 'aal', 'aal1', 'session_id', s, 'amr', jsonb_build_array(jsonb_build_object('method','password')))::text, true);
  codes := core.mfa_backup_issue();
  if array_length(codes, 1) <> 10 or codes[1] !~ '^[A-Z2-9]{5}-[A-Z2-9]{5}$' then raise exception 'bad codes %', codes; end if;
  if core.mfa_backup_left() <> 10 then raise exception 'left <> 10'; end if;
  insert into core.passkey (user_id, credential_id, public_key) values (u, 'cred1', 'pk1');
  r := core.second_step_methods(u);
  if (r->>'passkeys')::int <> 1 or (r->>'codes')::int <> 10 then raise exception 'methods %', r; end if;
  -- wrong code, then right code (lower case, no dash) removes second steps but keeps this session
  if core.mfa_backup_use('AAAAA-AAAAA') then raise exception 'wrong code accepted'; end if;
  if not core.mfa_backup_use(lower(replace(codes[3], '-', ''))) then raise exception 'right code refused'; end if;
  r := core.second_step_methods(u);
  if (r->>'passkeys')::int <> 0 or (r->>'codes')::int <> 0 then raise exception 'not reset %', r; end if;
  if not exists (select 1 from auth.sessions where id = s) or exists (select 1 from auth.sessions where id = s2) then raise exception 'sessions wrong after backup use'; end if;
  if app.second_step_pending() is not true then raise exception 'after reset the session must be pending again'; end if;

  -- throttle: 5 wrong codes lock
  perform core.auth_throttle_clear('bk:' || u);
  for i in 1..5 loop perform core.auth_throttle_fail('bk:' || u); end loop;
  if core.auth_throttle_check('bk:' || u) < 800 then raise exception 'not locked'; end if;
  perform core.auth_throttle_clear('bk:' || u);
  if core.auth_throttle_check('bk:' || u) <> 0 then raise exception 'not cleared'; end if;

  -- password set link: only while there is no password; single use
  t := core.password_set_issue(u, null, null);
  if core.password_set_peek(t) <> u then raise exception 'peek'; end if;
  if core.password_set_peek(t || 'x') is not null then raise exception 'peek bad token'; end if;
  if core.password_set_use(t) <> u then raise exception 'use'; end if;
  if core.password_set_use(t) is not null then raise exception 'second use must fail'; end if;
  update auth.users set raw_app_meta_data = raw_app_meta_data - 'pw_set' where id = u;  -- using a link marks the password as set (0292); undo it for the next step
  t := core.password_set_issue(u, null, null);
  update auth.users set encrypted_password = '$2a$10$abcdefghijklmnopqrstuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuu' where id = u;
  if core.password_set_peek(t) is null then raise exception 'a random hash alone must not count as a password'; end if;
  update auth.users set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"pw_set": true}' where id = u;
  if core.password_set_peek(t) is not null then raise exception 'link must die once a password exists'; end if;
  begin perform core.password_set_issue(u, null, null); raise exception 'issue for a person with a password'; exception when others then if sqlerrm = 'issue for a person with a password' then raise; end if; end;
end $$;
