-- 0263b: an ERP coordinator never gives the Management (head) role, even before
-- the institution has a head (that stays with the office, principal or head).
-- Rebased on 0263's app.erp_staff_guard.
create or replace function app.erp_staff_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if app.my_staff_id() is null or coalesce(app.is_admin_scope(), false) or coalesce(app.is_management(), false)
     or not coalesce(app.is_erp_coordinator(), false) then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.id = app.my_staff_id()
     and (new.role is distinct from old.role or new.transport_head is distinct from old.transport_head
          or new.medical_officer is distinct from old.medical_officer or new.erp_coordinator is distinct from old.erp_coordinator
          or new.left_on is distinct from old.left_on) then
    raise exception 'You can''t change your own role or responsibilities. Ask the office or the principal.' using errcode = 'P0001';
  end if;
  if new.erp_coordinator is distinct from (case when tg_op = 'UPDATE' then old.erp_coordinator else false end) then
    raise exception 'Only the office, the principal or the head can choose the ERP coordinator.' using errcode = 'P0001';
  end if;
  if new.role = 'management' and (tg_op = 'INSERT' or old.role is distinct from 'management') then
    raise exception 'Only the office, the principal or the head can give the Management role.' using errcode = 'P0001';
  end if;
  if tg_op = 'UPDATE' and old.role = 'management' and new.role is distinct from old.role then
    raise exception 'Only the head can change who holds the Management role.' using errcode = 'P0001';
  end if;
  return new;
end $$;
