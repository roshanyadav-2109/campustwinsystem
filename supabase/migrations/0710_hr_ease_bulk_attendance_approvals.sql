-- 0710 Eternity HR ease of use: two bulk actions, no new business rules.
--
-- 1. hr.mark_rest_present(org, day): the attendance register's "Mark the rest present".
--    Inserts 'present' (source 'manual', as the per-row Save does) only for people with
--    no row that day. Never overwrites a punch or a self check-in. It skips people on
--    approved leave, on a holiday or week-off by their own plan (hr.day_plan), people who
--    have not joined yet or have left, and the caller (HR cannot mark their own attendance:
--    the no_self_write trigger does not see a definer call, so the rule is repeated here).
--    HR admins only, like the attendance_write policy. Read-only accounts are still stopped
--    by the write_guard trigger.
-- 2. hr.decide_many(items, approve, note): decide several inbox items in one call. Each item
--    goes through the existing hr.decide_leave / decide_regularisation / decide_comp_off,
--    which repeat every permission and balance check, so a refused item is skipped and
--    reported while the rest go through.

begin;

create or replace function hr.mark_rest_present(p_org uuid, p_day date)
returns integer
language plpgsql security definer set search_path = '' as $$
declare v_n int;
begin
  if not hr.is_admin(p_org) then
    raise exception 'Only HR admins can mark attendance.';
  end if;
  if p_day is null or p_day > hr.today() then
    raise exception 'Choose today or an earlier day.';
  end if;
  insert into hr.attendance (org_id, employee_id, day, status, source)
  select p_org, e.id, p_day, 'present', 'manual'
  from hr.employee e
  join hr.day_plan(p_org, p_day, p_day, null) dp on dp.employee_id = e.id and dp.day = p_day
  where e.org_id = p_org
    and e.status <> 'left'
    and (e.date_of_joining is null or e.date_of_joining <= p_day)
    and (e.date_of_leaving is null or e.date_of_leaving >= p_day)
    and dp.plan = 'work'
    and not hr._is_me(p_org, e.id)
    and not exists (select 1 from hr.attendance a where a.employee_id = e.id and a.day = p_day)
    and not exists (
      select 1 from hr.leave_request l
      where l.org_id = p_org and l.employee_id = e.id and l.status = 'approved'
        and l.from_date <= p_day and l.to_date >= p_day)
  on conflict (employee_id, day) do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end $$;
revoke all on function hr.mark_rest_present(uuid, date) from public, anon;
grant execute on function hr.mark_rest_present(uuid, date) to authenticated;

create or replace function hr.decide_many(p_items jsonb, p_approve boolean, p_note text default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  it jsonb; v_kind text; v_id bigint; v_done int := 0; v_failed jsonb := '[]'::jsonb;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Choose at least one request.';
  end if;
  if jsonb_array_length(p_items) > 100 then
    raise exception 'Choose up to 100 requests at a time.';
  end if;
  if p_note is not null and length(p_note) > 500 then
    raise exception 'Keep the note under 500 characters.';
  end if;
  for it in select value from jsonb_array_elements(p_items) loop
    v_kind := it ->> 'kind';
    v_id := case when (it ->> 'id') ~ '^\d{1,18}$' then (it ->> 'id')::bigint end;
    begin
      if v_id is null then raise exception 'Request not found'; end if;
      if v_kind = 'leave' then
        perform hr.decide_leave(v_id, p_approve, p_note);
      elsif v_kind = 'fix' then
        perform hr.decide_regularisation(v_id, p_approve, p_note);
      elsif v_kind = 'comp_off' then
        perform hr.decide_comp_off(v_id, p_approve, p_note);
      else
        raise exception 'Unknown request kind';
      end if;
      v_done := v_done + 1;
    exception when others then
      v_failed := v_failed || jsonb_build_object('kind', v_kind, 'id', v_id, 'error', sqlerrm);
    end;
  end loop;
  return jsonb_build_object('done', v_done, 'failed', v_failed);
end $$;
revoke all on function hr.decide_many(jsonb, boolean, text) from public, anon;
grant execute on function hr.decide_many(jsonb, boolean, text) to authenticated;

notify pgrst, 'reload schema';

commit;
