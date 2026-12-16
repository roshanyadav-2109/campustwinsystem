-- 1010 Desk: requests that CampusTwin files (certificates) and the ID card / library card / bus pass type always land with a team.
-- (Tester walk-through, 13 Dec 2026: certificate requests showed "No team".) The Certificate request type took its team only from
-- the ready-made "Certificate or letter request" type; with none, the request had no team. Now: that team if it exists, else the
-- institution's own office (Academic office, School office, Dean and Registrar, Examination cell, Principal, Management), else the
-- oldest team. Existing types and open requests without a team get the same. Grievance types stay as they are: the grievance chain routes them.

create or replace function desk._office_team(p_org uuid) returns bigint
language sql stable security definer set search_path = '' as $$
  select t.id from desk.team_unit t where t.org_id = p_org and t.active
   order by coalesce(array_position(array['Academic office', 'School office', 'Dean and Registrar', 'Examination cell', 'Principal', 'Management'], t.name), 99), t.id
   limit 1
$$;
revoke all on function desk._office_team(uuid) from public, anon, authenticated;

create or replace function desk._cert_type(p_org uuid) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v bigint; v_team bigint; v_name text := 'Certificate request';
begin
  select ty.id into v from desk.ticket_type ty where ty.org_id = p_org and ty.system_key = 'certificate';
  if v is not null then
    update desk.ticket_type set default_team_id = desk._office_team(p_org) where id = v and default_team_id is null;
    return v;
  end if;
  insert into desk.settings (org_id, display_name) select o.id, left(o.name, 200) from core.organisation o where o.id = p_org on conflict (org_id) do nothing;
  -- the team that already takes certificate requests in the ready-made set, if there is one; else the institution's own office
  select ty.default_team_id into v_team from desk.ticket_type ty
   where ty.org_id = p_org and ty.name = 'Certificate or letter request' and ty.default_team_id is not null order by ty.id limit 1;
  v_team := coalesce(v_team, desk._office_team(p_org));
  if exists (select 1 from desk.ticket_type ty where ty.org_id = p_org and ty.name = v_name) then v_name := 'Certificate request (CampusTwin)'; end if;
  insert into desk.ticket_type (org_id, name, kind, description, audience, public, default_team_id, sort, system_key)
  values (p_org, v_name, 'request', 'Asked for by a student or parent in CampusTwin. Issue it from Certificates.', 'anyone', false, v_team, 900, 'certificate')
  returning id into v;
  return v;
end $$;

-- existing types and the open requests that have no team
update desk.ticket_type ty set default_team_id = desk._office_team(ty.org_id)
 where ty.default_team_id is null and (ty.system_key = 'certificate' or ty.name = 'ID card, library card or bus pass')
   and desk._office_team(ty.org_id) is not null;
update desk.ticket t set team_id = ty.default_team_id
  from desk.ticket_type ty
 where ty.id = t.type_id and t.team_id is null and ty.default_team_id is not null
   and (ty.system_key = 'certificate' or ty.name = 'ID card, library card or bus pass') and t.status not in ('resolved', 'closed');
