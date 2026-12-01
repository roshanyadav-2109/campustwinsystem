-- 0575 People links, part 6 (LINK-B): HR holidays -> CampusTwin calendar and Desk (read-only copies).
--   campustwin_hr_holidays  HR holidays become "holiday" events on every campus calendar of the account.
--   desk_hr_holidays        HR holidays become Desk holidays (all business hours) in each Desk org of the account.
-- Which HR holidays: the HR org's default holiday calendar, or settings {"calendar_id": <id>}.
-- Thin events (holiday.changed {holiday_id}); each handler reads the holiday through hr.link_holiday_snapshot and makes
-- its copy match (insert / update / remove), so edits, deletes and retries in any order end in the right state.
-- Copies are tracked in core.link_holiday and are read-only in CampusTwin and Desk while the link is on.
-- A Desk day that already has its own holiday is left alone (not linked, not overwritten).

begin;

select core.link_register('campustwin_hr_holidays', 'campustwin', 'hr', 'Holidays from HR',
  'Holidays of the HR holiday calendar appear on every campus calendar in CampusTwin. Change them in HR; in CampusTwin they are read-only.',
  '{"calendar": "default"}'::jsonb, 40::smallint);
select core.link_register('desk_hr_holidays', 'desk', 'hr', 'Holidays from HR',
  'Holidays of the HR holiday calendar become Desk holidays, so service-level clocks pause on them. Change them in HR; in Desk they are read-only.',
  '{"calendar": "default"}'::jsonb, 40::smallint);

create table if not exists core.link_holiday (
  id            bigint generated always as identity primary key,
  account_id    uuid not null references core.institution_account(id) on delete cascade,
  hr_org        uuid not null,
  hr_holiday_id bigint not null,
  target        text not null check (target in ('campustwin', 'desk')),
  school_id     bigint,
  desk_org      uuid,
  target_id     bigint not null,
  created_at    timestamptz not null default now(),
  check ((target = 'campustwin' and school_id is not null) or (target = 'desk' and desk_org is not null))
);
create unique index if not exists link_holiday_ct on core.link_holiday (hr_holiday_id, school_id) where target = 'campustwin';
create unique index if not exists link_holiday_desk on core.link_holiday (hr_holiday_id, desk_org) where target = 'desk';
create index if not exists link_holiday_target on core.link_holiday (target, target_id);
create index if not exists link_holiday_account on core.link_holiday (account_id);
alter table core.link_holiday enable row level security;
revoke all on core.link_holiday from public, anon, authenticated;
grant select on core.link_holiday to service_role;

