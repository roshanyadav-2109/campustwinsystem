-- 1138 Eternity Operations: short messages on a room or equipment booking (27 December 2026).
-- Two sides only: the person the booking is for, and the people who approve it (the zone's facilities staff and heads).
-- A weekly or monthly booking is one request, so its dates share one set of messages. Writing stops when the booking is over.
-- New table and functions only. Not put in the change log, which other people can read.
create table if not exists ops.booking_message (
  id          bigint generated always as identity primary key,
  school_id   bigint not null references public.school(id) on delete cascade,
  series_id   uuid not null,
  booking_id  bigint not null references ops.facility_booking(id) on delete cascade,
  by_staff_id bigint not null references public.staff(id) on delete cascade,
  from_desk   boolean not null,
  body        text not null check (char_length(btrim(body)) between 1 and 600),
  created_at  timestamptz not null default now()
);
create index if not exists booking_message_series on ops.booking_message (series_id, id);
create index if not exists booking_message_booking on ops.booking_message (booking_id);
alter table ops.booking_message enable row level security;
drop policy if exists tenant_isolation on ops.booking_message;
create policy tenant_isolation on ops.booking_message as restrictive for all to authenticated
  using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()));
-- read and written only through the two functions below
revoke all on ops.booking_message from public, anon, authenticated;
grant all on ops.booking_message to service_role;

-- the messages of these bookings, only those where the signed-in person is one of the two sides
create or replace function public.ops_booking_messages(p_ids bigint[])
returns table (booking_id bigint, id bigint, name text, from_desk boolean, mine boolean, body text, at timestamptz)
language sql stable security definer set search_path = '' as $$
  select b.id, m.id, s.full_name, m.from_desk, m.by_staff_id = app.my_staff_id(), m.body, m.created_at
    from ops.facility_booking b
    join ops.booking_message m on m.series_id = b.series_id and m.school_id = b.school_id
    join public.staff s on s.id = m.by_staff_id
   where b.id = any (p_ids[1:300]) and b.school_id = public.current_school_id() and coalesce(app.not_device(), false)
     and (b.by_staff_id = app.my_staff_id() or app.ops_in_unit(b.unit_id, 'staff'))
   order by b.id, m.id;
$$;

create or replace function public.ops_booking_message_add(p_booking bigint, p_body text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare b ops.facility_booking; v_me bigint := app.my_staff_id(); v_body text := btrim(coalesce(p_body, ''));
  v_asked boolean; v_room text; v_on text; v_id bigint;
begin
  select * into b from ops.facility_booking where id = p_booking and school_id = public.current_school_id();
  v_asked := coalesce(b.by_staff_id = v_me, false);
  if b.id is null or v_me is null or not coalesce(app.not_device(), false) or not (v_asked or coalesce(app.ops_in_unit(b.unit_id, 'staff'), false)) then
    raise exception 'Only the person who asked and the facilities desk can write here';
  end if;
  if not exists (select 1 from ops.facility_booking x where x.series_id = b.series_id and x.school_id = b.school_id
                   and x.status in ('requested', 'approved') and x.ends_at > now()) then
    raise exception 'This booking is over, so no more messages can be sent';
  end if;
  if char_length(v_body) not between 1 and 600 then raise exception 'Write a message of up to 600 letters'; end if;
  if (select count(*) from ops.booking_message m where m.series_id = b.series_id and m.by_staff_id = v_me and m.created_at > now() - interval '1 day') >= 30 then
    raise exception 'That is enough messages for today on this booking';
  end if;
  insert into ops.booking_message (school_id, series_id, booking_id, by_staff_id, from_desk, body)
  values (b.school_id, b.series_id, b.id, v_me, not v_asked, v_body) returning id into v_id;
  select f.name into v_room from ops.facility f where f.id = b.facility_id;
  v_on := to_char(b.starts_at at time zone 'Asia/Kolkata', 'DD Mon YYYY');
  if v_asked then
    perform app._fac_tell_unit(b.unit_id, true, 'facility_booking', 'fb-msg:' || v_id, 'Message about ' || v_room,
      app._fac_name() || ' on the booking of ' || v_on || ': ' || left(v_body, 200),
      case when b.status = 'requested' then '/ops/facilities/approvals' else '/ops/facilities/bookings?day=' || to_char(b.starts_at at time zone 'Asia/Kolkata', 'YYYY-MM-DD') end);
  else
    perform public.notify_safe(b.school_id, 'facility_booking', 'fb-msg:' || v_id, null, b.by_staff_id, null, '{}'::jsonb, 'Message about ' || v_room,
      app._fac_name() || ' on your booking of ' || v_on || ': ' || left(v_body, 200), '/dashboard/facilities');
  end if;
  return v_id;
end $$;
revoke all on function public.ops_booking_messages(bigint[]), public.ops_booking_message_add(bigint, text) from public, anon;
grant execute on function public.ops_booking_messages(bigint[]), public.ops_booking_message_add(bigint, text) to authenticated;

notify pgrst, 'reload schema';
