-- Self-test for 0388. python scripts/dry-run.py supabase/migrations/0388_passkey_challenge_single_use.sql scripts/test-0388.sql
do $$ begin
  perform core.passkey_challenge_issue('chal-88-a');
  if core.passkey_challenge_use('never-issued') then raise exception 'FAIL 1 unknown challenge accepted'; end if;
  if not core.passkey_challenge_use('chal-88-a') then raise exception 'FAIL 2 issued challenge refused'; end if;
  if core.passkey_challenge_use('chal-88-a') then raise exception 'FAIL 3 challenge used twice'; end if;
  perform core.passkey_challenge_issue('chal-88-b');
  update core.passkey_challenge set expires_at = now() - interval '1 minute' where hash = encode(sha256(convert_to('chal-88-b', 'utf8')), 'hex');
  if core.passkey_challenge_use('chal-88-b') then raise exception 'FAIL 4 expired challenge accepted'; end if;
  if has_function_privilege('authenticated', 'core.passkey_challenge_use(text)', 'execute') then raise exception 'FAIL 5 callable by users'; end if;
  raise notice 'test-0388 OK';
end $$;
