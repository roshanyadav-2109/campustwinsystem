-- Eternity Placement, gap-filler G (2 of 5): sign-in fixes from review 1. Needs 0400-0418, 0383. Idempotent.
--   C1  A login whose password is set through a Placement set-password link (student claim, recruiter invitation, team member) is
--       NOT email-proven: plc.pw_link_prepare marks it pw_signup=true, email_proven=false (core.login_unproven) before the link is
--       issued, so no email-based link anywhere (core.login_for_email, alum/hr links, CampusTwin, every grant_role) resolves to it.
--       The link is bound to the one organisation whose code / invitation / team it came from (plc.pw_link_bind); only there do
--       plc.claim_my_record, plc.recruiter_invite_accept, plc.grant_role and plc.person_access accept that login. Refused when the
--       email is on a record of another organisation or another product, when the login has a provider identity or a password,
--       or (claim / invitation) when the gate did not make the login. A later Google / Microsoft sign-in with the email proves it
--       (0383 core.identity_proves_email also removes the password and second step, so a squatter loses it).
--   H3  plc.signup_begin: one start per email every 2 minutes, the global cap raised from 300 to 3000 an hour (the app also
--       throttles per address); the passwordless login the app makes for the provider sign-in is marked plc_signup_start and removed
--       by plc.signup_cleanup (hourly) when nobody signed in to it within an hour.
--   M5  plc.has_role: an organisation 'admin' membership is TPO head only with Placement product access (owners unchanged).
--   L8  Five wrong claim codes lock the code for one hour only (plc.claim_code.attempt_at), not until the office reissues it.
--   L10 plc.my_student requires a live Placement subscription (as has_role and my_recruiter do).
--   L13 One login is either office, student or recruiter in an institution: grant_role refuses students and recruiters of the
--       institution; recruiter_invite_accept refuses office role holders (it already refused students).
begin;

-- ============================================================ C1 binding
create table if not exists plc.pw_link_bind (
  user_id    uuid not null references auth.users (id) on delete cascade,
  org_id     uuid not null references core.organisation (id) on delete cascade,
  kind       text not null check (kind in ('claim', 'invite', 'team')),
  created_at timestamptz not null default now(),
  primary key (user_id, org_id)
);
alter table plc.pw_link_bind enable row level security;
revoke all on plc.pw_link_bind from public, anon, authenticated;
grant all on plc.pw_link_bind to service_role;
select plc.audit_attach('plc.pw_link_bind');

