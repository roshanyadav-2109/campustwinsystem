-- 0645 Fees: once a class has been billed for the year, its fee amounts change only by the finance head (or another
-- approver who can edit fees); the office sees a plain refusal. Bills already raised never change (as before).
-- Conditions check 03-fees-money.md, section 1.
create or replace function fees._class_billed(p_year bigint, p_class bigint)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from fees.fee_invoice i join public.section s on s.id = i.section_id
                 where i.academic_year_id = p_year and s.class_id = p_class and i.status <> 'cancelled');
$$;
revoke all on function fees._class_billed(bigint, bigint) from public, anon;
grant execute on function fees._class_billed(bigint, bigint) to authenticated;

create or replace function fees.structure_guard()
returns trigger language plpgsql set search_path = '' as $$
declare r record;
begin
  if coalesce(current_setting('fees.internal', true), '') = '1' or current_user not in ('authenticated', 'anon') then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  r := case when tg_op = 'DELETE' then old else new end;
  if tg_op = 'UPDATE' and new.amount is not distinct from old.amount and new.class_id = old.class_id and new.academic_year_id = old.academic_year_id then
    return new;
  end if;
  if fees._class_billed(r.academic_year_id, r.class_id) and not fees.is_approver() then
    raise exception 'This class has already been billed this year, so its fee amounts can be changed only by the finance head. New amounts apply to bills raised later';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
grant execute on function fees.structure_guard() to authenticated;
drop trigger if exists trg_a_fee_structure_guard on fees.fee_structure;
create trigger trg_a_fee_structure_guard before insert or update or delete on fees.fee_structure for each row execute function fees.structure_guard();
