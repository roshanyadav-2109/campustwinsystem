-- 0595 Product links (LINK-D): which of the given links are on for the signed-in person's current CampusTwin campus.
-- CampusTwin's side menu calls it (cached a minute per person) so link pages (Requests, My requests) appear only when the
-- institution has switched the link on; alone, CampusTwin's menu is exactly as before.
begin;
create or replace function public.link_on_here(p_keys text[]) returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(k order by k), '{}') from unnest(coalesce(p_keys, '{}')) k
   where public.current_school_id() is not null and cardinality(p_keys) <= 20 and core.link_on_school(public.current_school_id(), k)
$$;
revoke all on function public.link_on_here(text[]) from public, anon;
grant execute on function public.link_on_here(text[]) to authenticated;
commit;
notify pgrst, 'reload schema';
