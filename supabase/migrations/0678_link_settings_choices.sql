-- 0678 Links: what CampusTwin's Settings > Linked products needs to show the new link settings (0614): the account's campuses
-- and Eternity HR's holiday calendars, so the head or ERP coordinator can choose "for students too" and a calendar per campus.
-- Only for a person who may manage links at the current campus (core.link_can_manage), and only while the link is on.

begin;

create or replace function public.link_holiday_choices() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := (select s.org_id from public.school s where s.id = public.current_school_id()); v_acc uuid;
begin
  if not core.link_can_manage('campustwin', v_org) then return null; end if;
  v_acc := core.account_of_org(v_org);
  if not core.link_on(v_acc, 'campustwin_hr_holidays') then return null; end if;
  return jsonb_build_object(
    'campuses', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name) order by s.name)
                            from public.school s where s.id in (select core.account_schools(v_acc))), '[]'::jsonb),
    'calendars', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'is_default', c.is_default) order by c.is_default desc, c.name)
                             from hr.holiday_calendar c where c.org_id in (select core.account_orgs(v_acc, 'hr'))), '[]'::jsonb));
end $$;
revoke all on function public.link_holiday_choices() from public, anon;
grant execute on function public.link_holiday_choices() to authenticated;

commit;
