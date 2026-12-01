-- Eternity Alumni, package C (2/3): events, ticket types, registrations, waitlist, check-in, reunions, public event page.
--
-- alum.event grows (kind, chapter, public page slug, registration window, reunion batch). Registrations replace the old
-- going/not going RSVP (old rows are copied over; alum.rsvp stays as a mirror so older screens keep working).
-- Seats are counted in the database under a row lock on the event: confirmed seats plus unexpired payment holds.
-- Free tickets confirm at once; paid tickets wait for the payment hooks of package D (0366b registers them), and are
-- offered only while the office has switched paid tickets on. Nothing here holds money.
begin;

-- ------------------------------------------------------------------ community settings (own table; office admin writes)
create table if not exists alum.community_setting (
  org_id             uuid primary key references core.organisation(id) on delete cascade,
  paid_tickets       boolean not null default false,
  guest_registration boolean not null default true,
  jobs_auto_approve  boolean not null default false,
  mentoring_on       boolean not null default true,
  updated_at         timestamptz not null default now()
);
alter table alum.community_setting enable row level security;
drop policy if exists community_setting_read on alum.community_setting;
create policy community_setting_read on alum.community_setting for select to authenticated using (alum.role(org_id) is not null);
drop policy if exists community_setting_ins on alum.community_setting;
create policy community_setting_ins on alum.community_setting for insert to authenticated with check (alum.has_role(org_id, 'office_admin'));
drop policy if exists community_setting_upd on alum.community_setting;
create policy community_setting_upd on alum.community_setting for update to authenticated using (alum.has_role(org_id, 'office_admin')) with check (alum.has_role(org_id, 'office_admin'));
grant select, insert, update on alum.community_setting to authenticated;
grant all on alum.community_setting to service_role;

-- ------------------------------------------------------------------ event columns
alter table alum.event
  add column if not exists kind            text not null default 'meetup',
  add column if not exists chapter_id      bigint,
  add column if not exists slug            text,
  add column if not exists visibility      text not null default 'members',
  add column if not exists ends_at         timestamptz,
  add column if not exists reg_opens_at    timestamptz,
  add column if not exists reg_closes_at   timestamptz,
  add column if not exists batch_year      smallint,
  add column if not exists waitlist        boolean not null default true,
  add column if not exists max_guests      integer not null default 0,
  add column if not exists reminded_at     timestamptz;
do $c$
begin
  alter table alum.event drop constraint if exists event_status_check;
  alter table alum.event add constraint event_status_check check (status in ('draft', 'published', 'cancelled'));
  begin alter table alum.event add constraint event_kind_check check (kind in ('meetup', 'reunion', 'webinar', 'campus_visit', 'association_meeting', 'guest_lecture')); exception when duplicate_object then null; end;
  begin alter table alum.event add constraint event_visibility_check check (visibility in ('members', 'chapter', 'public')); exception when duplicate_object then null; end;
  begin alter table alum.event add constraint event_guests_check check (max_guests between 0 and 10); exception when duplicate_object then null; end;
  begin alter table alum.event add constraint event_batch_check check (batch_year is null or batch_year between 1900 and 2100); exception when duplicate_object then null; end;
  begin alter table alum.event add constraint event_window_check check (ends_at is null or ends_at > starts_at); exception when duplicate_object then null; end;
  begin alter table alum.event add constraint event_chapter_vis_check check (visibility <> 'chapter' or chapter_id is not null); exception when duplicate_object then null; end;
  begin alter table alum.event add constraint event_chapter_fk foreign key (org_id, chapter_id) references alum.chapter (org_id, id) on delete set null (chapter_id); exception when duplicate_object then null; end;
end $c$;
create unique index if not exists event_slug_key on alum.event (slug) where slug is not null;
create index if not exists event_org_start on alum.event (org_id, starts_at desc);
create index if not exists event_org_chapter on alum.event (org_id, chapter_id) where chapter_id is not null;

create table if not exists alum.ticket_type (
  id            bigint generated always as identity primary key,
  org_id        uuid not null references core.organisation(id) on delete cascade,
  event_id      bigint not null,
  name          text not null check (char_length(btrim(name)) between 1 and 80),
  price         numeric(12,2) not null default 0 check (price >= 0 and price <= 1000000),
  qty           integer check (qty is null or qty > 0),
  member_only   boolean not null default true,
  sale_ends_at  timestamptz,
  position      integer not null default 0,
  active        boolean not null default true,
  created_at    timestamptz not null default now(),
  unique (org_id, id),
  foreign key (org_id, event_id) references alum.event (org_id, id) on delete cascade
);
create index if not exists ticket_type_event on alum.ticket_type (org_id, event_id, position);

create table if not exists alum.registration (
  id             bigint generated always as identity primary key,
  org_id         uuid not null references core.organisation(id) on delete cascade,
  event_id       bigint not null,
  member_id      bigint,
  guest_name     text check (guest_name is null or char_length(btrim(guest_name)) between 1 and 120),
  guest_email    text check (guest_email is null or guest_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  guest_phone    text check (guest_phone is null or char_length(guest_phone) <= 20),
  ticket_type_id bigint,
  guests         integer not null default 0 check (guests between 0 and 10),
  status         text not null default 'confirmed' check (status in ('pending_payment', 'confirmed', 'waitlisted', 'cancelled')),
  amount_due     numeric(12,2) not null default 0 check (amount_due >= 0),
  hold_until     timestamptz,
  qr_token       text not null default replace(gen_random_uuid()::text, '-', '') unique,
  payment_id     bigint,
  paid_at        timestamptz,
  refund_due     boolean not null default false,
  cancel_reason  text check (cancel_reason is null or char_length(cancel_reason) <= 300),
  cancelled_at   timestamptz,
  checked_in_at  timestamptz,
  checked_in_by  uuid,
  created_at     timestamptz not null default now(),
  unique (org_id, id),
  check ((member_id is not null) <> (guest_email is not null)),
  foreign key (org_id, event_id) references alum.event (org_id, id) on delete cascade,
  foreign key (org_id, member_id) references alum.member (org_id, id) on delete cascade,
  foreign key (org_id, ticket_type_id) references alum.ticket_type (org_id, id) on delete restrict
);
create unique index if not exists registration_member_once on alum.registration (event_id, member_id) where member_id is not null and status <> 'cancelled';
create unique index if not exists registration_guest_once on alum.registration (event_id, lower(guest_email)) where guest_email is not null and status <> 'cancelled';
create index if not exists registration_event on alum.registration (org_id, event_id, status);
create index if not exists registration_member on alum.registration (org_id, member_id, status) where member_id is not null;
create index if not exists registration_hold on alum.registration (hold_until) where status = 'pending_payment';

create table if not exists alum.event_committee (
  org_id     uuid not null references core.organisation(id) on delete cascade,
  event_id   bigint not null,
  member_id  bigint not null,
  role       text not null default 'Member' check (char_length(btrim(role)) between 1 and 60),
  primary key (event_id, member_id),
  foreign key (org_id, event_id) references alum.event (org_id, id) on delete cascade,
  foreign key (org_id, member_id) references alum.member (org_id, id) on delete cascade
);

-- ------------------------------------------------------------------ event rules (slug, capacity can not drop below seats taken)
create or replace function alum._event_seats(p_event bigint) returns integer
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(1 + r.guests), 0)::int from alum.registration r
  where r.event_id = p_event and (r.status = 'confirmed' or (r.status = 'pending_payment' and r.hold_until > now()))
