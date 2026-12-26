-- 1129 Eternity Operations: equipment on the booking system, and working hours of a room (27 December 2026).
-- A projector, camera or lab kit is a facility row marked as equipment, so it has the same booking, approval and
-- no-double-booking rules; the desk also gives it out and takes it back with a note. A room can have opening hours that a
-- new booking must keep. Only new columns, triggers and functions: existing rows and functions behave as before.
alter table ops.facility add column if not exists is_equipment boolean not null default false;
alter table ops.facility add column if not exists open_from time;
alter table ops.facility add column if not exists open_to time;
alter table ops.facility drop constraint if exists facility_hours_check;
alter table ops.facility add constraint facility_hours_check check ((open_from is null) = (open_to is null) and (open_from is null or open_to > open_from));

alter table ops.facility_booking add column if not exists issued_at timestamptz;
alter table ops.facility_booking add column if not exists issued_by bigint references public.staff(id) on delete set null;
alter table ops.facility_booking add column if not exists issue_note text check (char_length(issue_note) <= 300);
alter table ops.facility_booking add column if not exists returned_at timestamptz;
alter table ops.facility_booking add column if not exists returned_by bigint references public.staff(id) on delete set null;
alter table ops.facility_booking add column if not exists return_note text check (char_length(return_note) <= 300);

create or replace function app.fac_booking_rules() returns trigger
language plpgsql security definer set search_path = '' as $$
declare f record; s timestamp; e timestamp;
begin
  if tg_op = 'UPDATE' then
    if old.issued_at is not null and old.returned_at is null and new.status in ('cancelled', 'declined') and new.status is distinct from old.status then
      raise exception 'This equipment is given out. Take it back first';
    end if;
    return new;
  end if;
  select name, open_from, open_to into f from ops.facility where id = new.facility_id;
  if f.open_from is not null and new.status in ('requested', 'approved') then
    s := new.starts_at at time zone 'Asia/Kolkata'; e := new.ends_at at time zone 'Asia/Kolkata';
    if s::date <> e::date or s::time < f.open_from or e::time > f.open_to then
      raise exception '% is open from % to %', f.name, to_char(f.open_from, 'HH24:MI'), to_char(f.open_to, 'HH24:MI');
    end if;
  end if;
  return new;
end $$;
revoke all on function app.fac_booking_rules() from public, anon;
drop trigger if exists trg_fac_booking_rules on ops.facility_booking;
create trigger trg_fac_booking_rules before insert or update of status on ops.facility_booking for each row execute function app.fac_booking_rules();

create or replace function public.ops_booking_issue(p_id bigint, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare b ops.facility_booking; f ops.facility;
begin
  select * into b from ops.facility_booking where id = p_id and school_id = public.current_school_id() for update;
  select * into f from ops.facility where id = b.facility_id;
  if b.id is null or not coalesce(app.ops_in_unit(f.zone_unit_id, 'staff'), false) then raise exception 'Only the facilities desk can do this'; end if;
  if not f.is_equipment then raise exception 'Only equipment is given out'; end if;
  if b.status <> 'approved' or b.issued_at is not null then raise exception 'This booking cannot be given out'; end if;
  if now() < b.starts_at - interval '1 day' or now() > b.ends_at then raise exception 'Give it out from the day before until the booking ends'; end if;
  if exists (select 1 from ops.facility_booking x where x.facility_id = f.id and x.issued_at is not null and x.returned_at is null) then
    raise exception '% is still out. Take it back first', f.name;
  end if;
  update ops.facility_booking set issued_at = now(), issued_by = app.my_staff_id(), issue_note = left(nullif(btrim(p_note), ''), 300) where id = b.id;
end $$;

create or replace function public.ops_booking_return(p_id bigint, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare b ops.facility_booking; f ops.facility;
begin
  select * into b from ops.facility_booking where id = p_id and school_id = public.current_school_id() for update;
  select * into f from ops.facility where id = b.facility_id;
  if b.id is null or not coalesce(app.ops_in_unit(f.zone_unit_id, 'staff'), false) then raise exception 'Only the facilities desk can do this'; end if;
  if b.issued_at is null or b.returned_at is not null then raise exception 'This is not given out'; end if;
  update ops.facility_booking set returned_at = now(), returned_by = app.my_staff_id(), return_note = left(nullif(btrim(p_note), ''), 300) where id = b.id;
end $$;
revoke all on function public.ops_booking_issue(bigint, text), public.ops_booking_return(bigint, text) from public, anon;
grant execute on function public.ops_booking_issue(bigint, text), public.ops_booking_return(bigint, text) to authenticated;

notify pgrst, 'reload schema';
