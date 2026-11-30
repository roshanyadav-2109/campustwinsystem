-- 0325b: Finance sign-up with a password needs to know whether an email already has a login (service role only).
begin;
create or replace function fin.user_id_for_email(p_email text) returns uuid
language sql stable security definer set search_path = '' as $$
  select u.id from auth.users u where lower(u.email) = lower(btrim(p_email)) limit 1
$$;
revoke all on function fin.user_id_for_email(text) from public, anon, authenticated;
grant execute on function fin.user_id_for_email(text) to service_role;
notify pgrst, 'reload schema';
commit;
