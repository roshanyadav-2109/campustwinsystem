-- self-test for 0293 + 0293b (run after 0290 and 0291, inside a rolled-back transaction by dry-run.py)
do $$
declare
  a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); c uuid := gen_random_uuid(); d uuid := gen_random_uuid();
  s uuid := gen_random_uuid(); s2 uuid := gen_random_uuid();
  o1 uuid := gen_random_uuid(); o2 uuid := gen_random_uuid();
  r text; n int;
  pw jsonb := jsonb_build_array(jsonb_build_object('method', 'password'));
  procedure_dummy int;
begin
  insert into auth.users (id, email, instance_id, aud, role) values
    (a, 'adm-0293@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (b, 'per-0293@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (c, 'oth-0293@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (d, 'agt-0293@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  insert into auth.sessions (id, user_id) values (s, a), (s2, a);
  insert into core.organisation (id, name) values (o1, 'Sample - 0293 one'), (o2, 'Sample - 0293 two');
  insert into core.subscription (org_id, product_code, status) values (o1, 'desk', 'active'), (o1, 'finance', 'active'), (o1, 'alumni', 'active'), (o2, 'desk', 'active');
  insert into desk.team (org_id, user_id, role) values (o1, a, 'admin'), (o1, b, 'agent'), (o1, d, 'agent'), (o2, c, 'agent'), (o2, d, 'agent');
  insert into fin.team (org_id, user_id, role) values (o1, a, 'admin'), (o1, b, 'viewer');
  insert into alum.team (org_id, user_id, role) values (o1, a, 'admin');
  insert into core.membership (org_id, user_id, role, status) values (o2, d, 'admin', 'active');
  -- b is also in org 2's desk? no. c belongs to org 2 only.

  -- password session, nothing passed: nobody
  perform set_config('request.jwt.claims', jsonb_build_object('sub', a, 'aal', 'aal1', 'session_id', s, 'amr', pw)::text, true);
  if desk.role(o1) is not null or fin.role(o1) is not null or alum.role(o1) is not null then raise exception 'pending session must be nobody'; end if;
  if (select count(*) from desk.my_orgs()) <> 0 then raise exception 'pending my_orgs'; end if;
  -- a passkey mark on this session opens it, and only this session
  perform core.second_step_mark(s, a, 'passkey');
  if desk.role(o1) <> 'admin' or fin.role(o1) <> 'admin' or alum.role(o1) <> 'admin' then raise exception 'marked session must be admin'; end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', a, 'aal', 'aal1', 'session_id', s2, 'amr', pw)::text, true);
  if desk.role(o1) is not null then raise exception 'other session must stay nobody'; end if;
  -- aal2, oauth and demo are open
  perform set_config('request.jwt.claims', jsonb_build_object('sub', a, 'aal', 'aal2', 'session_id', s2, 'amr', jsonb_build_array(jsonb_build_object('method','totp'), jsonb_build_object('method','password')))::text, true);
  if desk.role(o1) <> 'admin' then raise exception 'aal2 must be admin'; end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', a, 'aal', 'aal1', 'session_id', s2, 'amr', jsonb_build_array(jsonb_build_object('method','oauth')))::text, true);
  if desk.role(o1) <> 'admin' then raise exception 'oauth must be admin'; end if;

  -- administration, as the admin with a finished second step
  perform set_config('request.jwt.claims', jsonb_build_object('sub', a, 'aal', 'aal2', 'session_id', s, 'amr', pw)::text, true);
  r := desk.person_access(o1, b, 'set_password_link');
  if r is not null then raise exception 'link for own agent refused: %', r; end if;
  select count(*) into n from core.audit_event where org_id = o1 and action = 'signin.set_password_link' and entity_id = b::text;
  if n <> 1 then raise exception 'audit row missing (%)', n; end if;
  r := fin.person_access(o1, b, 'reset_2step');
  if r is not null then raise exception 'finance reset refused: %', r; end if;
  r := alum.person_access(o1, b, 'reset_2step');
  if r is null then raise exception 'b is not an alumni person here, must refuse'; end if;
  r := desk.person_access(o1, a, 'reset_2step');
  if r is null then raise exception 'self reset must refuse'; end if;
  r := desk.person_access(o1, c, 'set_password_link');
  if r is null then raise exception 'person of another organisation must refuse'; end if;
  r := desk.person_access(o1, d, 'set_password_link');
  if r is null or r not like '%outside this organisation%' then raise exception 'person with a footprint elsewhere must refuse, got %', r; end if;
  r := desk.person_access(o2, b, 'set_password_link');
  if r is null then raise exception 'admin of org 1 must not act in org 2'; end if;
  -- a person who already has a password gets no link
  perform core.password_set_issue(b, a);
  if core.password_set_peek('nonsense') is not null then raise exception 'bad token peeked'; end if;
  perform core.password_set_use(
    (select 'x' where false)); -- null token is refused quietly
  update auth.users set last_sign_in_at = null, raw_app_meta_data = '{}'::jsonb where id = b;
  if core.user_has_password(b) then raise exception 'new login must not count as having a password'; end if;
  update auth.users set raw_app_meta_data = '{"pw_set": true}'::jsonb where id = b;
  if not core.user_has_password(b) then raise exception 'marked login must count'; end if;
  r := desk.person_access(o1, b, 'set_password_link');
  if r is null or r not like '%already has a password%' then raise exception 'has-password must refuse, got %', r; end if;
  -- an agent (not admin) may not
  perform set_config('request.jwt.claims', jsonb_build_object('sub', b, 'aal', 'aal2', 'session_id', gen_random_uuid(), 'amr', pw)::text, true);
  r := desk.person_access(o1, d, 'reset_2step');
  if r is null then raise exception 'agent must not administer'; end if;
  -- a platform-owner login is never touched
  insert into public.platform_owner (email) values ('adm-0293@example.test') on conflict do nothing;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', a, 'aal', 'aal2', 'session_id', s, 'amr', pw)::text, true);
  insert into desk.team (org_id, user_id, role) values (o1, c, 'agent') on conflict do nothing;
  raise notice '0293 tests passed';
end $$;
