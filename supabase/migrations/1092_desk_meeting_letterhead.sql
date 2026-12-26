-- Eternity Desk (1092): the institution's letterhead for the printed list of a year's committee meetings (1090). Name, address,
-- phone and logo only, for anyone with access to this help desk. Additive and idempotent.
begin;
create or replace function desk.meeting_letterhead(p_org uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('name', coalesce(s.brand_name, s.display_name, o.name), 'address', o.address, 'phone', o.phone, 'logo', s.logo_data)
    from core.organisation o left join desk.settings s on s.org_id = o.id
   where o.id = p_org and desk.has_role(p_org, 'viewer') and not desk._mtg_learner(auth.uid())
$$;
revoke all on function desk.meeting_letterhead(uuid) from public, anon;
grant execute on function desk.meeting_letterhead(uuid) to authenticated;
notify pgrst, 'reload schema';
commit;