-- the email or the login is on a record outside this organisation (other institutions' placement records, other products)
create or replace function plc._g_email_elsewhere(p_email text, p_org uuid, p_user uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare e text := lower(btrim(coalesce(p_email, '')));
begin
  return exists (select 1 from plc.student s where lower(s.email) = e and s.org_id <> p_org)
      or exists (select 1 from plc.recruiter_invite i where i.email = e and i.org_id <> p_org and i.status = 'pending' and i.expires_at > now())
      or exists (select 1 from public.staff where lower(email) = e)
      or exists (select 1 from public.student where lower(email) = e)
      or exists (select 1 from public.guardian where lower(email) = e)
      or exists (select 1 from hr.employee where lower(email) = e)
      or exists (select 1 from alum.member where lower(email) = e)
      or exists (select 1 from desk.committee_member where lower(email) = e)
      or exists (select 1 from public.platform_owner where lower(email) = e)
      or exists (select 1 from public.support_officer where lower(email) = e)
      or (p_user is not null and (
            exists (select 1 from core.membership m where m.user_id = p_user and m.org_id <> p_org)
         or exists (select 1 from plc.role_grant g where g.user_id = p_user and g.org_id <> p_org)
         or exists (select 1 from plc.pw_link_bind b where b.user_id = p_user and b.org_id <> p_org)
         or exists (select 1 from hr.team t where t.user_id = p_user) or exists (select 1 from fin.role_grant g where g.user_id = p_user)
         or exists (select 1 from desk.role_grant g where g.user_id = p_user) or exists (select 1 from alum.role_grant g where g.user_id = p_user)
         or exists (select 1 from public.person_membership p where p.user_id = p_user)));
end $$;
revoke all on function plc._g_email_elsewhere(text, uuid, uuid) from public, anon, authenticated;

-- Before a set-password link is issued (service role only). Returns {"user_id"} or {"error": code}.
create or replace function plc.pw_link_prepare(p_org uuid, p_email text, p_kind text, p_user uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u auth.users; e text; v_member uuid;
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'Not allowed' using errcode = '42501'; end if;
  if p_kind not in ('claim', 'invite', 'team') then return jsonb_build_object('error', 'kind'); end if;
  if p_user is not null then select * into u from auth.users where id = p_user;
  else select * into u from auth.users where lower(email) = lower(btrim(coalesce(p_email, ''))) limit 1; end if;
  if u.id is null then return jsonb_build_object('error', 'no_login'); end if;
  e := lower(u.email);
  if coalesce(u.encrypted_password, '') <> '' then return jsonb_build_object('error', 'has_password'); end if;
  if exists (select 1 from auth.identities i where i.user_id = u.id and i.provider <> 'email') then return jsonb_build_object('error', 'provider'); end if;
  if lower(u.email) like '%-demo.example.test' or u.raw_app_meta_data ->> 'demo' = 'true' then return jsonb_build_object('error', 'demo'); end if;
  if plc._g_email_elsewhere(e, p_org, u.id) then return jsonb_build_object('error', 'elsewhere'); end if;
  if p_kind = 'claim' then
    if coalesce(u.raw_app_meta_data ->> 'plc_gate', '') <> 'true' and not exists (select 1 from plc.pw_link_bind b where b.user_id = u.id and b.org_id = p_org) then
      return jsonb_build_object('error', 'not_gate'); end if;
    if not exists (select 1 from plc.student s where s.org_id = p_org and lower(s.email) = e and (s.user_id is null or s.user_id = u.id)) then
      return jsonb_build_object('error', 'no_record'); end if;
  elsif p_kind = 'invite' then
    if coalesce(u.raw_app_meta_data ->> 'plc_gate', '') <> 'true' and not exists (select 1 from plc.pw_link_bind b where b.user_id = u.id and b.org_id = p_org) then
      return jsonb_build_object('error', 'not_gate'); end if;
    if not exists (select 1 from plc.recruiter_invite i where i.org_id = p_org and i.email = e and i.status = 'pending' and i.expires_at > now()) then
      return jsonb_build_object('error', 'no_record'); end if;
  else
    if not exists (select 1 from plc.role_grant g where g.org_id = p_org and g.user_id = u.id)
       and not exists (select 1 from core.membership m where m.org_id = p_org and m.user_id = u.id and m.status = 'active' and m.role in ('owner', 'admin')) then
      return jsonb_build_object('error', 'no_record'); end if;
  end if;
  update auth.users set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"pw_signup": true, "email_proven": false}'::jsonb where id = u.id;
  insert into plc.pw_link_bind (user_id, org_id, kind) values (u.id, p_org, p_kind) on conflict (user_id, org_id) do nothing;
  -- a no-rights member of this institution so the sign-in admits it (plc._ensure_member skips unproven logins on purpose)
  insert into core.membership (org_id, user_id, role, status) values (p_org, u.id, 'member', 'active') on conflict (org_id, user_id) do nothing;
  select m.id into v_member from core.membership m where m.org_id = p_org and m.user_id = u.id;
  update core.membership set status = 'active' where id = v_member and status = 'invited';
  insert into core.product_access (membership_id, product_code) values (v_member, 'placement') on conflict do nothing;
  return jsonb_build_object('user_id', u.id);
end $$;
revoke all on function plc.pw_link_prepare(uuid, text, text, uuid) from public, anon, authenticated;
grant execute on function plc.pw_link_prepare(uuid, text, text, uuid) to service_role;

-- logins the gate made earlier and that already set a password through a Placement link (none on LIVE at writing; kept for safety)
update auth.users u set raw_app_meta_data = u.raw_app_meta_data || '{"pw_signup": true, "email_proven": false}'::jsonb
 where u.raw_app_meta_data ->> 'plc_gate' = 'true' and u.raw_app_meta_data ->> 'pw_set' = 'true' and not core.login_unproven(u.raw_app_meta_data)
   and not exists (select 1 from auth.identities i where i.user_id = u.id and i.provider <> 'email');
insert into plc.pw_link_bind (user_id, org_id, kind)
select s.user_id, s.org_id, 'claim' from plc.student s join auth.users u on u.id = s.user_id
 where u.raw_app_meta_data ->> 'plc_gate' = 'true' and core.login_unproven(u.raw_app_meta_data)
on conflict do nothing;
insert into plc.pw_link_bind (user_id, org_id, kind)
select r.user_id, r.org_id, 'invite' from plc.recruiter_user r join auth.users u on u.id = r.user_id
 where u.raw_app_meta_data ->> 'plc_gate' = 'true' and core.login_unproven(u.raw_app_meta_data)
on conflict do nothing;

-- ============================================================ L8: claim code lock lasts one hour
alter table plc.claim_code add column if not exists attempt_at timestamptz;

-- LIVE text of plc.claim_gate (0400b) + the one-hour lock
create or replace function plc.claim_gate(p_email text, p_roll text, p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare e text := lower(btrim(coalesce(p_email, ''))); v_code text := upper(btrim(coalesce(p_code, ''))); r record; v_org uuid; st jsonb;
begin
  if to_regclass('plc.claim_code') is null or e = '' or v_code = '' then return jsonb_build_object('ok', false); end if;
  for r in execute
    'select s.org_id, c.id cid, c.code_hash from plc.student s
       join plc.claim_code c on c.student_id = s.id and c.used_at is null and c.expires_at > now()
                            and (c.attempts < 5 or c.attempt_at is null or c.attempt_at < now() - interval ''1 hour'')
      where lower(s.email) = $1 and lower(btrim(s.roll_number)) = lower(btrim($2)) and s.user_id is null
        and exists (select 1 from core.subscription x where x.org_id = s.org_id and x.product_code = ''placement'' and x.status in (''trial'', ''active'', ''past_due''))
      for update of c' using e, coalesce(p_roll, '') loop
    if r.code_hash = encode(sha256(convert_to(r.org_id::text || ':' || v_code, 'UTF8')), 'hex') then v_org := r.org_id; exit; end if;
    execute 'update plc.claim_code set attempts = case when attempt_at is null or attempt_at < now() - interval ''1 hour'' then 1 else attempts + 1 end,
               attempt_at = now() where id = $1' using r.cid;
  end loop;
  if v_org is null then return jsonb_build_object('ok', false); end if;
  st := plc._login_state(e);
  if st ->> 'state' = 'proven' then perform plc._ensure_member(v_org, (st ->> 'user_id')::uuid); end if;
  return jsonb_build_object('ok', true, 'org_id', v_org, 'email', e) || st;
end $$;

-- LIVE text of plc.claim_my_record (0402) + C1 binding + one-hour lock
create or replace function plc.claim_my_record(p_roll text, p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u auth.users; r record; v_code text := upper(btrim(coalesce(p_code, ''))); v_hit uuid; v_unproven boolean;
begin
  if auth.uid() is null or app.second_step_pending() then return jsonb_build_object('ok', false); end if;
  select * into u from auth.users where id = auth.uid();
  if (select count(*) from plc.claim_attempt a where a.user_id = u.id and a.at > now() - interval '1 hour') >= 5
     or (select count(*) from plc.claim_attempt a where a.user_id = u.id and a.at > now() - interval '1 day') >= 20 then
    raise exception 'Too many attempts. Try again later.';
  end if;
  v_unproven := core.login_unproven(u.raw_app_meta_data);
  -- an unproven login is accepted only where its set-password link was issued (C1)
  if u.email is null or u.email_confirmed_at is null
     or (v_unproven and not exists (select 1 from plc.pw_link_bind b where b.user_id = u.id and b.kind = 'claim')) then
    insert into plc.claim_attempt (user_id, ok) values (u.id, false);
    return jsonb_build_object('ok', false, 'unproven', true);
  end if;
  for r in select s.id, s.org_id, c.id cid, c.code_hash, c.attempts from plc.student s
           join plc.claim_code c on c.student_id = s.id and c.used_at is null and c.expires_at > now()
                                and (c.attempts < 5 or c.attempt_at is null or c.attempt_at < now() - interval '1 hour')
           where lower(s.email) = lower(u.email) and lower(btrim(s.roll_number)) = lower(btrim(coalesce(p_roll, ''))) and s.user_id is null
             and (not v_unproven or exists (select 1 from plc.pw_link_bind b where b.user_id = u.id and b.org_id = s.org_id))
           for update of s, c loop
    if r.code_hash = encode(sha256(convert_to(r.org_id::text || ':' || v_code, 'UTF8')), 'hex') then
      if exists (select 1 from plc.student x where x.org_id = r.org_id and x.user_id = u.id) then continue; end if;
      update plc.student set user_id = u.id, linked_at = now() where id = r.id;
      update plc.claim_code set used_at = now() where id = r.cid;
      v_hit := r.org_id;
      exit;
    else
      update plc.claim_code set attempts = case when attempt_at is null or attempt_at < now() - interval '1 hour' then 1 else attempts + 1 end,
             attempt_at = now() where id = r.cid;
    end if;
  end loop;
  insert into plc.claim_attempt (org_id, user_id, ok) values (v_hit, u.id, v_hit is not null);
  if v_hit is null then return jsonb_build_object('ok', false); end if;
  return jsonb_build_object('ok', true, 'org_id', v_hit);
end $$;

-- LIVE text of plc.recruiter_invite_accept (0410) + C1 binding + L13
create or replace function plc.recruiter_invite_accept(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare i plc.recruiter_invite; u record; v_id bigint; v_org_name text;
begin
  if auth.uid() is null or app.second_step_pending() then raise exception 'Sign in first' using errcode = '42501'; end if;
  if (select count(*) from plc.recruiter_accept_try t where t.user_id = auth.uid() and not t.ok and t.at > now() - interval '1 hour') >= 10 then
    raise exception 'Too many tries; wait an hour'; end if;
  select * into i from plc.recruiter_invite where token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'utf8')), 'hex') for update;
  select x.id, lower(x.email) email, x.raw_app_meta_data meta, coalesce(nullif(x.raw_user_meta_data ->> 'full_name', ''), x.email) nm into u from auth.users x where x.id = auth.uid();
  if i.id is null or i.status <> 'pending' or i.expires_at <= now() or u.email is distinct from i.email
     or (core.login_unproven(coalesce(u.meta, '{}'::jsonb)) and not exists (select 1 from plc.pw_link_bind b where b.user_id = u.id and b.org_id = i.org_id and b.kind = 'invite')) then
    -- a refusal is RETURNED (not raised) so the try is kept for the throttle
    insert into plc.recruiter_accept_try (user_id) values (auth.uid());
    if i.id is not null and i.status = 'pending' and i.expires_at > now() and u.email = i.email then
      return jsonb_build_object('error', 'Your email is not proven yet: sign in with Google or Microsoft using ' || i.email || ', then open the link again'); end if;
    return jsonb_build_object('error', 'This invitation is not valid for this login (it may be used, expired or for another email)');
  end if;
  if exists (select 1 from plc.company c where c.id = i.company_id and c.status = 'blacklisted') then raise exception 'This invitation is no longer valid'; end if;
  if exists (select 1 from plc.recruiter_user r where r.org_id = i.org_id and r.user_id = auth.uid() and r.company_id <> i.company_id and r.active) then
    raise exception 'This login is already a recruiter for another company here; use a different login'; end if;
  if exists (select 1 from plc.student s where s.org_id = i.org_id and s.user_id = auth.uid()) then raise exception 'A student login cannot be a recruiter'; end if;
  if exists (select 1 from plc.role_grant g where g.org_id = i.org_id and g.user_id = auth.uid())
     or exists (select 1 from core.membership m where m.org_id = i.org_id and m.user_id = auth.uid() and m.status = 'active' and m.role in ('owner', 'admin')) then
    raise exception 'A placement office login cannot be a recruiter here; use a different login'; end if;
  insert into plc.recruiter_user (org_id, company_id, user_id, role, name, email, invite_id)
  values (i.org_id, i.company_id, auth.uid(), i.role, coalesce(i.name, u.nm), u.email, i.id)
  on conflict (org_id, user_id) do update set company_id = excluded.company_id, role = excluded.role, active = true, deactivated_at = null, deactivated_reason = null, invite_id = excluded.invite_id
  returning id into v_id;
  update plc.recruiter_invite set status = 'accepted', accepted_user = auth.uid(), accepted_at = now() where id = i.id;
  update plc.company set status = 'active' where id = i.company_id and status in ('prospect', 'invited');
  insert into plc.recruiter_accept_try (user_id, ok) values (auth.uid(), true);
  perform plc.notify_office(i.org_id, 'recruiter_joined', 'company:' || i.company_id);
  return jsonb_build_object('org_id', i.org_id, 'recruiter_id', v_id);
end $$;

-- LIVE text of plc.grant_role (0400b) + C1 binding + L13
create or replace function plc.grant_role(p_org uuid, p_email text, p_role text, p_scope jsonb default '{}'::jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_user uuid; v_member uuid; v_scope jsonb := coalesce(p_scope, '{}'::jsonb); k text;
begin
  if p_role not in ('tpo_head', 'coordinator', 'faculty_coordinator', 'viewer') then raise exception 'Unknown role'; end if;
  if not (plc.has_role(p_org, 'owner') or (plc.has_role(p_org, 'tpo_head') and p_role <> 'tpo_head')) then
    raise exception 'Only the account owner can make a TPO head; TPO heads give the other roles';
  end if;
  if not plc.writable(p_org) then raise exception 'The plan has ended; records can be read, not changed'; end if;
  if jsonb_typeof(v_scope) <> 'object' then raise exception 'Scope must be an object'; end if;
  for k in select jsonb_object_keys(v_scope) loop
    if k not in ('programmes', 'campuses', 'companies', 'departments') or jsonb_typeof(v_scope -> k) <> 'array' then raise exception 'Unknown scope'; end if;
  end loop;
  if p_role = 'coordinator' then v_scope := v_scope - 'departments';
  elsif p_role = 'faculty_coordinator' then
    v_scope := v_scope - 'campuses' - 'companies';
    if coalesce(jsonb_array_length(v_scope -> 'departments'), 0) + coalesce(jsonb_array_length(v_scope -> 'programmes'), 0) = 0 then
      raise exception 'Choose at least one department or programme for a faculty coordinator';
    end if;
  else v_scope := '{}'::jsonb;
  end if;
  -- a login whose email is not proven is never linked by email (suite C1), except in the one institution its set-password link came from
  select u.id into v_user from auth.users u where lower(u.email) = lower(btrim(p_email))
     and (not core.login_unproven(u.raw_app_meta_data) or exists (select 1 from plc.pw_link_bind b where b.user_id = u.id and b.org_id = p_org));
  if v_user is null then raise exception 'NO_LOGIN'; end if;
  if exists (select 1 from plc.student s where s.org_id = p_org and s.user_id = v_user) then raise exception 'This login is a student here; use a different login for the office'; end if;
  if exists (select 1 from plc.recruiter_user r where r.org_id = p_org and r.user_id = v_user and r.active) then raise exception 'This login is a recruiter here; use a different login for the office'; end if;
  insert into core.membership (org_id, user_id) values (p_org, v_user) on conflict (org_id, user_id) do nothing;
  select m.id into v_member from core.membership m where m.org_id = p_org and m.user_id = v_user;
  update core.membership set status = 'active' where id = v_member and status = 'invited';
  insert into core.product_access (membership_id, product_code) values (v_member, 'placement') on conflict do nothing;
  insert into plc.role_grant (org_id, user_id, role, scope, granted_by) values (p_org, v_user, p_role, v_scope, auth.uid())
  on conflict (org_id, user_id, role) do update set scope = excluded.scope;
end $$;

-- LIVE text of plc.person_access (0400b) + C1 binding (a team login bound here may get a new link)
create or replace function plc.person_access(p_org uuid, p_target uuid, p_action text) returns text
language plpgsql security definer set search_path = '' as $$
declare u auth.users;
begin
  if auth.uid() is null then return 'Sign in first.'; end if;
  if p_action not in ('set_password_link', 'reset_2step') then return 'Unknown action.'; end if;
  if not plc.has_role(p_org, 'tpo_head') then return 'Only a TPO head can do this.'; end if;
  select * into u from auth.users where id = p_target;
  if not found then return 'This person has no login yet.'; end if;
  if not exists (select 1 from plc.role_grant g where g.org_id = p_org and g.user_id = p_target)
     and not exists (select 1 from core.membership m where m.org_id = p_org and m.user_id = p_target and m.status = 'active' and m.role in ('owner', 'admin')) then
    return 'This person is not on this institution''s placement team.';
  end if;
  if lower(u.email) like '%-demo.example.test' or u.raw_app_meta_data ->> 'demo' = 'true' then return 'Demo logins cannot be changed.'; end if;
  if core.login_unproven(u.raw_app_meta_data) and not exists (select 1 from plc.pw_link_bind b where b.user_id = p_target and b.org_id = p_org) then
    return 'This login has not proven its email yet. The person should sign in with Google or Microsoft.'; end if;
  if exists (select 1 from auth.identities i where i.user_id = p_target and i.provider <> 'email') then
    return 'This person signs in with Google or Microsoft, so there is nothing to set up here.';
  end if;
  if exists (select 1 from core.membership m where m.user_id = p_target and m.org_id <> p_org)
     or exists (select 1 from plc.role_grant g where g.user_id = p_target and g.org_id <> p_org)
     or exists (select 1 from hr.employee e where e.user_id = p_target) or exists (select 1 from hr.team t where t.user_id = p_target)
     or exists (select 1 from fin.role_grant g where g.user_id = p_target) or exists (select 1 from desk.role_grant g where g.user_id = p_target)
     or exists (select 1 from alum.role_grant g where g.user_id = p_target) or exists (select 1 from alum.member m where m.user_id = p_target)
     or exists (select 1 from public.person_membership p where p.user_id = p_target)
     or exists (select 1 from public.platform_owner o where lower(o.email) = lower(u.email))
     or exists (select 1 from public.support_officer s where lower(s.email) = lower(u.email)) then
    return 'This login is also used outside this institution. The person must manage it themselves.';
  end if;
  if p_action = 'set_password_link' and core.user_has_password(p_target) then return 'This person already has a password.'; end if;
  if p_action = 'reset_2step' and p_target = auth.uid() then return 'Use a backup code to reset your own second step.'; end if;
  perform plc._log(p_org, 'approval', case p_action when 'set_password_link' then 'set-password link made' else 'second step reset' end,
                   'login', p_target::text, u.email, null, null, null, null);
  return null;
end $$;

-- ============================================================ H3: sign-up start
-- LIVE text of plc.signup_begin (0400b): one start per email every 2 minutes; global cap 3000 an hour (the app throttles per address)
create or replace function plc.signup_begin(p_email text, p_name text, p_kind text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_email text := lower(btrim(p_email));
begin
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(v_email) > 200 then raise exception 'Enter a valid email address'; end if;
  if char_length(btrim(p_name)) not between 2 and 120 then raise exception 'Enter the institution name (2 to 120 letters)'; end if;
  if p_kind not in ('college', 'university') then raise exception 'Eternity Placement is for colleges and universities'; end if;
  if exists (select 1 from plc.signup_intent where email = v_email and created_at > now() - interval '2 minutes' and used_at is null) then
    raise exception 'A sign-up for this email has just started. Please wait two minutes, then try again.';
  end if;
  if (select count(*) from plc.signup_intent where created_at > now() - interval '1 hour') >= 3000 then
    raise exception 'Sign-up is busy right now. Please try again in a few minutes.';
  end if;
  insert into plc.signup_intent (email, org_name, kind, created_at, expires_at, used_at, org_id)
  values (v_email, btrim(p_name), p_kind, now(), now() + interval '30 minutes', null, null)
  on conflict (email) do update
    set org_name = excluded.org_name, kind = excluded.kind, created_at = now(), expires_at = excluded.expires_at, used_at = null, org_id = null;
end $$;

-- passwordless logins made for a sign-up that nobody completed: removed after an hour (no sign-in, no provider, no records)
create or replace function plc.signup_cleanup() returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  delete from auth.users u
   where u.raw_app_meta_data ->> 'plc_signup_start' = 'true' and u.created_at < now() - interval '1 hour' and u.last_sign_in_at is null
     and coalesce(u.encrypted_password, '') = ''
     and not exists (select 1 from auth.identities i where i.user_id = u.id and i.provider <> 'email')
     and not exists (select 1 from core.membership m where m.user_id = u.id)
     and not exists (select 1 from plc.student s where s.user_id = u.id)
     and not exists (select 1 from plc.recruiter_user r where r.user_id = u.id);
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function plc.signup_cleanup() from public, anon, authenticated;
do $$ begin
  perform cron.unschedule('plc-signup-cleanup') where exists (select 1 from cron.job where jobname = 'plc-signup-cleanup');
  perform cron.schedule('plc-signup-cleanup', '23 * * * *', 'select plc.signup_cleanup()');
exception when others then raise warning 'pg_cron schedule skipped: %', sqlerrm;
end $$;

-- ============================================================ M5: admin membership needs Placement access
-- LIVE text of plc.has_role (0400) with the admin branch narrowed
create or replace function plc.has_role(p_org uuid, p_role text) returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and not app.second_step_pending() and plc.subscribed(p_org) and case p_role
    when 'owner' then exists (select 1 from core.membership m where m.org_id = p_org and m.user_id = auth.uid() and m.status = 'active' and m.role = 'owner')
    when 'tpo_head' then
         exists (select 1 from core.membership m where m.org_id = p_org and m.user_id = auth.uid() and m.status = 'active'
                   and (m.role = 'owner' or (m.role = 'admin' and exists (select 1 from core.product_access pa where pa.membership_id = m.id and pa.product_code = 'placement'))))
      or exists (select 1 from plc.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role = 'tpo_head')
    when 'coordinator' then plc.has_role(p_org, 'tpo_head')
      or exists (select 1 from plc.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role = 'coordinator')
    when 'faculty_coordinator' then plc.has_role(p_org, 'tpo_head')
      or exists (select 1 from plc.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role = 'faculty_coordinator')
    when 'viewer' then plc.has_role(p_org, 'tpo_head')
      or exists (select 1 from plc.role_grant g where g.org_id = p_org and g.user_id = auth.uid())
    when 'student' then plc.my_student(p_org) is not null
    when 'recruiter' then plc.my_recruiter(p_org) is not null
    else false end
$$;

-- ============================================================ L10: students need a live subscription too
create or replace function plc.my_student(p_org uuid) returns bigint
language sql stable security definer set search_path = '' as $$
  select s.id from plc.student s
  where s.org_id = p_org and s.user_id = auth.uid() and auth.uid() is not null and not app.second_step_pending() and plc.subscribed(p_org)
  limit 1
$$;

notify pgrst, 'reload schema';
commit;
