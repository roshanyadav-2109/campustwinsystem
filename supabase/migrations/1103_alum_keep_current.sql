-- 1103 Eternity Alumni: keep details current (27 December 2026).
-- The alumnus already has a "still right?" banner on My profile (alum.confirm_profile). This gives the alumni office the other side:
-- how many have not confirmed for a year or more, and one button that asks them in their notifications. No email, no new table.

create or replace function alum._stale(p_org uuid, p_months integer) returns setof alum.member
language sql stable security definer set search_path = '' as $$
  select m.* from alum.member m
   where m.org_id = p_org and m.status = 'verified' and m.merged_into is null and m.erased_at is null
     and (m.last_confirmed_at is null or m.last_confirmed_at < now() - make_interval(months => least(greatest(coalesce(p_months, 12), 1), 60)))
$$;
revoke all on function alum._stale(uuid, integer) from public, anon, authenticated;

create or replace function alum.details_stale(p_org uuid, p_months integer default 12) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v jsonb;
begin
  if not coalesce(alum.has_role(p_org, 'office_admin'), false) then raise exception 'Only the alumni office can see this' using errcode = '42501'; end if;
  select jsonb_build_object(
    'verified', (select count(*) from alum.member m where m.org_id = p_org and m.status = 'verified' and m.merged_into is null and m.erased_at is null),
    'stale', count(*),
    -- can be asked now: has a sign-in and was not asked in the last 30 days
    'can_ask', count(*) filter (where s.user_id is not null and not exists (select 1 from alum.notification n
                  where n.member_id = s.id and n.kind = 'confirm_details' and n.created_at > now() - interval '30 days')),
    'no_login', count(*) filter (where s.user_id is null),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('member', x.id, 'name', x.full_name, 'batch', x.batch_year, 'programme', x.programme,
                        'company', x.company, 'confirmed', (x.last_confirmed_at at time zone 'Asia/Kolkata')::date, 'login', x.user_id is not null,
                        'asked', (select max(n.created_at) from alum.notification n where n.member_id = x.id and n.kind = 'confirm_details')))
                 from (select * from alum._stale(p_org, p_months) order by last_confirmed_at nulls first, batch_year desc nulls last, full_name limit 200) x), '[]'::jsonb))
    into v from alum._stale(p_org, p_months) s;
  return v;
end $$;

create or replace function alum.details_ask(p_org uuid, p_months integer default 12) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_n integer;
begin
  if not coalesce(alum.has_role(p_org, 'office_admin'), false) then raise exception 'Only the alumni office can do this' using errcode = '42501'; end if;
  if not alum.writable(p_org) then raise exception 'The plan has ended; records can be read, not changed' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('alum.details_ask:' || p_org, 0));
  -- an older unread ask would block the new one (one unread per kind): mark it read first
  update alum.notification n set read_at = now() where n.org_id = p_org and n.kind = 'confirm_details' and n.read_at is null and n.created_at <= now() - interval '30 days';
  insert into alum.notification (org_id, member_id, kind, ref, title)
  select p_org, s.id, 'confirm_details', '', 'Are your work and city details still right?'
    from alum._stale(p_org, p_months) s
   where s.user_id is not null and not exists (select 1 from alum.notification n
           where n.member_id = s.id and n.kind = 'confirm_details' and n.created_at > now() - interval '30 days')
  on conflict (member_id, kind, ref) where read_at is null do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

revoke all on function alum.details_stale(uuid, integer), alum.details_ask(uuid, integer) from public, anon;
grant execute on function alum.details_stale(uuid, integer), alum.details_ask(uuid, integer) to authenticated;

notify pgrst, 'reload schema';
