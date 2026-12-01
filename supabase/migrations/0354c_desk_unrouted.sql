-- Package D: a desk admin can list confidential cases that no committee has yet (reference and date only) and send them to a committee.
begin;
create or replace function desk.unrouted_cases(p_org uuid) returns table (id bigint, ref text, number integer, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select t.id, t.ref, t.number, t.created_at from desk.ticket t
   where t.org_id = p_org and t.confidential and t.committee_id is null and t.status <> 'closed' and desk.role(p_org) = 'admin' order by t.created_at
$$;
revoke all on function desk.unrouted_cases(uuid) from public, anon;
grant execute on function desk.unrouted_cases(uuid) to authenticated;
notify pgrst, 'reload schema';
commit;