$$;

create or replace function alum.event_rules() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.slug is null then
      new.slug := coalesce(nullif(trim(both '-' from lower(regexp_replace(left(new.title, 40), '[^a-zA-Z0-9]+', '-', 'g'))), ''), 'event') || '-' || substr(md5(random()::text || clock_timestamp()::text), 1, 6);
    end if;
  else
    new.slug := coalesce(old.slug, new.slug);
    new.org_id := old.org_id;
    if new.capacity is not null and new.capacity < coalesce((select sum(1 + r.guests) from alum.registration r where r.event_id = new.id and r.status = 'confirmed'), 0) then
      raise exception 'The capacity cannot be lower than the seats already confirmed';
    end if;
  end if;
  if new.reg_opens_at is not null and new.reg_closes_at is not null and new.reg_closes_at <= new.reg_opens_at then
    raise exception 'Registration must close after it opens';
  end if;
  return new;
end $$;
drop trigger if exists event_rules on alum.event;
create trigger event_rules before insert or update on alum.event for each row execute function alum.event_rules();
do $s$
begin
  -- slugs for events that already exist (the trigger only fills new rows)
  update alum.event set slug = coalesce(nullif(trim(both '-' from lower(regexp_replace(left(title, 40), '[^a-zA-Z0-9]+', '-', 'g'))), ''), 'event') || '-' || substr(md5(id::text || random()::text), 1, 6)
  where slug is null;
end $s$;

