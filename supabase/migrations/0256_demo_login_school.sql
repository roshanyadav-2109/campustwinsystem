-- 0256: which institution a demo login belongs to (its profile's campus), so a demo
-- button can only sign someone in on that institution's own site. Server only.
create or replace function public.demo_login_school(p_email text) returns bigint
language sql stable security definer set search_path = '' as $$
  select p.school_id from auth.users u join public.profile p on p.id = u.id
   where lower(u.email) = lower(p_email) and u.email ilike '%kv.demo' limit 1;
$$;
revoke all on function public.demo_login_school(text) from public, anon, authenticated;
grant execute on function public.demo_login_school(text) to service_role;
