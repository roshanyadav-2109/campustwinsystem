-- 0572 People links, part 3 (LINK-B): teacher leave and absence come from HR (link campustwin_hr_staff).
--
-- * public.staff_away (substitutions) also counts, for a linked staff member while the link is on, a full day of approved
--   HR leave or an HR attendance day marked absent. Read live through hr.link_away (no copies to go stale; cancelling
--   the leave in HR undoes it at once). Rebased on the LIVE definition (0248: approved CampusTwin leave only).
-- * CampusTwin refuses new leave requests from a linked staff member while the link is on: they apply in Eternity HR.
-- * core.link_staff_tidy(account): after HR re-imports or a demo rebuild, re-finds employees by code (same HR org) and
--   drops links whose records are gone or that no longer sit in one account; closes offers whose records are gone.

begin;

create or replace function hr.link_away(p_org uuid, p_employee bigint, p_day date) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from hr.leave_day d join hr.leave_request r on r.id = d.request_id
                  where d.employee_id = p_employee and d.org_id = p_org and d.day = p_day and d.fraction >= 1 and r.status = 'approved')
      or exists (select 1 from hr.attendance a where a.employee_id = p_employee and a.org_id = p_org and a.day = p_day and a.status = 'absent')
$$;

create or replace function public.staff_away(p_staff bigint, p_date date) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.staff s where s.id = p_staff and s.school_id = public.current_school_id())
     and (exists (select 1 from public.staff_leave l where l.staff_id = p_staff and l.status = 'approved'
                   and p_date between l.from_date and l.to_date and coalesce(l.days, 1) >= 1)
          or exists (select 1 from core.link_staff k where k.staff_id = p_staff and not k.exited
                      and core.link_on_school(k.school_id, 'campustwin_hr_staff') and hr.link_away(k.hr_org, k.employee_id, p_date)));
$$;
revoke all on function public.staff_away(bigint, date) from public, anon, authenticated;

-- CampusTwin leave requests defer to HR for linked staff
create or replace function public.link_hr_leave_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from core.link_staff l where l.staff_id = new.staff_id) and core.link_on_school(new.school_id, 'campustwin_hr_staff') then
    raise exception 'Your leave is managed in Eternity HR. Apply for leave there.' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists zz_link_hr_guard on public.staff_leave;
create trigger zz_link_hr_guard before insert on public.staff_leave for each row execute function public.link_hr_leave_guard();

-- For the signed-in staff member: is their staff record linked to HR (leave page notice, profile badges)?
create or replace function public.link_staff_me() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('linked', exists (select 1 from core.link_staff l where l.staff_id = app.my_staff_id())
                                      and core.link_on_school(public.current_school_id(), 'campustwin_hr_staff'))
$$;

-- ------------------------------------------------------------ tidy (nightly and "Sync now")
create or replace function hr.link_employee_by_code(p_org uuid, p_code text) returns bigint
language sql stable security definer set search_path = '' as $$
  select e.id from hr.employee e where e.org_id = p_org and lower(e.code) = lower(p_code)
$$;

create or replace function core.link_staff_tidy(p_account uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r record; v_id bigint; n_fixed int := 0; n_dropped int := 0;
begin
  -- links no longer inside one account (an org moved out) are dropped
  delete from core.link_staff l where l.account_id = p_account
     and (l.school_id not in (select core.account_schools(p_account)) or l.hr_org not in (select core.account_orgs(p_account, 'hr')));
  get diagnostics n_dropped = row_count;
  for r in select l.id, l.hr_org, l.employee_id, l.employee_code, l.staff_id from core.link_staff l where l.account_id = p_account loop
    if hr.link_employee_snapshot(r.hr_org, r.employee_id) is null then
      v_id := hr.link_employee_by_code(r.hr_org, r.employee_code);
      if v_id is not null and not exists (select 1 from core.link_staff x where x.hr_org = r.hr_org and x.employee_id = v_id) then
        update core.link_staff set employee_id = v_id where id = r.id;
        perform public.link_hr_staff_apply(r.staff_id, hr.link_employee_snapshot(r.hr_org, v_id));
        n_fixed := n_fixed + 1;
      else
        delete from core.link_staff where id = r.id;
        n_dropped := n_dropped + 1;
      end if;
    end if;
  end loop;
  delete from core.link_staff_offer o where o.account_id = p_account and o.status = 'pending' and o.direction = 'to_campustwin'
     and hr.link_employee_snapshot(o.hr_org, o.employee_id) is null;
  delete from core.link_department d where d.account_id = p_account
     and (d.school_id not in (select core.account_schools(p_account)) or d.hr_org not in (select core.account_orgs(p_account, 'hr'))
          or not exists (select 1 from hr.link_roster_departments(d.hr_org) x where x = d.hr_department_id));
  return jsonb_build_object('relinked', n_fixed, 'dropped', n_dropped);
end $$;

create or replace function hr.link_roster_departments(p_org uuid) returns setof bigint
language sql stable security definer set search_path = '' as $$
  select d.id from hr.department d where d.org_id = p_org
$$;

revoke all on function hr.link_away(uuid, bigint, date), public.link_hr_leave_guard(), hr.link_employee_by_code(uuid, text),
  core.link_staff_tidy(uuid), hr.link_roster_departments(uuid) from public, anon, authenticated, service_role;
revoke all on function public.link_staff_me() from public, anon;
grant execute on function public.link_staff_me() to authenticated;

commit;
notify pgrst, 'reload schema';