-- ------------------------------------------------------------------ who may manage an event
create or replace function alum._event_admin(p_org uuid, p_event bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(alum.has_role(p_org, 'office_admin')
    or exists (select 1 from alum.event e where e.org_id = p_org and e.id = p_event and e.chapter_id is not null and alum._chapter_admin(p_org, e.chapter_id)), false)
$$;

create or replace function alum._event_visible(p_org uuid, p_chapter bigint, p_visibility text) returns boolean
language sql stable security definer set search_path = '' as $$
  select alum.role(p_org) is not null and (
    p_visibility <> 'chapter' or alum.is_office(p_org) or (p_chapter is not null and (alum._chapter_active(p_org, p_chapter) or alum._chapter_admin(p_org, p_chapter))))
$$;

-- ------------------------------------------------------------------ row security
alter table alum.ticket_type enable row level security;
alter table alum.registration enable row level security;
alter table alum.event_committee enable row level security;

drop policy if exists event_read on alum.event;
create policy event_read on alum.event for select to authenticated using (
  alum._event_admin(org_id, id) or alum.is_office(org_id)
  or (status <> 'draft' and alum._event_visible(org_id, chapter_id, visibility)));
drop policy if exists event_write on alum.event;
drop policy if exists event_ins on alum.event;
create policy event_ins on alum.event for insert to authenticated
  with check (alum.has_role(org_id, 'office_admin') or (chapter_id is not null and alum._chapter_admin(org_id, chapter_id)));
drop policy if exists event_upd on alum.event;
create policy event_upd on alum.event for update to authenticated
  using (alum._event_admin(org_id, id))
  with check (alum.has_role(org_id, 'office_admin') or (chapter_id is not null and alum._chapter_admin(org_id, chapter_id)));
drop policy if exists event_del on alum.event;
create policy event_del on alum.event for delete to authenticated using (alum._event_admin(org_id, id) and not exists (select 1 from alum.registration r where r.event_id = event.id));

drop policy if exists ticket_type_read on alum.ticket_type;
create policy ticket_type_read on alum.ticket_type for select to authenticated using (
  alum._event_admin(org_id, event_id) or (active and exists (select 1 from alum.event e where e.org_id = ticket_type.org_id and e.id = ticket_type.event_id)));
drop policy if exists ticket_type_ins on alum.ticket_type;
create policy ticket_type_ins on alum.ticket_type for insert to authenticated with check (alum._event_admin(org_id, event_id));
drop policy if exists ticket_type_upd on alum.ticket_type;
create policy ticket_type_upd on alum.ticket_type for update to authenticated using (alum._event_admin(org_id, event_id)) with check (alum._event_admin(org_id, event_id));
drop policy if exists ticket_type_del on alum.ticket_type;
create policy ticket_type_del on alum.ticket_type for delete to authenticated
  using (alum._event_admin(org_id, event_id) and not exists (select 1 from alum.registration r where r.ticket_type_id = ticket_type.id));

drop policy if exists registration_read on alum.registration;
create policy registration_read on alum.registration for select to authenticated
  using (member_id = alum.my_member(org_id) or alum._event_admin(org_id, event_id) or alum.is_office(org_id));

drop policy if exists committee_read on alum.event_committee;
create policy committee_read on alum.event_committee for select to authenticated using (alum.role(org_id) is not null);
drop policy if exists committee_ins on alum.event_committee;
create policy committee_ins on alum.event_committee for insert to authenticated with check (alum._event_admin(org_id, event_id));
drop policy if exists committee_upd on alum.event_committee;
create policy committee_upd on alum.event_committee for update to authenticated using (alum._event_admin(org_id, event_id)) with check (alum._event_admin(org_id, event_id));
drop policy if exists committee_del on alum.event_committee;
create policy committee_del on alum.event_committee for delete to authenticated using (alum._event_admin(org_id, event_id));

-- the old going / not going table: read only (a mirror kept by the registration functions)
drop policy if exists rsvp_self on alum.rsvp;
revoke insert, update, delete on alum.rsvp from authenticated;

grant select on alum.registration to authenticated;
grant select, insert, update, delete on alum.ticket_type, alum.event_committee to authenticated;
grant all on alum.ticket_type, alum.registration, alum.event_committee to service_role;

-- copy the old RSVPs over once
insert into alum.registration (org_id, event_id, member_id, status)
select r.org_id, r.event_id, r.member_id, 'confirmed' from alum.rsvp r
where r.status = 'going' and not exists (select 1 from alum.registration x where x.event_id = r.event_id and x.member_id = r.member_id and x.status <> 'cancelled');

-- ------------------------------------------------------------------ registering
create or replace function alum._mirror_rsvp(p_org uuid, p_event bigint, p_member bigint, p_going boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_member is null then return; end if;
  insert into alum.rsvp (org_id, event_id, member_id, status) values (p_org, p_event, p_member, case when p_going then 'going' else 'not_going' end)
  on conflict (event_id, member_id) do update set status = excluded.status, updated_at = now();
end $$;

-- Shared by the member and guest paths. The event row is locked by the caller.
create or replace function alum._register(p_event alum.event, p_ticket bigint, p_member bigint, p_name text, p_email text, p_phone text, p_guests int)
returns table (registration_id bigint, status text, amount_due numeric, qr_token text)
language plpgsql security definer set search_path = '' as $$
declare
  t alum.ticket_type; v_seats int; v_taken int; v_need int := 1 + coalesce(p_guests, 0); v_status text; v_amount numeric := 0; v_id bigint; v_tok text;
  v_paid boolean; v_has_types boolean;
begin
  if p_event.status <> 'published' then raise exception 'This event is not open for registration'; end if;
  if coalesce(p_event.ends_at, p_event.starts_at + interval '3 hours') < now() then raise exception 'This event has already taken place'; end if;
  if p_event.reg_opens_at is not null and p_event.reg_opens_at > now() then raise exception 'Registration has not opened yet'; end if;
  if p_event.reg_closes_at is not null and p_event.reg_closes_at < now() then raise exception 'Registration has closed'; end if;
  if coalesce(p_guests, 0) < 0 or p_guests > p_event.max_guests then
    if p_event.max_guests = 0 then raise exception 'This event does not allow guests'; end if;
    raise exception 'You can bring up to % guests', p_event.max_guests;
  end if;
  select exists (select 1 from alum.ticket_type x where x.event_id = p_event.id and x.active) into v_has_types;
  if p_ticket is not null then
    select * into t from alum.ticket_type x where x.id = p_ticket and x.event_id = p_event.id and x.active;
    if t.id is null then raise exception 'That ticket is not available'; end if;
    if t.sale_ends_at is not null and t.sale_ends_at < now() then raise exception 'Sales of this ticket have ended'; end if;
    if t.member_only and p_member is null then raise exception 'This ticket is for alumni only'; end if;
    v_amount := t.price * v_need;
  elsif v_has_types then raise exception 'Choose a ticket';
  end if;
  v_paid := v_amount > 0;
  if v_paid and not coalesce((select s.paid_tickets from alum.community_setting s where s.org_id = p_event.org_id), false) then
    raise exception 'Paid tickets are not switched on yet. Please contact the alumni office';
  end if;
  -- one live registration per person
  if (p_member is not null and exists (select 1 from alum.registration r where r.event_id = p_event.id and r.member_id = p_member and r.status <> 'cancelled'))
     or (p_email is not null and exists (select 1 from alum.registration r where r.event_id = p_event.id and lower(r.guest_email) = lower(p_email) and r.status <> 'cancelled')) then
    raise exception 'You are already registered for this event';
  end if;
  v_seats := alum._event_seats(p_event.id);
  v_status := 'confirmed';
  if p_event.capacity is not null and v_seats + v_need > p_event.capacity then v_status := 'full'; end if;
  if t.id is not null and t.qty is not null then
    select coalesce(sum(1 + r.guests), 0)::int into v_taken from alum.registration r
    where r.ticket_type_id = t.id and (r.status = 'confirmed' or (r.status = 'pending_payment' and r.hold_until > now()));
    if v_taken + v_need > t.qty then v_status := 'full'; end if;
  end if;
  if v_status = 'full' then
    if not p_event.waitlist then raise exception 'Sorry, this event is full'; end if;
    v_status := 'waitlisted';
  elsif v_paid then v_status := 'pending_payment';
  end if;
  insert into alum.registration (org_id, event_id, member_id, guest_name, guest_email, guest_phone, ticket_type_id, guests, status, amount_due, hold_until)
  values (p_event.org_id, p_event.id, p_member, case when p_member is null then btrim(p_name) end, case when p_member is null then lower(btrim(p_email)) end,
          case when p_member is null then nullif(btrim(coalesce(p_phone, '')), '') end, t.id, coalesce(p_guests, 0), v_status, v_amount,
          case when v_status = 'pending_payment' then now() + interval '30 minutes' end)
  returning id, registration.qr_token into v_id, v_tok;
  if v_status = 'confirmed' then perform alum._mirror_rsvp(p_event.org_id, p_event.id, p_member, true); end if;
  if p_member is not null then perform alum.notify(p_event.org_id, p_member, case v_status when 'confirmed' then 'event_registered' when 'waitlisted' then 'event_waitlisted' else 'event_payment_due' end, p_event.id::text); end if;
  return query select v_id, v_status, v_amount, v_tok;
end $$;

create or replace function alum.event_register(p_event bigint, p_ticket bigint default null, p_guests int default 0)
returns table (registration_id bigint, status text, amount_due numeric, qr_token text)
language plpgsql security definer set search_path = '' as $$
declare e alum.event; v_m bigint;
begin
  select * into e from alum.event where id = p_event for update;
  if e.id is null then raise exception 'Event not found'; end if;
  v_m := alum.my_member(e.org_id);
  if v_m is null then raise exception 'Only verified alumni can register'; end if;
  if not alum._event_visible(e.org_id, e.chapter_id, e.visibility) then raise exception 'This event is only for members of its group'; end if;
  return query select * from alum._register(e, p_ticket, v_m, null, null, null, p_guests);
end $$;

-- Public page: a non-member registers with a name and an email. Service role only; the Worker throttles by address.
create or replace function alum.event_register_guest(p_slug text, p_ticket bigint, p_name text, p_email text, p_phone text default null, p_guests int default 0)
returns table (registration_id bigint, status text, amount_due numeric, qr_token text)
language plpgsql security definer set search_path = '' as $$
declare e alum.event;
begin
  select * into e from alum.event where slug = p_slug for update;
  if e.id is null or e.visibility <> 'public' then raise exception 'Event not found'; end if;
  if not coalesce((select s.guest_registration from alum.community_setting s where s.org_id = e.org_id), true) then raise exception 'Guest registration is switched off'; end if;
  if char_length(btrim(coalesce(p_name, ''))) < 2 then raise exception 'Please enter your name'; end if;
  if p_email is null or p_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(p_email) > 200 then raise exception 'Please enter a valid email address'; end if;
  if (select count(*) from alum.registration r where r.event_id = e.id and r.member_id is null and r.created_at > now() - interval '1 hour') >= 100 then
    raise exception 'Too many registrations right now. Please try again later';
  end if;
  return query select * from alum._register(e, p_ticket, null, p_name, p_email, p_phone, p_guests);
end $$;

-- A seat came free (cancellation, expired hold, capacity raised): promote the waitlist in order, skipping nobody who fits.
create or replace function alum._promote_waitlist(p_event bigint) returns int
language plpgsql security definer set search_path = '' as $$
declare e alum.event; r record; v_seats int; n int := 0; v_taken int;
begin
  select * into e from alum.event where id = p_event;
  if e.id is null or e.status <> 'published' then return 0; end if;
  for r in select g.*, t.qty as tqty, t.price as tprice from alum.registration g left join alum.ticket_type t on t.id = g.ticket_type_id
           where g.event_id = p_event and g.status = 'waitlisted' order by g.created_at, g.id loop
    v_seats := alum._event_seats(p_event);
    if e.capacity is not null and v_seats + 1 + r.guests > e.capacity then continue; end if;
    if r.tqty is not null then
      select coalesce(sum(1 + x.guests), 0)::int into v_taken from alum.registration x
      where x.ticket_type_id = r.ticket_type_id and (x.status = 'confirmed' or (x.status = 'pending_payment' and x.hold_until > now()));
      if v_taken + 1 + r.guests > r.tqty then continue; end if;
    end if;
    if r.amount_due > 0 then
      update alum.registration set status = 'pending_payment', hold_until = now() + interval '24 hours' where id = r.id;
    else
      update alum.registration set status = 'confirmed' where id = r.id;
      perform alum._mirror_rsvp(r.org_id, r.event_id, r.member_id, true);
    end if;
    if r.member_id is not null then perform alum.notify(r.org_id, r.member_id, 'event_seat_free', p_event::text); end if;
    n := n + 1;
  end loop;
  return n;
end $$;

-- The person (or the office, or a guest holding the ticket token through the service role) cancels.
create or replace function alum.event_cancel_registration(p_registration bigint, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare g alum.registration; e alum.event;
begin
  select * into e from alum.event where id = (select event_id from alum.registration where id = p_registration) for update;
  select * into g from alum.registration where id = p_registration;
  if g.id is null or e.id is null then raise exception 'Registration not found'; end if;
  if not (g.member_id is not null and g.member_id = alum.my_member(g.org_id)) and not alum._event_admin(g.org_id, g.event_id) then
    raise exception 'You cannot cancel this registration';
  end if;
  if g.status = 'cancelled' then return; end if;
  update alum.registration set status = 'cancelled', cancelled_at = now(), cancel_reason = left(nullif(btrim(coalesce(p_reason, '')), ''), 300),
    refund_due = (g.payment_id is not null), hold_until = null where id = g.id;
  perform alum._mirror_rsvp(g.org_id, g.event_id, g.member_id, false);
  perform alum._promote_waitlist(g.event_id);
end $$;

-- Guest cancels with the secret ticket token (service role only).
create or replace function alum.event_cancel_by_token(p_token text) returns void
language plpgsql security definer set search_path = '' as $$
declare g alum.registration;
begin
  select * into g from alum.registration where qr_token = p_token;
  if g.id is null then raise exception 'Ticket not found'; end if;
  perform 1 from alum.event where id = g.event_id for update;
  if g.status = 'cancelled' then return; end if;
  update alum.registration set status = 'cancelled', cancelled_at = now(), cancel_reason = 'Cancelled by the guest', refund_due = (g.payment_id is not null), hold_until = null where id = g.id;
  perform alum._mirror_rsvp(g.org_id, g.event_id, g.member_id, false);
  perform alum._promote_waitlist(g.event_id);
end $$;

-- ------------------------------------------------------------------ paid tickets (called by package D's hooks, see 0366b)
-- Room left on one ticket type (null qty = unlimited), not counting one registration (the one being paid).
create or replace function alum._ticket_room(p_ticket bigint, p_need int, p_exclude bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select t.qty is null or coalesce((select sum(1 + r.guests) from alum.registration r where r.ticket_type_id = t.id and r.id <> coalesce(p_exclude, 0)
    and (r.status = 'confirmed' or (r.status = 'pending_payment' and r.hold_until > now()))), 0) + p_need <= t.qty
  from alum.ticket_type t where t.id = p_ticket
$$;

-- Keep a pending registration for the payer while the gateway page is open; bring back one whose hold ran out if a seat is free.
create or replace function alum._registration_reserve(p_reg bigint) returns numeric
language plpgsql security definer set search_path = '' as $$
declare g alum.registration; e alum.event; v_seats int;
begin
  select * into g from alum.registration where id = p_reg;
  if g.id is null then raise exception 'Registration not found'; end if;
  select * into e from alum.event where id = g.event_id for update;
  select * into g from alum.registration where id = p_reg;
  if g.status = 'confirmed' then raise exception 'This registration is already paid'; end if;
  if g.status = 'waitlisted' then raise exception 'You are on the waiting list. You can pay when a seat is free'; end if;
  if g.amount_due <= 0 then raise exception 'Nothing to pay for this registration'; end if;
  if e.status <> 'published' then raise exception 'This event is not open for registration'; end if;
  if g.status = 'cancelled' or g.hold_until < now() then
    if g.status = 'cancelled' and g.cancel_reason is distinct from 'Payment window ended' then raise exception 'This registration was cancelled'; end if;
    v_seats := alum._event_seats(e.id) - case when g.status = 'pending_payment' and g.hold_until > now() then 1 + g.guests else 0 end;
    if (e.capacity is not null and v_seats + 1 + g.guests > e.capacity) or (g.ticket_type_id is not null and not alum._ticket_room(g.ticket_type_id, 1 + g.guests, g.id)) then raise exception 'Sorry, the seats were taken while you were away'; end if;
  end if;
  update alum.registration set status = 'pending_payment', cancelled_at = null, cancel_reason = null, hold_until = now() + interval '30 minutes' where id = g.id;
  return g.amount_due;
end $$;

-- Payment arrived: confirm (idempotent). An expired hold with no seat left raises, so the payment is flagged for review.
create or replace function alum._registration_confirm(p_reg bigint, p_payment bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare g alum.registration; e alum.event; v_seats int;
begin
  select * into g from alum.registration where id = p_reg;
  if g.id is null then raise exception 'Registration not found'; end if;
  if g.status = 'confirmed' then return; end if;
  select * into e from alum.event where id = g.event_id for update;
  select * into g from alum.registration where id = p_reg;
  if g.status <> 'pending_payment' or g.hold_until < now() then
    v_seats := alum._event_seats(e.id);
    if (e.capacity is not null and v_seats + 1 + g.guests > e.capacity) or (g.ticket_type_id is not null and not alum._ticket_room(g.ticket_type_id, 1 + g.guests, g.id)) then raise exception 'Paid after the seats were gone: refund or find a seat'; end if;
  end if;
  update alum.registration set status = 'confirmed', payment_id = p_payment, paid_at = now(), hold_until = null, cancelled_at = null, cancel_reason = null, refund_due = false where id = g.id;
  perform alum._mirror_rsvp(g.org_id, g.event_id, g.member_id, true);
  if g.member_id is not null then perform alum.notify(g.org_id, g.member_id, 'event_registered', g.event_id::text); end if;
end $$;

create or replace function alum._registration_refunded(p_reg bigint, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare g alum.registration;
begin
  select * into g from alum.registration where id = p_reg;
  if g.id is null or g.status = 'cancelled' then return; end if;
  perform 1 from alum.event where id = g.event_id for update;
  update alum.registration set status = 'cancelled', cancelled_at = now(), cancel_reason = left('Refunded: ' || coalesce(nullif(btrim(p_reason), ''), 'by the gateway'), 300), refund_due = false, hold_until = null where id = g.id;
  perform alum._mirror_rsvp(g.org_id, g.event_id, g.member_id, false);
  perform alum._promote_waitlist(g.event_id);
end $$;

-- ------------------------------------------------------------------ check-in (office admin, or the chapter admin of the event's chapter)
create or replace function alum.event_checkin(p_event bigint, p_token text default null, p_registration bigint default null, p_undo boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare e alum.event; g alum.registration; v_name text; v_batch smallint; v_ticket text; v_was timestamptz;
begin
  select * into e from alum.event where id = p_event;
  if e.id is null then raise exception 'Event not found'; end if;
  if not alum._event_admin(e.org_id, e.id) then raise exception 'You cannot check people in for this event'; end if;
  select * into g from alum.registration r where r.event_id = e.id and ((p_token is not null and r.qr_token = p_token) or (p_registration is not null and r.id = p_registration)) for update;
  if g.id is null then return jsonb_build_object('ok', false, 'message', 'This ticket is not for this event'); end if;
  select coalesce(m.full_name, g.guest_name), m.batch_year into v_name, v_batch from (select 1) x left join alum.member m on m.org_id = g.org_id and m.id = g.member_id;
  select t.name into v_ticket from alum.ticket_type t where t.id = g.ticket_type_id;
  if g.status <> 'confirmed' then
    return jsonb_build_object('ok', false, 'name', v_name, 'message', case g.status when 'cancelled' then 'This registration was cancelled' when 'waitlisted' then 'On the waiting list, not confirmed' else 'Payment is not complete' end);
  end if;
  v_was := g.checked_in_at;
  if p_undo then
    update alum.registration set checked_in_at = null, checked_in_by = null where id = g.id;
    return jsonb_build_object('ok', true, 'name', v_name, 'undone', true);
  end if;
  if v_was is not null then
    return jsonb_build_object('ok', true, 'already', true, 'name', v_name, 'batch', v_batch, 'seats', 1 + g.guests, 'ticket', v_ticket, 'at', v_was, 'message', 'Already checked in');
  end if;
  update alum.registration set checked_in_at = now(), checked_in_by = auth.uid() where id = g.id;
  return jsonb_build_object('ok', true, 'name', v_name, 'batch', v_batch, 'seats', 1 + g.guests, 'ticket', v_ticket, 'message', 'Checked in');
end $$;

-- Search for the manual path: confirmed registrations by name, with check-in state.
create or replace function alum.event_checkin_search(p_event bigint, p_q text default null, p_limit int default 30)
returns table (registration_id bigint, name text, batch_year smallint, ticket text, seats int, status text, checked_in_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare e alum.event; v_q text := nullif(replace(replace(replace(btrim(coalesce(p_q, '')), '\', '\\'), '%', '\%'), '_', '\_'), '');
begin
  select * into e from alum.event where id = p_event;
  if e.id is null or not alum._event_admin(e.org_id, e.id) then return; end if;
  return query
    select g.id, coalesce(m.full_name, g.guest_name), m.batch_year, t.name, 1 + g.guests, g.status, g.checked_in_at
    from alum.registration g left join alum.member m on m.org_id = g.org_id and m.id = g.member_id left join alum.ticket_type t on t.id = g.ticket_type_id
    where g.event_id = e.id and g.status = 'confirmed' and (v_q is null or coalesce(m.full_name, g.guest_name) ilike '%' || v_q || '%' or g.guest_email ilike '%' || v_q || '%')
    order by coalesce(m.full_name, g.guest_name) limit least(greatest(coalesce(p_limit, 30), 1), 100);
end $$;

-- Attendance sheet for the export. Contact details go only to people who may manage the event; the Worker logs the export.
create or replace function alum.event_attendance(p_event bigint)
returns table (registration_id bigint, name text, batch_year smallint, programme text, email text, phone text, ticket text, seats int, status text, amount_due numeric, paid boolean, checked_in_at timestamptz, registered_at timestamptz, is_guest boolean)
language plpgsql stable security definer set search_path = '' as $$
declare e alum.event;
begin
  select * into e from alum.event where id = p_event;
  if e.id is null or not alum._event_admin(e.org_id, e.id) then return; end if;
  return query
    select g.id, coalesce(m.full_name, g.guest_name), m.batch_year, m.programme, coalesce(m.email, g.guest_email), coalesce(m.phone, g.guest_phone), t.name, 1 + g.guests, g.status,
           g.amount_due, g.paid_at is not null, g.checked_in_at, g.created_at, g.member_id is null
    from alum.registration g left join alum.member m on m.org_id = g.org_id and m.id = g.member_id left join alum.ticket_type t on t.id = g.ticket_type_id
    where g.event_id = e.id order by coalesce(m.full_name, g.guest_name) limit 20000;
end $$;

-- ------------------------------------------------------------------ lists and pages
create or replace function alum.event_overview(p_org uuid, p_when text default 'upcoming', p_limit int default 100)
returns table (id bigint, title text, kind text, starts_at timestamptz, ends_at timestamptz, venue text, online boolean, status text, visibility text, chapter_id bigint, chapter_name text,
               capacity int, seats_taken int, my_status text, from_price numeric, slug text)
language plpgsql stable security definer set search_path = '' as $$
declare v_m bigint := alum.my_member(p_org);
begin
  if alum.role(p_org) is null then return; end if;
  return query
    select e.id, e.title, e.kind, e.starts_at, e.ends_at, e.venue, e.online_url is not null, e.status, e.visibility, e.chapter_id, c.name, e.capacity,
           (select coalesce(sum(1 + r.guests), 0)::int from alum.registration r where r.event_id = e.id and r.status = 'confirmed'),
           (select r.status from alum.registration r where r.event_id = e.id and r.member_id = v_m and r.status <> 'cancelled' limit 1),
           (select min(t.price) from alum.ticket_type t where t.event_id = e.id and t.active), e.slug
    from alum.event e left join alum.chapter c on c.org_id = e.org_id and c.id = e.chapter_id
    where e.org_id = p_org
      and (e.status <> 'draft' or alum._event_admin(p_org, e.id) or alum.is_office(p_org))
      and alum._event_visible(p_org, e.chapter_id, e.visibility)
      and case when p_when = 'past' then coalesce(e.ends_at, e.starts_at + interval '3 hours') < now() else coalesce(e.ends_at, e.starts_at + interval '3 hours') >= now() end
    order by case when p_when = 'past' then null else e.starts_at end asc, case when p_when = 'past' then e.starts_at end desc
    limit least(greatest(coalesce(p_limit, 100), 1), 300);
end $$;

-- Who is coming: consenting alumni names (directory listing on) for signed-in alumni, plus totals.
create or replace function alum.event_attendees(p_event bigint, p_limit int default 60, p_offset int default 0)
returns table (member_id bigint, full_name text, batch_year smallint, total bigint, confirmed_total bigint)
language plpgsql stable security definer set search_path = '' as $$
declare e alum.event; v_staff boolean;
begin
  select * into e from alum.event where id = p_event;
  if e.id is null or alum.role(e.org_id) is null or not alum._event_visible(e.org_id, e.chapter_id, e.visibility) then return; end if;
  v_staff := alum._event_admin(e.org_id, e.id) or alum.is_office(e.org_id);
  return query
    select m.id, m.full_name, m.batch_year, count(*) over (), (select count(*) from alum.registration z where z.event_id = e.id and z.status = 'confirmed' and z.member_id is not null)
    from alum.registration g join alum.member m on m.org_id = g.org_id and m.id = g.member_id
    where g.event_id = e.id and g.status = 'confirmed' and m.status = 'verified' and (v_staff or m.show_in_directory or m.id = alum.my_member(e.org_id))
    order by m.batch_year desc nulls last, m.full_name limit least(greatest(coalesce(p_limit, 60), 1), 200) offset greatest(coalesce(p_offset, 0), 0);
end $$;

create or replace function alum.event_committee_list(p_event bigint)
returns table (member_id bigint, full_name text, batch_year smallint, role text)
language plpgsql stable security definer set search_path = '' as $$
declare e alum.event;
begin
  select * into e from alum.event where id = p_event;
  if e.id is null or alum.role(e.org_id) is null or not alum._event_visible(e.org_id, e.chapter_id, e.visibility) then return; end if;
  return query select m.id, m.full_name, m.batch_year, c.role from alum.event_committee c join alum.member m on m.org_id = c.org_id and m.id = c.member_id
    where c.event_id = e.id order by c.role, m.full_name;
end $$;

-- Public event page data for non-members (service role only). Seats left, never names.
create or replace function alum.event_public(p_slug text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare e alum.event; v_name text; v_tickets jsonb; v_seats int;
begin
  select * into e from alum.event where slug = p_slug and visibility = 'public' and status in ('published', 'cancelled');
  if e.id is null then return null; end if;
  select coalesce(s.display_name, o.name) into v_name from core.organisation o left join alum.settings s on s.org_id = o.id where o.id = e.org_id;
  v_seats := alum._event_seats(e.id);
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'price', t.price, 'member_only', t.member_only,
      'left', case when t.qty is null then null else greatest(0, t.qty - (select coalesce(sum(1 + r.guests), 0)::int from alum.registration r where r.ticket_type_id = t.id and (r.status = 'confirmed' or (r.status = 'pending_payment' and r.hold_until > now())))) end,
      'on_sale', t.sale_ends_at is null or t.sale_ends_at > now()) order by t.position, t.id), '[]')
    into v_tickets from alum.ticket_type t where t.event_id = e.id and t.active;
  return jsonb_build_object('id', e.id, 'org_id', e.org_id, 'institution', v_name, 'title', e.title, 'kind', e.kind, 'description', e.description, 'starts_at', e.starts_at, 'ends_at', e.ends_at,
    'venue', e.venue, 'status', e.status, 'capacity', e.capacity, 'seats_left', case when e.capacity is null then null else greatest(0, e.capacity - v_seats) end,
    'waitlist', e.waitlist, 'max_guests', e.max_guests, 'reg_opens_at', e.reg_opens_at, 'reg_closes_at', e.reg_closes_at, 'tickets', v_tickets,
    'guest_registration', coalesce((select s.guest_registration from alum.community_setting s where s.org_id = e.org_id), true),
    'paid_tickets', coalesce((select s.paid_tickets from alum.community_setting s where s.org_id = e.org_id), false));
end $$;

-- A guest's ticket by secret token (service role only): what the confirmation page and the .ics show.
create or replace function alum.event_ticket_public(p_token text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('registration_id', g.id, 'status', g.status, 'name', coalesce(m.full_name, g.guest_name), 'seats', 1 + g.guests, 'ticket', t.name,
    'amount_due', g.amount_due, 'paid', g.paid_at is not null, 'checked_in', g.checked_in_at is not null, 'qr_token', g.qr_token, 'event_id', e.id, 'slug', e.slug, 'title', e.title,
    'starts_at', e.starts_at, 'ends_at', e.ends_at, 'venue', e.venue, 'org_id', e.org_id, 'online_url', case when g.status = 'confirmed' then e.online_url end)
  from alum.registration g join alum.event e on e.id = g.event_id left join alum.member m on m.org_id = g.org_id and m.id = g.member_id left join alum.ticket_type t on t.id = g.ticket_type_id
  where g.qr_token = p_token
$$;

-- ICS data for one event; visibility is enforced the same way as the list (signed-in) or by the public flag (service role passes p_public).
create or replace function alum.event_ics(p_event bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare e alum.event;
begin
  select * into e from alum.event where id = p_event and status in ('published', 'cancelled');
  if e.id is null or not alum._event_visible(e.org_id, e.chapter_id, e.visibility) then return null; end if;
  return jsonb_build_object('id', e.id, 'slug', e.slug, 'title', e.title, 'description', e.description, 'starts_at', e.starts_at, 'ends_at', e.ends_at, 'venue', e.venue,
    'online_url', e.online_url, 'status', e.status, 'updated_at', e.created_at);
end $$;

-- ------------------------------------------------------------------ reminders and expired holds (pg_cron, every 30 minutes)
create or replace function alum.event_reminders() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_exp int := 0; v_rem int := 0; r record; ev bigint;
begin
  for ev in select distinct g.event_id from alum.registration g where g.status = 'pending_payment' and g.hold_until < now() loop
    with x as (update alum.registration set status = 'cancelled', cancelled_at = now(), cancel_reason = 'Payment window ended', hold_until = null
               where event_id = ev and status = 'pending_payment' and hold_until < now() returning 1)
    select v_exp + count(*) into v_exp from x;
    perform alum._promote_waitlist(ev);
  end loop;
  for r in select e.id, e.org_id from alum.event e where e.status = 'published' and e.reminded_at is null and e.starts_at > now() and e.starts_at <= now() + interval '24 hours' loop
    perform alum.notify(g.org_id, g.member_id, 'event_reminder', r.id::text) from alum.registration g where g.event_id = r.id and g.status = 'confirmed' and g.member_id is not null;
    update alum.event set reminded_at = now() where id = r.id;
    v_rem := v_rem + 1;
  end loop;
  return jsonb_build_object('expired_holds', v_exp, 'events_reminded', v_rem);
end $$;

-- ------------------------------------------------------------------ online events: Meet / Teams links, or any pasted link
-- Switched off until the institution connects an account (OAuth app values set by Eternity) or pastes a Zoom / any https link.
alter table alum.event
  add column if not exists meet_provider text check (meet_provider is null or meet_provider in ('google', 'teams', 'own')),
  add column if not exists meet_event_id text check (meet_event_id is null or char_length(meet_event_id) <= 300),
  add column if not exists meet_error    text check (meet_error is null or char_length(meet_error) <= 300);

create table if not exists alum.meeting_conn (
  org_id       uuid not null references core.organisation(id) on delete cascade,
  provider     text not null check (provider in ('google', 'microsoft')),
  secret_id    uuid,
  account      text check (account is null or char_length(account) <= 200),
  connected_by uuid default auth.uid(),
  connected_at timestamptz not null default now(),
  primary key (org_id, provider)
);
alter table alum.meeting_conn enable row level security;
drop policy if exists meeting_conn_read on alum.meeting_conn;
create policy meeting_conn_read on alum.meeting_conn for select to authenticated using (alum.has_role(org_id, 'office_admin'));
revoke all on alum.meeting_conn from public, anon, authenticated;
grant select (org_id, provider, account, connected_at) on alum.meeting_conn to authenticated;
grant all on alum.meeting_conn to service_role;

create or replace function alum.meeting_connect(p_org uuid, p_provider text, p_account text, p_secret text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not alum.has_role(p_org, 'office_admin') then raise exception 'Only an office admin can connect a calendar'; end if;
  if p_provider not in ('google', 'microsoft') or coalesce(p_secret, '') = '' then raise exception 'Bad connection details'; end if;
  select secret_id into v_id from alum.meeting_conn where org_id = p_org and provider = p_provider;
  if v_id is null then
    v_id := vault.create_secret(p_secret, 'alummeet:' || p_org || ':' || p_provider || ':' || gen_random_uuid(), 'Eternity Alumni event calendar token');
  else
    perform vault.update_secret(v_id, p_secret);
  end if;
  insert into alum.meeting_conn (org_id, provider, secret_id, account) values (p_org, p_provider, v_id, left(p_account, 200))
    on conflict (org_id, provider) do update set secret_id = excluded.secret_id, account = excluded.account, connected_by = auth.uid(), connected_at = now();
end $$;

-- The token is read only by the Worker with the service key, after event_meeting_info said this person may manage the event.
create or replace function alum._meeting_secret(p_org uuid, p_provider text) returns text
language sql stable security definer set search_path = '' as $$
  select ds.decrypted_secret from alum.meeting_conn c
    join vault.decrypted_secrets ds on ds.id = c.secret_id and ds.name like 'alummeet:' || p_org || ':' || p_provider || ':%'
   where c.org_id = p_org and c.provider = p_provider
$$;

create or replace function alum.meeting_disconnect(p_org uuid, p_provider text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not alum.has_role(p_org, 'office_admin') then raise exception 'Not allowed'; end if;
  select secret_id into v_id from alum.meeting_conn where org_id = p_org and provider = p_provider;
  delete from alum.meeting_conn where org_id = p_org and provider = p_provider;
  if v_id is not null then delete from vault.secrets where id = v_id and name like 'alummeet:' || p_org || ':%'; end if;
end $$;

-- What the Worker needs to make, move or cancel the calendar event (event managers only).
create or replace function alum.event_meeting_info(p_event bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare e alum.event;
begin
  select * into e from alum.event where id = p_event;
  if e.id is null or not alum._event_admin(e.org_id, e.id) then return null; end if;
  return jsonb_build_object('org_id', e.org_id, 'provider', e.meet_provider, 'event_id', e.meet_event_id, 'title', e.title, 'description', e.description,
    'starts_at', e.starts_at, 'minutes', greatest(15, coalesce((extract(epoch from (e.ends_at - e.starts_at)) / 60)::int, 60)), 'status', e.status);
end $$;

-- Save the outcome: the link (https only) and calendar event id, or the error shown to the organiser.
create or replace function alum.event_set_meeting(p_event bigint, p_provider text, p_url text, p_event_id text, p_error text) returns void
language plpgsql security definer set search_path = '' as $$
declare e alum.event; v_url text := nullif(btrim(coalesce(p_url, '')), '');
begin
  select * into e from alum.event where id = p_event;
  if e.id is null or not alum._event_admin(e.org_id, e.id) then raise exception 'You cannot change this event'; end if;
  if p_provider is not null and p_provider not in ('google', 'teams', 'own') then raise exception 'Unknown meeting type'; end if;
  if v_url is not null and (v_url !~ '^https://[^\s]+$' or char_length(v_url) > 600) then raise exception 'The meeting link must start with https://'; end if;
  update alum.event set meet_provider = coalesce(p_provider, meet_provider), online_url = coalesce(v_url, online_url),
    meet_event_id = coalesce(p_event_id, meet_event_id), meet_error = left(p_error, 300) where id = e.id;
end $$;

-- The join link is shown to confirmed registrants and event managers only (the column is not readable directly).
create or replace function alum.event_join_link(p_event bigint) returns text
language plpgsql stable security definer set search_path = '' as $$
declare e alum.event;
begin
  select * into e from alum.event where id = p_event;
  if e.id is null or e.online_url is null then return null; end if;
  if alum._event_admin(e.org_id, e.id) or alum.is_office(e.org_id)
     or exists (select 1 from alum.registration g where g.event_id = e.id and g.member_id = alum.my_member(e.org_id) and g.status = 'confirmed') then return e.online_url; end if;
  return null;
end $$;

revoke select on alum.event from authenticated;
grant select (id, org_id, title, starts_at, venue, description, capacity, status, created_by, created_at, kind, chapter_id, slug, visibility, ends_at, reg_opens_at,
              reg_closes_at, batch_year, waitlist, max_guests, reminded_at, meet_provider, meet_error) on alum.event to authenticated;

-- ------------------------------------------------------------------ grants
do $g$
declare f text;
begin
  -- callable by signed-in people (each checks the person's role inside)
  foreach f in array array[
    'alum.event_register(bigint,bigint,int)', 'alum.event_cancel_registration(bigint,text)', 'alum.event_checkin(bigint,text,bigint,boolean)',
    'alum.event_checkin_search(bigint,text,int)', 'alum.event_attendance(bigint)', 'alum.event_overview(uuid,text,int)', 'alum.event_attendees(bigint,int,int)',
    'alum.event_committee_list(bigint)', 'alum.event_ics(bigint)', 'alum.meeting_connect(uuid,text,text,text)', 'alum.meeting_disconnect(uuid,text)',
    'alum.event_meeting_info(bigint)', 'alum.event_set_meeting(bigint,text,text,text,text)', 'alum.event_join_link(bigint)',
    'alum._event_admin(uuid,bigint)', 'alum._event_visible(uuid,bigint,text)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
  -- service role (Worker routes) only
  foreach f in array array[
    'alum.event_register_guest(text,bigint,text,text,text,int)', 'alum.event_cancel_by_token(text)', 'alum.event_public(text)', 'alum.event_ticket_public(text)',
    'alum.event_reminders()', 'alum._promote_waitlist(bigint)', 'alum._meeting_secret(uuid,text)', 'alum._register(alum.event,bigint,bigint,text,text,text,int)', 'alum._mirror_rsvp(uuid,bigint,bigint,boolean)',
    'alum._registration_reserve(bigint)', 'alum._ticket_room(bigint,int,bigint)', 'alum._registration_confirm(bigint,bigint)', 'alum._registration_refunded(bigint,text)', 'alum._event_seats(bigint)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $g$;

select alum.audit_attach(t) from unnest(array['alum.community_setting', 'alum.ticket_type', 'alum.registration', 'alum.event_committee', 'alum.meeting_conn']::regclass[]) t;
do $w$
begin
  if to_regprocedure('alum.attach_write_guard(regclass)') is not null then
    perform alum.attach_write_guard(t) from unnest(array['alum.community_setting', 'alum.ticket_type', 'alum.registration', 'alum.event_committee', 'alum.meeting_conn']::regclass[]) t;
  end if;
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    begin perform cron.schedule('alum-event-reminders', '*/30 * * * *', 'select alum.event_reminders()'); exception when others then raise notice 'cron not scheduled: %', sqlerrm; end;
  end if;
end $w$;

commit;
