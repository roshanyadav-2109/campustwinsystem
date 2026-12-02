-- 0711 Eternity HR ease of use, follow-ups approved by the owner. No new business rules.
--
-- 1. hr.register_day_plan(org, day): who is expected at work that day (work, holiday or
--    week-off by each person's own shift, roster and holiday calendar, from hr.day_plan),
--    only for employees the caller may see. The attendance register uses it in place of
--    its old organisation-holiday read, so "Not marked" and "Mark the rest present" count
--    only people expected to work.
-- 2. hr.payroll_save_many(rows): the Statutory details grid's single "Save changes". Each
--    row goes through the existing hr.payroll_save_ids and hr.set_pay_option, which repeat
--    every permission and format check; a refused row is skipped and named, the rest save.

begin;

create or replace function hr.register_day_plan(p_org uuid, p_day date)
returns table (employee_id bigint, plan text, holiday_name text)
language sql stable security definer set search_path = '' as $$
  select dp.employee_id, dp.plan, dp.holiday_name
  from hr.day_plan(p_org, p_day, p_day, null) dp
  where auth.uid() is not null
    and dp.day = p_day
    and hr.can_see_employee(p_org, dp.employee_id)
$$;
revoke all on function hr.register_day_plan(uuid, date) from public, anon;
grant execute on function hr.register_day_plan(uuid, date) to authenticated;

create or replace function hr.payroll_save_many(p_rows jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r jsonb; v_emp bigint; v_done int := 0; v_failed jsonb := '[]'::jsonb; o jsonb;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then
    raise exception 'Nothing has changed.';
  end if;
  if jsonb_array_length(p_rows) > 300 then
    raise exception 'Save up to 300 people at a time.';
  end if;
  for r in select value from jsonb_array_elements(p_rows) loop
    v_emp := case when (r ->> 'employee') ~ '^\d{1,18}$' then (r ->> 'employee')::bigint end;
    begin
      if v_emp is null then raise exception 'Employee not found'; end if;
      if r ? 'ids' then
        perform hr.payroll_save_ids(v_emp, r -> 'ids');
      end if;
      if r ? 'opt' then
        o := r -> 'opt';
        perform hr.set_pay_option(v_emp, o ->> 'currency', nullif(o ->> 'frequency', ''),
          case when (o ->> 'fx') ~ '^\d+(\.\d+)?$' then (o ->> 'fx')::numeric end,
          coalesce((o ->> 'esi_disability')::boolean, false));
      end if;
      v_done := v_done + 1;
    exception when others then
      v_failed := v_failed || jsonb_build_object('employee', v_emp, 'error', sqlerrm);
    end;
  end loop;
  return jsonb_build_object('done', v_done, 'failed', v_failed);
end $$;
revoke all on function hr.payroll_save_many(jsonb) from public, anon;
grant execute on function hr.payroll_save_many(jsonb) to authenticated;

notify pgrst, 'reload schema';

commit;
