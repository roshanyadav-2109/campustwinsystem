-- 0298c: is a Supabase session still there? A device that was signed out (core.device_revoke) has its auth.sessions rows
-- deleted, but the access token it already holds stays valid until it expires (up to an hour). The apps ask this every few
-- minutes (CampusTwin: on the 10-minute device re-check) and sign the browser out when it says false.
begin;
create or replace function core.session_alive(p_session uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from auth.sessions s where s.id = p_session);
$$;
revoke all on function core.session_alive(uuid) from public, anon, authenticated;
grant execute on function core.session_alive(uuid) to service_role;
notify pgrst, 'reload schema';
commit;