create or replace function hr.link_holiday_snapshot(p_holiday bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', h.id, 'org', h.org_id, 'day', h.day, 'name', h.name, 'calendar_id', h.calendar_id, 'is_default', c.is_default)
  from hr.holiday h join hr.holiday_calendar c on c.id = h.calendar_id where h.id = p_holiday
$$;

create or replace function hr.link_holiday_ids(p_org uuid, p_from date) returns setof bigint
language sql stable security definer set search_path = '' as $$
  select h.id from hr.holiday h where h.org_id = p_org and h.day >= p_from order by h.day limit 2000
$$;

-- Is this HR holiday one the link wants (default calendar, or the chosen one)?
create or replace function core.link_holiday_wanted(p_account uuid, p_key text, p_snap jsonb) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_snap is not null
     and (p_snap ->> 'org')::uuid in (select core.account_orgs(p_account, 'hr'))
     and case when coalesce(core.link_settings(p_account, p_key) ->> 'calendar_id', '') ~ '^[0-9]+$'
              then (p_snap ->> 'calendar_id')::bigint = (core.link_settings(p_account, p_key) ->> 'calendar_id')::bigint
              else coalesce((p_snap ->> 'is_default')::boolean, false) end
$$;

-- source
create or replace function hr.link_people_holiday_emit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r hr.holiday := case when tg_op = 'DELETE' then old else new end;
begin
  perform core.emit_link_event(r.org_id, 'hr', 'holiday.changed', jsonb_build_object('holiday_id', r.id),
                               'holiday.changed:' || r.id || ':' || txid_current() || ':' || (extract(epoch from clock_timestamp()) * 1000000)::bigint);
  return null;
exception when others then
  raise warning 'link event for holiday % not stored: %', r.id, sqlerrm;
  return null;
end $$;
drop trigger if exists zz_link_people on hr.holiday;
create trigger zz_link_people after insert or update or delete on hr.holiday for each row execute function hr.link_people_holiday_emit();

-- ------------------------------------------------------------ CampusTwin handler
create or replace function public.link_hr_holiday(p_event core.link_event) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_id bigint := (p_event.payload ->> 'holiday_id')::bigint; v_snap jsonb := hr.link_holiday_snapshot(v_id);
  v_want boolean; v_school bigint; l core.link_holiday; v_ev bigint; v_day date; v_name text; n int := 0;
begin
  v_want := core.link_holiday_wanted(p_event.account_id, 'campustwin_hr_holidays', v_snap);
  v_day := (v_snap ->> 'day')::date; v_name := left(coalesce(v_snap ->> 'name', 'Holiday'), 200);
  perform set_config('link.applying', 'on', true);
  -- copies that should no longer exist (holiday removed, calendar changed, campus left the account)
  for l in select * from core.link_holiday x where x.target = 'campustwin' and x.hr_holiday_id = v_id
             and (not v_want or x.school_id not in (select core.account_schools(p_event.account_id))) loop
    delete from public.event where id = l.target_id and school_id = l.school_id;
    delete from core.link_holiday where id = l.id;
    n := n + 1;
  end loop;
  if v_want then
    for v_school in select core.account_schools(p_event.account_id) loop
      select * into l from core.link_holiday x where x.target = 'campustwin' and x.hr_holiday_id = v_id and x.school_id = v_school;
      if found then
        update public.event set title = v_name, start_date = v_day, end_date = v_day
         where id = l.target_id and school_id = v_school and (title, start_date, end_date) is distinct from (v_name, v_day, v_day);
        if exists (select 1 from public.event where id = l.target_id) then continue; end if;
        delete from core.link_holiday where id = l.id;
      end if;
      insert into public.event (school_id, title, description, event_type, start_date, end_date, academic_year_id)
      values (v_school, v_name, 'From Eternity HR', 'holiday', v_day, v_day,
              (select y.id from public.academic_year y where y.school_id = v_school and v_day between y.start_date and y.end_date order by y.start_date desc limit 1))
      returning id into v_ev;
      insert into core.link_holiday (account_id, hr_org, hr_holiday_id, target, school_id, target_id)
      values (p_event.account_id, (v_snap ->> 'org')::uuid, v_id, 'campustwin', v_school, v_ev);
      n := n + 1;
    end loop;
  end if;
  perform set_config('link.applying', 'off', true);
  return jsonb_build_object('holiday', v_id, 'wanted', v_want, 'changed', n);
end $$;

-- ------------------------------------------------------------ Desk handler
create or replace function desk.link_hr_holiday(p_event core.link_event) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_id bigint := (p_event.payload ->> 'holiday_id')::bigint; v_snap jsonb := hr.link_holiday_snapshot(v_id);
  v_want boolean; v_org uuid; l core.link_holiday; v_h bigint; v_day date; v_name text; n int := 0;
begin
  v_want := core.link_holiday_wanted(p_event.account_id, 'desk_hr_holidays', v_snap);
  v_day := (v_snap ->> 'day')::date; v_name := left(coalesce(v_snap ->> 'name', 'Holiday'), 120);
  perform set_config('link.applying', 'on', true);
  for l in select * from core.link_holiday x where x.target = 'desk' and x.hr_holiday_id = v_id
             and (not v_want or x.desk_org not in (select core.account_orgs(p_event.account_id, 'desk'))) loop
    delete from desk.holiday where id = l.target_id and org_id = l.desk_org;
    delete from core.link_holiday where id = l.id;
    n := n + 1;
  end loop;
  if v_want then
    for v_org in select core.account_orgs(p_event.account_id, 'desk') loop
      select * into l from core.link_holiday x where x.target = 'desk' and x.hr_holiday_id = v_id and x.desk_org = v_org;
      if found then
        begin
          update desk.holiday set name = v_name, day = v_day where id = l.target_id and org_id = v_org and (name, day) is distinct from (v_name, v_day);
        exception when unique_violation then
          -- the new day already has a Desk holiday of its own: drop our copy
          delete from desk.holiday where id = l.target_id and org_id = v_org;
        end;
        if exists (select 1 from desk.holiday where id = l.target_id) then continue; end if;
        delete from core.link_holiday where id = l.id;
      end if;
      insert into desk.holiday (org_id, business_hours_id, day, name) values (v_org, null, v_day, v_name)
      on conflict do nothing returning id into v_h;
      if v_h is not null then
        insert into core.link_holiday (account_id, hr_org, hr_holiday_id, target, desk_org, target_id)
        values (p_event.account_id, (v_snap ->> 'org')::uuid, v_id, 'desk', v_org, v_h);
        n := n + 1;
      end if;
    end loop;
  end if;
  perform set_config('link.applying', 'off', true);
  return jsonb_build_object('holiday', v_id, 'wanted', v_want, 'changed', n);
end $$;

-- ------------------------------------------------------------ backfill / resync (switch-on, "Sync now", nightly)
-- Every HR holiday from 30 days ago on, plus every copy whose HR holiday is gone (the handlers remove those).
create or replace function core.link_holidays_send(p_account uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_org uuid; v_id bigint; n int := 0;
begin
  if not (core.link_on(p_account, 'campustwin_hr_holidays') or core.link_on(p_account, 'desk_hr_holidays')) then return 0; end if;
  for v_org, v_id in
    select o, h from core.account_orgs(p_account, 'hr') o cross join lateral hr.link_holiday_ids(o, current_date - 30) h
    union
    select distinct x.hr_org, x.hr_holiday_id from core.link_holiday x where x.account_id = p_account and hr.link_holiday_snapshot(x.hr_holiday_id) is null
  loop
    if core.emit_link_event(v_org, 'hr', 'holiday.changed', jsonb_build_object('holiday_id', v_id),
                            'holiday.changed:' || v_id || ':' || txid_current() || ':sync:' || (extract(epoch from clock_timestamp()) * 1000000)::bigint) is not null then
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;

-- ------------------------------------------------------------ read-only copies
create or replace function public.link_hr_holiday_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(current_setting('link.applying', true), '') <> 'on'
     and exists (select 1 from core.link_holiday l where l.target = 'campustwin' and l.target_id = old.id)
     and core.link_on_school(old.school_id, 'campustwin_hr_holidays') then
    raise exception 'This holiday comes from Eternity HR. Change it there.' using errcode = 'P0001';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
drop trigger if exists zz_link_hr_guard on public.event;
create trigger zz_link_hr_guard before update or delete on public.event for each row execute function public.link_hr_holiday_guard();

create or replace function desk.link_hr_holiday_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(current_setting('link.applying', true), '') <> 'on'
     and exists (select 1 from core.link_holiday l where l.target = 'desk' and l.target_id = old.id)
     and core.link_on_org(old.org_id, 'desk_hr_holidays') then
    raise exception 'This holiday comes from Eternity HR. Change it there.' using errcode = 'P0001';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
drop trigger if exists zz_link_hr_guard on desk.holiday;
create trigger zz_link_hr_guard before update or delete on desk.holiday for each row execute function desk.link_hr_holiday_guard();

-- "from HR" badges
create or replace function public.link_holiday_badges(p_product text, p_org uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null then return '[]'::jsonb; end if;
  if p_product = 'campustwin' then
    if not core.link_on_school(public.current_school_id(), 'campustwin_hr_holidays') then return '[]'::jsonb; end if;
    return coalesce((select jsonb_agg(l.target_id) from core.link_holiday l where l.target = 'campustwin' and l.school_id = public.current_school_id()), '[]'::jsonb);
  elsif p_product = 'desk' then
    if p_org is null or not exists (select 1 from core.membership m where m.org_id = p_org and m.user_id = auth.uid() and m.status = 'active')
       or not core.link_on_org(p_org, 'desk_hr_holidays') then return '[]'::jsonb; end if;
    return coalesce((select jsonb_agg(l.target_id) from core.link_holiday l where l.target = 'desk' and l.desk_org = p_org), '[]'::jsonb);
  end if;
  return '[]'::jsonb;
end $$;

revoke all on function hr.link_holiday_snapshot(bigint), hr.link_holiday_ids(uuid, date), core.link_holiday_wanted(uuid, text, jsonb),
  hr.link_people_holiday_emit(), public.link_hr_holiday(core.link_event), desk.link_hr_holiday(core.link_event),
  core.link_holidays_send(uuid), public.link_hr_holiday_guard(), desk.link_hr_holiday_guard() from public, anon, authenticated, service_role;
revoke all on function public.link_holiday_badges(text, uuid) from public, anon;
grant execute on function public.link_holiday_badges(text, uuid) to authenticated;

select core.link_register_handler('holiday.changed', 'campustwin_hr_holidays', 'campustwin', 'public.link_hr_holiday');
select core.link_register_handler('holiday.changed', 'desk_hr_holidays', 'desk', 'desk.link_hr_holiday');

commit;
notify pgrst, 'reload schema';
