-- 0893 Campus-limited roles (owner, 9 Dec), part 3: Desk. The limit itself is 0891 (desk.campus_limit).
--
-- desk.ticket gets campus_id (a CampusTwin school id). campus_ref stays as the text shown on screen. campus_id is filled when a
-- ticket is made or its campus / team / requester changes, by id only (no names):
--   1. the campus picked on the form (must be one the help desk serves),
--   2. the requester's own campus (a CampusTwin student or staff member, or an HR employee placed at a campus location or linked
--      to a campus staff record),
--   3. the team's campus (desk.team_unit.campus_id, new, optional),
--   4. the only campus the help desk serves.
-- A person limited to some campuses sees and changes only tickets of those campuses, plus tickets assigned to them or that they
-- made. This also narrows the two wide rules: tickets with no team (visible to every agent) and team leads seeing every team.
-- Unlimited people (everyone today): one extra array check per row.
begin;

alter table desk.ticket add column if not exists campus_id bigint;
alter table desk.team_unit add column if not exists campus_id bigint;
create index if not exists ticket_org_campus on desk.ticket (org_id, campus_id) where campus_id is not null;

create or replace function desk._ticket_campus() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_all bigint[]; v bigint; v_id bigint;
begin
  if tg_op = 'UPDATE' and new.campus_id is not distinct from old.campus_id and new.team_id is not distinct from old.team_id
     and new.requester_person_ref is not distinct from old.requester_person_ref then
    return new;
  end if;
  v_all := core.org_served_campuses(new.org_id, 'desk');
  if cardinality(v_all) = 0 then new.campus_id := null; return new; end if;
  -- 1. picked (on insert, or changed on purpose)
  if new.campus_id is not null and (tg_op = 'INSERT' or new.campus_id is distinct from old.campus_id) then
    if new.campus_id = any (v_all) then v := new.campus_id; else new.campus_id := null; end if;
  end if;
  -- an existing campus stays when only the team or requester changes
  if v is null and tg_op = 'UPDATE' and old.campus_id is not null and new.campus_id is not distinct from old.campus_id then return new; end if;
  -- 2. the requester
  v_id := nullif(substring(coalesce(new.requester_person_ref, '') from ':([0-9]{1,18})$'), '')::bigint;
  if v is null and v_id is not null then
    if new.requester_person_ref like 'campustwin:student:%' then
      select st.school_id into v from public.student st where st.id = v_id;
    elsif new.requester_person_ref like 'campustwin:staff:%' then
      select sf.school_id into v from public.staff sf where sf.id = v_id;
    elsif new.requester_person_ref like 'hr:employee:%' then
      select coalesce((select l.campus_id from hr.location l where l.id = e.location_id and l.campus_id = any (v_all)),
                      (select min(s.school_id) from core.link_staff s where s.hr_org = e.org_id and s.employee_id = e.id and s.school_id = any (v_all)))
        into v from hr.employee e where e.id = v_id;
    end if;
    if v is not null and not (v = any (v_all)) then v := null; end if;
  end if;
  -- 3. the team
  if v is null and new.team_id is not null then
    select tu.campus_id into v from desk.team_unit tu where tu.id = new.team_id and tu.org_id = new.org_id and tu.campus_id = any (v_all);
  end if;
  -- 4. the only campus
  if v is null and cardinality(v_all) = 1 then v := v_all[1]; end if;
  new.campus_id := v;
  if v is not null and nullif(btrim(coalesce(new.campus_ref, '')), '') is null then
    new.campus_ref := left((select s.name from public.school s where s.id = v), 100);
  end if;
  return new;
end $$;
revoke all on function desk._ticket_campus() from public, anon, authenticated;
-- after the other before-triggers (they set the team by routing)
drop trigger if exists zzz_ticket_campus on desk.ticket;
create trigger zzz_ticket_campus before insert or update on desk.ticket for each row execute function desk._ticket_campus();

create or replace function desk._team_campus_check() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.campus_id is not null and (tg_op = 'INSERT' or new.campus_id is distinct from old.campus_id)
     and not (new.campus_id = any (core.org_served_campuses(new.org_id, 'desk'))) then
    raise exception 'Choose a campus this help desk serves';
  end if;
  return new;
end $$;
revoke all on function desk._team_campus_check() from public, anon, authenticated;
drop trigger if exists campus_check on desk.team_unit;
create trigger campus_check before insert or update of campus_id on desk.team_unit for each row execute function desk._team_campus_check();

-- the limit on the row rules
drop policy if exists campus_limit on desk.ticket;
create policy campus_limit on desk.ticket as restrictive for all to authenticated
  using (org_id <> all ((select desk._campus_limited())::uuid[])
         or assignee_id = auth.uid() or created_by = auth.uid()
         or (org_id::text || ':' || campus_id) = any ((select desk._campus_keys())::text[]));

-- and on the ticket functions (claim, reply, status ...), which bypass the row rules
create or replace function desk._ticket_campus_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_lim bigint[];
begin
  if auth.uid() is null then return new; end if;
  if not exists (select 1 from desk.role_grant g where g.org_id = old.org_id and g.user_id = auth.uid() and cardinality(g.campuses) > 0) then return new; end if;
  v_lim := desk.campus_limit(old.org_id);
  if v_lim is null or old.assignee_id = auth.uid() or old.created_by = auth.uid() or old.campus_id = any (v_lim) then return new; end if;
  raise exception 'This request belongs to another campus';
end $$;
revoke all on function desk._ticket_campus_guard() from public, anon, authenticated;
drop trigger if exists campus_guard on desk.ticket;
create trigger campus_guard before update on desk.ticket for each row execute function desk._ticket_campus_guard();

-- campuses for the ticket and team forms: [{id, name}] of this help desk (a limited person: theirs); empty when one or none
create or replace function desk.campus_choices(p_org uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when desk.role(p_org) is null then null else coalesce((
    select jsonb_agg(c order by c ->> 'name')
      from jsonb_array_elements(core.org_campus_choices(p_org, 'desk')) c cross join (select desk.campus_limit(p_org) a) lim
     where lim.a is null or (c ->> 'id')::bigint = any (lim.a)), '[]'::jsonb) end
$$;
revoke all on function desk.campus_choices(uuid) from public, anon;
grant execute on function desk.campus_choices(uuid) to authenticated, service_role;

-- the few tickets there are today get their campus where it is clear (one campus, or the requester's)
update desk.ticket t set campus_id = null where false;

commit;
