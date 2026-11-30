-- 0293c: "has this person got a password yet?" was always true. Supabase's admin createUser (no password given) stores a
-- random 60-character hash, so auth.users.encrypted_password is never empty (live: 0 of 95 logins are empty), which made
-- core.user_has_password() (0290) true for everyone and so refused every "set your password" link.
-- A person now counts as having a password once they have signed in at least once, or once they used a set-password link
-- (core.password_set_use marks them: app_metadata.pw_set = true, written only by the server). A login that was only
-- ever created by an administrator and never used is "new": it may be given a link.
begin;

create or replace function core.user_has_password(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select u.last_sign_in_at is not null or coalesce(u.raw_app_meta_data ->> 'pw_set', '') = 'true'
                     from auth.users u where u.id = p_user), false);
$$;

-- same as 0290, plus the mark that this person has now set a password
create or replace function core.password_set_use(p_token text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  update core.password_set_link l set used_at = now()
   where l.token_hash = encode(extensions.digest(convert_to(coalesce(p_token, ''), 'UTF8'), 'sha256'), 'hex')
     and l.used_at is null and l.expires_at > now() and not core.user_has_password(l.user_id)
  returning l.user_id into v;
  if v is not null then
    update auth.users set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"pw_set": true}'::jsonb where id = v;
  end if;
  return v;
end $$;
revoke all on function core.password_set_use(text) from public, anon, authenticated;
grant execute on function core.password_set_use(text) to service_role;

create or replace function core.app_person_state(p_users uuid[]) returns table (user_id uuid, has_password boolean, totp int, passkeys int, via_provider boolean)
language sql stable security definer set search_path = '' as $$
  select u.id, core.user_has_password(u.id),
         (select count(*)::int from auth.mfa_factors f where f.user_id = u.id and f.factor_type = 'totp' and f.status = 'verified'),
         (select count(*)::int from core.passkey k where k.user_id = u.id),
         exists (select 1 from auth.identities i where i.user_id = u.id and i.provider <> 'email')
  from auth.users u where u.id = any (p_users)
$$;
revoke all on function core.app_person_state(uuid[]) from public, anon, authenticated;
grant execute on function core.app_person_state(uuid[]) to service_role;

notify pgrst, 'reload schema';
commit;
