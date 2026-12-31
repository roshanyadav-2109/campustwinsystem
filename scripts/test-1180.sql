-- Self-test for 1180 (sign in with Zoho). Rolled back.
begin;
do $$
declare u uuid := gen_random_uuid(); w uuid := gen_random_uuid(); s uuid := gen_random_uuid(); old uuid := gen_random_uuid(); pw uuid := gen_random_uuid(); m text; sid bigint;
begin
  insert into auth.users (id, email, aud, role) values (u, 'one@qa1180.example.org', 'authenticated', 'authenticated'), (w, 'two@qa1180.example.org', 'authenticated', 'authenticated');
  insert into auth.sessions (id, user_id, created_at, updated_at) values (s, u, now(), now()), (old, u, now() - interval '5 minutes', now()), (pw, u, now(), now());
  insert into auth.mfa_amr_claims (id, session_id, created_at, updated_at, authentication_method) values
    (gen_random_uuid(), s, now(), now(), 'otp'), (gen_random_uuid(), old, now(), now(), 'otp'), (gen_random_uuid(), pw, now(), now(), 'password');
  if core.provider_session_mark(s, w, 'zoho') then raise exception 'FAIL: another person''s session was marked'; end if;
  if core.provider_session_mark(s, u, 'other') then raise exception 'FAIL: an unknown provider was accepted'; end if;
  if core.provider_session_mark(old, u, 'zoho') then raise exception 'FAIL: an old session was marked'; end if;
  if core.provider_session_mark(pw, u, 'zoho') then raise exception 'FAIL: a password session was marked'; end if;
  if not core.provider_session_mark(s, u, 'zoho') then raise exception 'FAIL: the right session was not marked'; end if;
  select authentication_method into m from auth.mfa_amr_claims where session_id = s;
  if m <> 'oauth' then raise exception 'FAIL: marked as %', m; end if;
  if has_function_privilege('anon', 'core.provider_session_mark(uuid,uuid,text)', 'execute') or has_function_privilege('authenticated', 'core.provider_session_mark(uuid,uuid,text)', 'execute') then raise exception 'FAIL: open to people'; end if;
  select id into sid from public.school limit 1;
  update public.school set sign_in_methods = array['google', 'zoho'] where id = sid;
  begin update public.school set sign_in_methods = array['yahoo'] where id = sid; raise exception 'FAIL: an unknown way was saved'; exception when check_violation then null; end;
  if exists (select 1 from public.school where 'zoho' = any (sign_in_methods) and id <> sid) then raise notice 'note: Zoho already on somewhere'; end if;
  raise notice 'checked: Zoho sign-in';
end $$;
rollback;
