-- "Sign in with Zoho" (owner, 31 Dec 2026).
-- 1. An institution may switch Zoho on or off beside Google and Microsoft (Settings, Sign-in). Off until it is switched on.
alter table public.school drop constraint if exists school_sign_in_methods_check;
alter table public.school add constraint school_sign_in_methods_check
  check (cardinality(sign_in_methods) >= 1 and sign_in_methods <@ array['email', 'google', 'microsoft', 'zoho']::text[]) not valid;
alter table public.school validate constraint school_sign_in_methods_check;

create or replace function public.sign_in_settings_set(p_methods text[], p_storage_follows boolean default null::boolean)
returns void language plpgsql security definer set search_path to '' as $function$
declare v_m text[];
begin
  if not app.owns_settings() then raise exception 'Only the head of the institution (or, until one is added, the principal or office) can change how people sign in.'; end if;
  select coalesce(array_agg(distinct m order by m), '{}') into v_m from unnest(coalesce(p_methods, '{}')) m where m in ('email', 'google', 'microsoft', 'zoho');
  if cardinality(v_m) = 0 then raise exception 'Keep at least one way to sign in.'; end if;
  update public.school set sign_in_methods = v_m, storage_follows_sign_in = false where id = public.current_school_id();
end $function$;

-- 2. Our website checks Zoho's answer itself and opens the session with a one-time token. Such a session is one an outside
-- account opened, exactly like Google's, and is recorded so: the products then don't ask it for a password's second step.
-- Only our server may call this, only for a session this very person opened in the last minute with a one-time token.
create or replace function core.provider_session_mark(p_session uuid, p_user uuid, p_provider text)
returns boolean language plpgsql security definer set search_path to '' as $function$
begin
  if p_provider is distinct from 'zoho' then return false; end if;
  update auth.mfa_amr_claims c set authentication_method = 'oauth', updated_at = now()
    from auth.sessions s
   where s.id = p_session and s.user_id = p_user and s.created_at > now() - interval '1 minute' and c.session_id = s.id
     and c.authentication_method = 'otp'
     and not exists (select 1 from auth.mfa_amr_claims o where o.session_id = s.id and o.authentication_method <> 'otp');
  return found;
end $function$;
revoke all on function core.provider_session_mark(uuid, uuid, text) from public, anon, authenticated;
grant execute on function core.provider_session_mark(uuid, uuid, text) to service_role;
notify pgrst, 'reload schema';
