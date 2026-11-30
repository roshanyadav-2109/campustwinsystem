-- 0281: urgent HR security fixes from the Fable review (A1, A2, A3).
-- A1: save_personal let a caller with no employee row (my_employee = NULL) edit any org's employee.
-- A2: stat_post / stat_unpost are internal to approve_run / reverse_run; callers must not reach them directly.
-- A3: hr.team writes let an account admin make themselves HR Head, unlogged and unrevocable.
create or replace function hr.save_personal(p_employee bigint, p_data jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare e hr.employee; v text;
begin
  select * into e from hr.employee where id = p_employee;
  if not found or not (hr.can_edit_records(e.org_id) or coalesce(p_employee = hr.my_employee(e.org_id), false)) then
    raise exception 'You cannot change these details';
  end if;
  if p_data ? 'phone' and char_length(coalesce(p_data->>'phone', '')) > 20 then raise exception 'The phone number is too long'; end if;
  if p_data ? 'personal_email' and nullif(btrim(p_data->>'personal_email'), '') is not null
     and btrim(p_data->>'personal_email') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'The personal email does not look right'; end if;
  if p_data ? 'blood_group' and nullif(btrim(p_data->>'blood_group'), '') is not null
     and upper(btrim(p_data->>'blood_group')) not in ('A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-') then raise exception 'Choose a blood group from the list'; end if;
  if p_data ? 'marital_status' and nullif(btrim(p_data->>'marital_status'), '') is not null
     and lower(btrim(p_data->>'marital_status')) not in ('single', 'married', 'widowed', 'divorced', 'separated') then raise exception 'Choose a marital status from the list'; end if;
  if p_data ? 'pincode' and nullif(btrim(p_data->>'pincode'), '') is not null
     and btrim(p_data->>'pincode') !~ '^\d{6}$' then raise exception 'The pincode must be 6 digits'; end if;
  if p_data ? 'address_current' and char_length(coalesce(p_data->>'address_current', '')) > 400 then raise exception 'The address is too long'; end if;
  if p_data ? 'address_permanent' and char_length(coalesce(p_data->>'address_permanent', '')) > 400 then raise exception 'The address is too long'; end if;
  if p_data ? 'emergency_phone' and char_length(coalesce(p_data->>'emergency_phone', '')) > 20 then raise exception 'The emergency phone is too long'; end if;

  update hr.employee set
    phone          = case when p_data ? 'phone' then nullif(btrim(p_data->>'phone'), '') else phone end,
    personal_email = case when p_data ? 'personal_email' then lower(nullif(btrim(p_data->>'personal_email'), '')) else personal_email end,
    blood_group    = case when p_data ? 'blood_group' then upper(nullif(btrim(p_data->>'blood_group'), '')) else blood_group end,
    marital_status = case when p_data ? 'marital_status' then lower(nullif(btrim(p_data->>'marital_status'), '')) else marital_status end
  where id = p_employee;

  insert into hr.employee_private (org_id, employee_id) values (e.org_id, e.id) on conflict do nothing;
  update hr.employee_private set
    address_current    = case when p_data ? 'address_current' then nullif(btrim(p_data->>'address_current'), '') else address_current end,
    address_permanent  = case when p_data ? 'address_permanent' then nullif(btrim(p_data->>'address_permanent'), '') else address_permanent end,
    pincode            = case when p_data ? 'pincode' then nullif(btrim(p_data->>'pincode'), '') else pincode end,
    emergency_name     = case when p_data ? 'emergency_name' then nullif(btrim(p_data->>'emergency_name'), '') else emergency_name end,
    emergency_phone    = case when p_data ? 'emergency_phone' then nullif(btrim(p_data->>'emergency_phone'), '') else emergency_phone end,
    emergency_relation = case when p_data ? 'emergency_relation' then nullif(btrim(p_data->>'emergency_relation'), '') else emergency_relation end,
    updated_at = now(), updated_by = auth.uid()
  where employee_id = p_employee;
end $$;

revoke execute on function hr.stat_post(uuid, date, bigint, jsonb, numeric, numeric) from authenticated, anon, public;
revoke execute on function hr.stat_unpost(uuid, date) from authenticated, anon, public;
drop policy if exists team_write on hr.team;
revoke insert, update, delete on hr.team from authenticated, anon;
