-- 1084: an HR person cannot write in their own service book (confirm, promote or give an increment to themselves). Another HR
-- person or the HR head does. Found while building the probation review (1096). Only the one check is new.

create or replace function hr.add_service_event(p_employee bigint, p_kind text, p_effective date, p_title text DEFAULT NULL::text, p_note text DEFAULT NULL::text, p_from text DEFAULT NULL::text, p_to text DEFAULT NULL::text, p_until date DEFAULT NULL::date, p_order_ref text DEFAULT NULL::text, p_designation bigint DEFAULT NULL::bigint, p_department bigint DEFAULT NULL::bigint, p_location bigint DEFAULT NULL::bigint)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare e hr.employee; v_id bigint; v_from text := nullif(btrim(p_from), ''); v_to text := nullif(btrim(p_to), ''); v_later boolean := p_effective > hr.today();
begin
  select * into e from hr.employee where id = p_employee for update;
  if not found or not hr.can_edit_records(e.org_id) then raise exception 'You cannot add to this service book'; end if;
  if hr._is_me(e.org_id, e.id) then raise exception 'You cannot add to your own service book. Ask another HR person.'; end if; -- 1084
  if p_kind is null or p_kind not in ('probation_extended', 'confirmed', 'transferred', 'promoted', 'increment', 'pay_revised',
       'leave_without_pay', 'suspended', 'reinstated', 'warning', 'punishment', 'award', 'left', 'note') then
    raise exception 'Choose what kind of entry this is';
  end if;
  if p_effective is null then raise exception 'Choose the date it takes effect'; end if;
  if p_kind = 'left' then   -- 0662: leaving goes through a separation (clearance, settlement, roles, CampusTwin access)
    raise exception 'Record leaving from Separations (resignation, termination, retirement, death), so clearance and the final settlement follow';
  end if;
  if p_kind = 'suspended' then   -- 0663: suspension pay follows the dates
    if exists (select 1 from hr.suspension sp where sp.employee_id = e.id and sp.to_date is null) then raise exception 'This person is already under suspension'; end if;
    insert into hr.suspension (org_id, employee_id, from_date, order_ref) values (e.org_id, e.id, p_effective, nullif(btrim(p_order_ref), ''));
  elsif p_kind = 'reinstated' then
    update hr.suspension set to_date = p_effective - 1 where employee_id = e.id and to_date is null and from_date <= p_effective;
    if not found then raise exception 'This person is not under suspension (or the date is before the suspension)'; end if;
  end if;
  if p_until is not null and p_until < p_effective then raise exception 'The end date cannot be before the start date'; end if;
  if p_kind = 'leave_without_pay' and p_until is null then
    raise exception 'Give the last day of the leave without pay';
  end if;

  if p_kind = 'confirmed' then
    update hr.employee set confirmation_date = p_effective,
           employment_type = case when employment_type = 'probation' then 'permanent' else employment_type end
     where id = e.id;
  elsif p_kind = 'probation_extended' then
    if p_until is null then raise exception 'Give the new probation end date'; end if;
    update hr.employee set probation_end = p_until where id = e.id;
  elsif p_kind = 'promoted' and p_designation is not null then
    select coalesce(v_from, (select d.name from hr.designation d where d.id = e.designation_id)) into v_from;
    select coalesce(v_to, (select d.name from hr.designation d where d.org_id = e.org_id and d.id = p_designation)) into v_to;
    if not v_later then update hr.employee set designation_id = p_designation where id = e.id; end if;   -- 0663: a later date is applied on that day
  elsif p_kind = 'transferred' and (p_department is not null or p_location is not null) then
    select coalesce(v_from, concat_ws(', ',
        (select d.name from hr.department d where d.id = e.department_id),
        (select l.name from hr.location l where l.id = e.location_id))) into v_from;
    select coalesce(v_to, concat_ws(', ',
        (select d.name from hr.department d where d.org_id = e.org_id and d.id = coalesce(p_department, e.department_id)),
        (select l.name from hr.location l where l.org_id = e.org_id and l.id = coalesce(p_location, e.location_id)))) into v_to;
    if not v_later then
      update hr.employee set department_id = coalesce(p_department, department_id), location_id = coalesce(p_location, location_id) where id = e.id;
      perform hr._move_holiday_list(e.id, e.location_id, coalesce(p_location, e.location_id));
    end if;
  elsif p_kind = 'left' then
    update hr.employee set status = 'left', date_of_leaving = p_effective where id = e.id;
  end if;

  insert into hr.service_event (org_id, employee_id, kind, effective_on, until_on, title, note, from_value, to_value, order_ref)
  values (e.org_id, e.id, p_kind, p_effective, p_until, nullif(btrim(p_title), ''), nullif(btrim(p_note), ''), v_from, v_to, nullif(btrim(p_order_ref), ''))
  returning id into v_id;
  if v_later and ((p_kind = 'promoted' and p_designation is not null) or (p_kind = 'transferred' and (p_department is not null or p_location is not null))) then
    insert into hr.scheduled_change (org_id, employee_id, service_event_id, effective_on, designation_id, department_id, location_id)
    values (e.org_id, e.id, v_id, p_effective, case when p_kind = 'promoted' then p_designation end,
            case when p_kind = 'transferred' then p_department end, case when p_kind = 'transferred' then p_location end);
  end if;
  return v_id;
end $function$;
