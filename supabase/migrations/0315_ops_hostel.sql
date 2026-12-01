-- Eternity Operations, package B, part 1 (0315): hostels run by many staff, blocks, rooms and beds from Ops,
-- hosteller gate passes, the hostel desk (check-in / check-out and visitors), complaints, room-change requests,
-- discipline notes and the coarse diet preference table used by the mess (0316).
-- Needs 0314 (ops_unit, ops_unit_staff, app.ops_in_unit, app.ops_head).
--
-- Scope model
--   * A hostel (public.hostel) is an ops_unit of kind 'hostel' (legacy_ref = hostel.id). A block is an ops_unit of kind
--     'block' whose parent is the hostel unit; a room may sit in a block (hostel_room.block_unit_id).
--   * Hostel staff (unit role staff/head on the hostel unit), the hostel head (hostel_head grant or position), the office/principal and
--     the old single warden (hostel.warden_staff_id) run the whole hostel: app.runs_hostel() now also says yes for hostel
--     unit staff, so every CampusTwin hostel function keeps working for them.
--   * Block staff (on a block unit only) do NOT pass app.runs_hostel(): they see and act only on rooms of their block and on
--     residents whose current bed is in their block, through the ops_hostel_* functions below.
--   * Unit role 'viewer' reads, never writes. A warden of Hostel A never sees Hostel B (tested in scripts/test-0315.sql).
--   * New tables are written only through the SECURITY DEFINER functions here; every new table has the change log trigger.
begin;

-- rooms may sit in a block (an ops unit under the hostel unit)
alter table public.hostel_room add column if not exists block_unit_id bigint references public.ops_unit(id) on delete set null;
alter table public.hostel_room add column if not exists floor smallint check (floor is null or floor between -2 and 60);
create index if not exists idx_hostel_room_block on public.hostel_room (block_unit_id) where block_unit_id is not null;
create index if not exists idx_ops_unit_legacy on public.ops_unit (legacy_ref, kind) where legacy_ref is not null;

-- ------------------------------------------------------------------ scope helpers
create or replace function app.opsb_today() returns date
language sql stable set search_path = '' as $$ select (now() at time zone 'Asia/Kolkata')::date $$;

-- the ops unit of a hostel
create or replace function app.opsb_hostel_unit(p_hostel bigint) returns bigint
language sql stable security definer set search_path = '' as $$
  select u.id from public.ops_unit u where u.kind = 'hostel' and u.legacy_ref = p_hostel
     and u.school_id = (select h.school_id from public.hostel h where h.id = p_hostel) order by u.id limit 1;
$$;
-- the unit a room belongs to: its block, else its hostel
create or replace function app.opsb_room_unit(p_room bigint) returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce(r.block_unit_id, app.opsb_hostel_unit(r.hostel_id)) from public.hostel_room r where r.id = p_room;
$$;
-- the room a student sleeps in today
create or replace function app.opsb_student_room(p_student bigint) returns bigint
language sql stable security definer set search_path = '' as $$
  select a.room_id from public.hostel_allocation a where a.student_id = p_student and a.from_date <= app.opsb_today()
     and (a.to_date is null or a.to_date >= app.opsb_today()) order by a.from_date desc limit 1;
$$;
-- head of a hostel: office/principal, hostel head, unit head on the hostel, or the old warden
create or replace function app.opsb_hostel_head(p_hostel bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.hostel h where h.id = p_hostel and h.school_id = public.current_school_id()
     and (coalesce(app.ops_in_unit(app.opsb_hostel_unit(h.id), 'head'), false)
          or (h.warden_staff_id is not null and h.warden_staff_id = app.my_staff_id())));
$$;
-- may act on (p_min = 'staff') or read (p_min = 'viewer') a room
create or replace function app.opsb_sees_room(p_room bigint, p_min text default 'viewer') returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.hostel_room r where r.id = p_room and r.school_id = public.current_school_id()
     and (coalesce(app.runs_hostel(r.hostel_id), false) or coalesce(app.ops_in_unit(app.opsb_room_unit(r.id), p_min), false)));
$$;
create or replace function app.opsb_sees_student(p_student bigint, p_min text default 'viewer') returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(app.opsb_sees_room(app.opsb_student_room(p_student), p_min), false);
$$;
-- sees a hostel at all (the whole hostel, or one of its blocks)
create or replace function app.opsb_sees_hostel(p_hostel bigint, p_min text default 'viewer') returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.hostel h where h.id = p_hostel and h.school_id = public.current_school_id()
     and (coalesce(app.runs_hostel(h.id), false)
          or coalesce(app.ops_in_unit(app.opsb_hostel_unit(h.id), p_min), false)
          or exists (select 1 from public.ops_unit b where b.kind = 'block' and b.parent_id = app.opsb_hostel_unit(h.id) and b.active
                       and app.ops_in_unit(b.id, p_min))));
$$;
-- a unit (hostel or block) the person may act on, as (hostel id, block unit id or null)
create or replace function app.opsb_unit_scope(p_hostel bigint, p_block bigint, p_min text default 'staff') returns boolean
language sql stable security definer set search_path = '' as $$
  select case when p_block is null then coalesce(app.runs_hostel(p_hostel), false)
                     or (p_min = 'viewer' and coalesce(app.ops_in_unit(app.opsb_hostel_unit(p_hostel), 'viewer'), false))
              else exists (select 1 from public.ops_unit b where b.id = p_block and b.kind = 'block' and b.parent_id = app.opsb_hostel_unit(p_hostel)
                             and (coalesce(app.runs_hostel(p_hostel), false) or app.ops_in_unit(b.id, p_min))) end;
$$;
-- a student from an ID card (token or verify link), an admission number or a university registration number
create or replace function app.opsb_resolve_student(p_code text) returns bigint
language plpgsql stable security definer set search_path = '' as $$
declare v_code text := trim(coalesce(p_code, '')); v_tok text; v_id bigint;
begin
  if v_code = '' then return null; end if;
  v_tok := lower(regexp_replace(v_code, '^.*/verify/', ''));
  if v_tok ~ '^[a-f0-9]{32,64}$' then
    select c.student_id into v_id from public.id_card c where c.verify_token = v_tok and c.status = 'active' and c.school_id = public.current_school_id();
    if v_id is not null then return v_id; end if;
  end if;
  select s.id into v_id from public.student s where s.school_id = public.current_school_id() and s.status = 'active'
     and (lower(s.admission_no) = lower(v_code) or lower(s.university_reg_no) = lower(v_code)) order by s.id limit 1;
  return v_id;
end $$;
create or replace function app.opsb_class_label(p_student bigint) returns text
language sql stable security definer set search_path = '' as $$
  select c.name || '-' || sec.name from public.student_enrollment e join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id
   where e.student_id = p_student and e.status = 'active'
     and e.academic_year_id = (select y.id from public.academic_year y where y.school_id = e.school_id and y.is_current limit 1) limit 1;
$$;
revoke all on function app.opsb_today(), app.opsb_hostel_unit(bigint), app.opsb_room_unit(bigint), app.opsb_student_room(bigint),
  app.opsb_hostel_head(bigint), app.opsb_sees_room(bigint, text), app.opsb_sees_student(bigint, text), app.opsb_sees_hostel(bigint, text),
  app.opsb_unit_scope(bigint, bigint, text), app.opsb_resolve_student(text), app.opsb_class_label(bigint) from public, anon;
-- used by row policies below, so the signed-in role needs them
grant execute on function app.opsb_today(), app.opsb_hostel_unit(bigint), app.opsb_room_unit(bigint), app.opsb_student_room(bigint),
  app.opsb_hostel_head(bigint), app.opsb_sees_room(bigint, text), app.opsb_sees_student(bigint, text), app.opsb_sees_hostel(bigint, text) to authenticated;

-- ------------------------------------------------------------------ app.runs_hostel: hostel unit staff too
-- (sanctioned by the plan; the live 0204 body is kept and one OR is added)
create or replace function app.runs_hostel(p_hostel bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.hostel h where h.id = p_hostel and h.school_id = public.current_school_id()
                 and (coalesce(app.is_admin_scope(), false) or (h.warden_staff_id = app.my_staff_id() and app.my_staff_id() is not null)
                      or coalesce(app.ops_in_unit(app.opsb_hostel_unit(h.id), 'staff'), false)));
$$;
grant execute on function app.runs_hostel(bigint) to authenticated;

-- ------------------------------------------------------------------ rooms in blocks

create or replace function public.opsb_room_block_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.block_unit_id is not null and not exists (select 1 from public.ops_unit b where b.id = new.block_unit_id and b.kind = 'block'
       and b.school_id = new.school_id and b.parent_id = app.opsb_hostel_unit(new.hostel_id)) then
    raise exception 'That block is not part of this hostel';
  end if;
  return new;
end $$;
drop trigger if exists trg_opsb_room_block_guard on public.hostel_room;
create trigger trg_opsb_room_block_guard before insert or update of block_unit_id, hostel_id on public.hostel_room for each row execute function public.opsb_room_block_guard();

-- unit staff read hostels, rooms and beds of their units (the office policies stay as they are)
drop policy if exists opsb_read on public.hostel;
create policy opsb_read on public.hostel for select to authenticated using (app.opsb_sees_hostel(id, 'viewer'));
drop policy if exists opsb_read on public.hostel_room;
create policy opsb_read on public.hostel_room for select to authenticated using (app.opsb_sees_room(id, 'viewer'));
drop policy if exists opsb_read on public.hostel_allocation;
create policy opsb_read on public.hostel_allocation for select to authenticated using (app.opsb_sees_room(room_id, 'viewer'));

-- (0314 keeps public.hostel and its ops unit in step, and mirrors hostel.warden_staff_id as the unit head)

-- a hostel unit made in Operations (Units) gets its hostel record here (boys / girls / mixed)
create or replace function public.ops_hostel_setup(p_unit bigint, p_kind text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare u public.ops_unit; v_id bigint;
begin
  select * into u from public.ops_unit where id = p_unit and school_id = public.current_school_id() and kind = 'hostel';
  if u.id is null then raise exception 'Unknown hostel unit'; end if;
  if not app.ops_manages('hostel') then raise exception 'Only the hostel head or the office can set up a hostel'; end if;
  if u.legacy_ref is not null and exists (select 1 from public.hostel where id = u.legacy_ref) then return u.legacy_ref; end if;
  if char_length(u.name) > 60 then raise exception 'Hostel names are up to 60 letters: shorten the unit name first'; end if;
  if exists (select 1 from public.hostel where school_id = u.school_id and name = u.name) then raise exception 'A hostel with this name already exists in CampusTwin'; end if;
  -- 0314's hostel trigger ties the new hostel to this same-named unit
  insert into public.hostel (school_id, name, kind) values (u.school_id, u.name, case when p_kind in ('boys', 'girls') then p_kind else 'mixed' end) returning id into v_id;
  perform app.ops_audit_write('hostel', u.id, 'hostel_setup', 'hostel', v_id::text, u.name, null);
  return v_id;
end $$;

-- ------------------------------------------------------------------ new tables
create table if not exists public.hostel_complaint (
  id                bigint generated always as identity primary key,
  school_id         bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  unit_id           bigint not null references public.ops_unit(id) on delete restrict,
  hostel_id         bigint not null references public.hostel(id) on delete cascade,
  room_id           bigint references public.hostel_room(id) on delete set null,
  student_id        bigint references public.student(id) on delete cascade,
  kind              text not null default 'complaint' check (kind in ('complaint', 'room_change', 'discipline')),
  category          text not null default 'other' check (category in ('room', 'electrical', 'plumbing', 'cleaning', 'furniture', 'internet', 'water', 'security', 'mess', 'roommate', 'noise', 'conduct', 'other')),
  title             text not null check (char_length(title) between 3 and 120),
  detail            text check (detail is null or char_length(detail) <= 1000),
  status            text not null default 'open' check (status in ('open', 'in_progress', 'resolved', 'closed')),
  assigned_staff_id bigint references public.staff(id) on delete set null,
  resolution        text check (resolution is null or char_length(resolution) <= 500),
  raised_by         uuid default auth.uid(),
  raised_by_staff   bigint references public.staff(id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  resolved_at       timestamptz
);
create index if not exists idx_hostel_complaint_unit on public.hostel_complaint (school_id, unit_id, status, created_at desc);
create index if not exists idx_hostel_complaint_hostel on public.hostel_complaint (hostel_id, status);
create index if not exists idx_hostel_complaint_student on public.hostel_complaint (student_id) where student_id is not null;
create index if not exists idx_fk_hostel_complaint_room on public.hostel_complaint (room_id) where room_id is not null;
create index if not exists idx_fk_hostel_complaint_assigned on public.hostel_complaint (assigned_staff_id) where assigned_staff_id is not null;
create index if not exists idx_fk_hostel_complaint_rstaff on public.hostel_complaint (raised_by_staff) where raised_by_staff is not null;

create table if not exists public.hostel_checkin_log (
  id               bigint generated always as identity primary key,
  school_id        bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  unit_id          bigint not null references public.ops_unit(id) on delete restrict,
  hostel_id        bigint not null references public.hostel(id) on delete cascade,
  student_id       bigint references public.student(id) on delete cascade,
  kind             text not null check (kind in ('in', 'out', 'visitor_in', 'visitor_out')),
  at               timestamptz not null default now(),
  pass_id          bigint references public.hostel_pass(id) on delete set null,
  visitor_name     text check (visitor_name is null or char_length(visitor_name) between 2 and 80),
  visitor_relation text check (visitor_relation is null or char_length(visitor_relation) <= 40),
  visitor_phone    text check (visitor_phone is null or visitor_phone ~ '^[0-9+ -]{6,16}$'),
  note             text check (note is null or char_length(note) <= 200),
  by_staff         bigint references public.staff(id) on delete set null,
  check ((kind in ('in', 'out') and student_id is not null) or (kind in ('visitor_in', 'visitor_out') and visitor_name is not null))
);
create index if not exists idx_hostel_checkin_unit on public.hostel_checkin_log (school_id, unit_id, at desc);
create index if not exists idx_hostel_checkin_hostel on public.hostel_checkin_log (hostel_id, at desc);
create index if not exists idx_hostel_checkin_student on public.hostel_checkin_log (student_id, at desc) where student_id is not null;
create index if not exists idx_fk_hostel_checkin_pass on public.hostel_checkin_log (pass_id) where pass_id is not null;
create index if not exists idx_fk_hostel_checkin_staff on public.hostel_checkin_log (by_staff) where by_staff is not null;

-- coarse diet only (no clinical notes, no free text): set by the student/family or hostel/mess staff
create table if not exists public.hostel_mess_preference (
  student_id  bigint primary key references public.student(id) on delete cascade,
  school_id   bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  diet        text not null default 'veg' check (diet in ('veg', 'non_veg', 'eggetarian', 'jain', 'vegan')),
  avoid       text[] not null default '{}' check (avoid <@ array['egg', 'dairy', 'nuts', 'gluten', 'onion_garlic', 'seafood', 'mushroom']::text[] and cardinality(avoid) <= 7),
  updated_by  uuid default auth.uid(),
  updated_at  timestamptz not null default now()
);
create index if not exists idx_hostel_mess_pref_school on public.hostel_mess_preference (school_id, diet);

do $$ declare t text; begin
  foreach t in array array['hostel_complaint', 'hostel_checkin_log', 'hostel_mess_preference'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists tenant_isolation on public.%I', t);
    execute format('create policy tenant_isolation on public.%I as restrictive for all to authenticated using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()))', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    perform app.ops_audit_attach(('public.' || t)::regclass);
  end loop;
end $$;
drop policy if exists hc_read on public.hostel_complaint;
create policy hc_read on public.hostel_complaint for select to authenticated using (
  unit_id = any ((select app.my_ops_unit_ids('viewer'))::bigint[]) or app.runs_hostel(hostel_id)
  or (kind <> 'discipline' and student_id is not null and app.owns_student(student_id)));
drop policy if exists hcl_read on public.hostel_checkin_log;
create policy hcl_read on public.hostel_checkin_log for select to authenticated using (
  unit_id = any ((select app.my_ops_unit_ids('viewer'))::bigint[]) or app.runs_hostel(hostel_id)
  or (kind in ('in', 'out') and app.owns_student(student_id)));
drop policy if exists hmp_read on public.hostel_mess_preference;
create policy hmp_read on public.hostel_mess_preference for select to authenticated using (
  app.owns_student(student_id) or app.opsb_sees_student(student_id, 'viewer'));

-- ------------------------------------------------------------------ hostels, rooms and beds
-- the hostels I see, with the numbers for the hostel home page (one round trip)
create or replace function public.ops_hostel_list()
returns table (hostel_id bigint, unit_id bigint, name text, kind text, warden text, my_level text, rooms int, beds int, taken int,
               pending_passes int, out_now int, late_now int, open_complaints int)
language sql stable security definer set search_path = '' as $$
  with hs as (
    select h.*, app.opsb_hostel_unit(h.id) u from public.hostel h
     where h.school_id = public.current_school_id() and app.opsb_sees_hostel(h.id, 'viewer'))
  select hs.id, hs.u, hs.name, hs.kind, hs.warden,
    case when app.opsb_hostel_head(hs.id) then 'head' when app.runs_hostel(hs.id) then 'staff'
         when app.ops_in_unit(hs.u, 'viewer') then 'viewer' else 'block' end,
    (select count(*)::int from public.hostel_room r where r.hostel_id = hs.id),
    (select coalesce(sum(r.beds), 0)::int from public.hostel_room r where r.hostel_id = hs.id),
    (select count(*)::int from public.hostel_allocation a join public.hostel_room r on r.id = a.room_id where r.hostel_id = hs.id
        and a.from_date <= app.opsb_today() and (a.to_date is null or a.to_date >= app.opsb_today())),
    (select count(*)::int from public.hostel_pass p where p.hostel_id = hs.id and p.status = 'pending'),
    (select count(*)::int from public.hostel_pass p where p.hostel_id = hs.id and p.status = 'out'),
    (select count(*)::int from public.hostel_pass p where p.hostel_id = hs.id and p.status = 'out' and p.back_by < now()),
    (select count(*)::int from public.hostel_complaint c where c.hostel_id = hs.id and c.status in ('open', 'in_progress'))
  from hs order by hs.name;
$$;

-- blocks of a hostel (ops units), with how many rooms each has
create or replace function public.ops_hostel_blocks(p_hostel bigint)
returns table (unit_id bigint, name text, rooms int, mine boolean)
language sql stable security definer set search_path = '' as $$
  select b.id, b.name, (select count(*)::int from public.hostel_room r where r.block_unit_id = b.id),
         app.runs_hostel(p_hostel) or app.ops_in_unit(b.id, 'viewer')
  from public.ops_unit b where b.kind = 'block' and b.active and b.parent_id = app.opsb_hostel_unit(p_hostel)
   and app.opsb_sees_hostel(p_hostel, 'viewer') order by b.name;
$$;

-- rooms of a hostel the person sees, with who is in each bed
create or replace function public.ops_hostel_rooms(p_hostel bigint)
returns table (room_id bigint, name text, floor smallint, beds smallint, block_unit_id bigint, block_name text, can_edit boolean, occupants jsonb)
language sql stable security definer set search_path = '' as $$
  select r.id, r.name, r.floor, r.beds, r.block_unit_id, b.name, app.opsb_sees_room(r.id, 'staff'),
    coalesce((select jsonb_agg(jsonb_build_object('allocation_id', a.id, 'bed', a.bed_no, 'student_id', s.id, 'name', s.full_name, 'adm', s.admission_no, 'from', a.from_date, 'to', a.to_date) order by a.bed_no)
                from public.hostel_allocation a join public.student s on s.id = a.student_id
               where a.room_id = r.id and a.from_date <= app.opsb_today() and (a.to_date is null or a.to_date >= app.opsb_today())), '[]'::jsonb)
  from public.hostel_room r left join public.ops_unit b on b.id = r.block_unit_id
  where r.hostel_id = p_hostel and r.school_id = public.current_school_id() and app.opsb_sees_room(r.id, 'viewer')
  order by b.name nulls first, r.floor nulls first, r.name;
$$;

create or replace function public.ops_hostel_room_save(p_id bigint, p_hostel bigint, p_name text, p_beds int, p_floor int default null, p_block bigint default null)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_id bigint := p_id; v_hostel bigint := p_hostel;
begin
  if v_id is not null then select hostel_id into v_hostel from public.hostel_room where id = v_id and school_id = public.current_school_id(); end if;
  if v_hostel is null then raise exception 'Unknown hostel'; end if;
  if not app.opsb_hostel_head(v_hostel) then raise exception 'Only the hostel head (or the office) can change rooms'; end if;
  if nullif(trim(p_name), '') is null or p_beds is null or p_beds not between 1 and 40 then raise exception 'Give the room and its number of beds (1 to 40)'; end if;
  if v_id is null then
    insert into public.hostel_room (school_id, hostel_id, name, beds, floor, block_unit_id)
    values (public.current_school_id(), v_hostel, left(trim(p_name), 30), p_beds, p_floor, p_block) returning id into v_id;
  else
    update public.hostel_room set name = left(trim(p_name), 30), beds = p_beds, floor = p_floor, block_unit_id = p_block where id = v_id;
  end if;
  return v_id;
exception when unique_violation then raise exception 'This hostel already has a room with that name';
end $$;

create or replace function public.ops_hostel_room_remove(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare v_hostel bigint;
begin
  select hostel_id into v_hostel from public.hostel_room where id = p_id and school_id = public.current_school_id();
  if v_hostel is null then raise exception 'Unknown room'; end if;
  if not app.opsb_hostel_head(v_hostel) then raise exception 'Only the hostel head (or the office) can remove rooms'; end if;
  if exists (select 1 from public.hostel_allocation where room_id = p_id) then raise exception 'Students have stayed in this room; it is kept for the record. Set its beds instead.'; end if;
  delete from public.hostel_room where id = p_id;
end $$;

-- find a student to give a bed (hostel staff only; names only, nothing else from the student record)
create or replace function public.ops_hostel_find_students(p_q text)
returns table (student_id bigint, name text, admission_no text, class_label text, hostel text, room text, bed smallint)
language plpgsql stable security definer set search_path = '' as $$
declare v_q text := trim(coalesce(p_q, ''));
begin
  if char_length(v_q) < 2 then return; end if;
  if not (exists (select 1 from public.ops_unit u where u.id = any(app.my_ops_unit_ids('staff')) and u.kind in ('hostel', 'block'))
          or exists (select 1 from public.hostel h where h.school_id = public.current_school_id() and h.warden_staff_id = app.my_staff_id())) then
    raise exception 'Only hostel staff can search students here';
  end if;
  return query
  select s.id, s.full_name, s.admission_no, app.opsb_class_label(s.id), h.name, r.name, a.bed_no
    from public.student s
    left join public.hostel_allocation a on a.student_id = s.id and a.from_date <= app.opsb_today() and (a.to_date is null or a.to_date >= app.opsb_today())
    left join public.hostel_room r on r.id = a.room_id left join public.hostel h on h.id = r.hostel_id
   where s.school_id = public.current_school_id() and s.status = 'active'
     and (s.full_name ilike '%' || replace(replace(v_q, '%', ''), '_', '') || '%' or lower(s.admission_no) = lower(v_q) or lower(s.university_reg_no) = lower(v_q))
   order by s.full_name limit 25;
end $$;

create or replace function public.ops_hostel_allot(p_room bigint, p_bed int, p_student bigint, p_from date default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint; r public.hostel_room; v_from date := coalesce(p_from, app.opsb_today());
begin
  select * into r from public.hostel_room where id = p_room and school_id = public.current_school_id();
  if r.id is null then raise exception 'Unknown room'; end if;
  if not app.opsb_sees_room(r.id, 'staff') then raise exception 'This room is not in your hostel or block'; end if;
  if p_bed is null or p_bed < 1 or p_bed > r.beds then raise exception 'Room % has beds 1 to %', r.name, r.beds; end if;
  if v_from < app.opsb_today() - 30 or v_from > app.opsb_today() + 60 then raise exception 'The start date is within 30 days back and 60 days ahead'; end if;
  if not exists (select 1 from public.student where id = p_student and school_id = r.school_id and status = 'active') then raise exception 'Unknown student'; end if;
  if exists (select 1 from public.hostel_allocation a where a.room_id = r.id and a.bed_no = p_bed and (a.to_date is null or a.to_date >= v_from)) then raise exception 'This bed is taken'; end if;
  insert into public.hostel_allocation (school_id, room_id, bed_no, student_id, from_date) values (r.school_id, r.id, p_bed, p_student, v_from) returning id into v_id;
  return v_id;
exception when unique_violation then
  if sqlerrm like '%uq_hostel_student_active%' then raise exception 'This student already has a bed. Move them instead.'; end if;
  raise exception 'This bed is taken';
end $$;

create or replace function public.ops_hostel_vacate(p_allocation bigint, p_on date default null) returns void
language plpgsql security definer set search_path = '' as $$
declare a public.hostel_allocation; v_on date := coalesce(p_on, app.opsb_today());
begin
  select * into a from public.hostel_allocation where id = p_allocation and school_id = public.current_school_id() for update;
  if a.id is null or a.to_date is not null and a.to_date < app.opsb_today() then raise exception 'Unknown or past stay'; end if;
  if not app.opsb_sees_room(a.room_id, 'staff') then raise exception 'This room is not in your hostel or block'; end if;
  if v_on < a.from_date then
    if a.from_date > app.opsb_today() then delete from public.hostel_allocation where id = a.id; return; end if;
    raise exception 'The leaving date is before the stay started (%)', a.from_date;
  end if;
  update public.hostel_allocation set to_date = v_on where id = a.id;
end $$;

-- room change: the old stay ends the day before, the new one starts on p_on (same day stays are just moved)
create or replace function public.ops_hostel_move(p_allocation bigint, p_room bigint, p_bed int, p_on date default null, p_request bigint default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare a public.hostel_allocation; r public.hostel_room; v_on date := coalesce(p_on, app.opsb_today()); v_id bigint;
begin
  select * into a from public.hostel_allocation where id = p_allocation and school_id = public.current_school_id() for update;
  if a.id is null or a.to_date is not null then raise exception 'Unknown or ended stay'; end if;
  select * into r from public.hostel_room where id = p_room and school_id = public.current_school_id();
  if r.id is null then raise exception 'Unknown room'; end if;
  if not (app.opsb_sees_room(a.room_id, 'staff') and app.opsb_sees_room(r.id, 'staff')) then raise exception 'Both rooms must be in your hostel or block'; end if;
  if p_bed is null or p_bed < 1 or p_bed > r.beds then raise exception 'Room % has beds 1 to %', r.name, r.beds; end if;
  if v_on < app.opsb_today() - 7 or v_on > app.opsb_today() + 60 then raise exception 'The move date is within 7 days back and 60 days ahead'; end if;
  if exists (select 1 from public.hostel_allocation x where x.room_id = r.id and x.bed_no = p_bed and x.id <> a.id and (x.to_date is null or x.to_date >= v_on)) then raise exception 'That bed is taken'; end if;
  if a.from_date >= v_on then
    update public.hostel_allocation set room_id = r.id, bed_no = p_bed where id = a.id; v_id := a.id;
  else
    update public.hostel_allocation set to_date = v_on - 1 where id = a.id;
    insert into public.hostel_allocation (school_id, room_id, bed_no, student_id, from_date) values (a.school_id, r.id, p_bed, a.student_id, v_on) returning id into v_id;
  end if;
  if p_request is not null then
    update public.hostel_complaint set status = 'resolved', resolution = left('Moved to ' || r.name || ' bed ' || p_bed || ' from ' || to_char(v_on, 'DD Mon'), 500), resolved_at = now(), updated_at = now()
     where id = p_request and kind = 'room_change' and student_id = a.student_id and status in ('open', 'in_progress');
  end if;
  return v_id;
end $$;

-- ------------------------------------------------------------------ passes (hostel_pass stays the one table)
-- passes for a hostel or one block: open (pending, approved, out), late (out past time, back late in 14 days) or recent (30 days)
create or replace function public.ops_hostel_passes(p_hostel bigint, p_block bigint default null, p_view text default 'open')
returns table (id bigint, student_id bigint, student_name text, room text, kind text, reason text, out_at timestamptz, back_by timestamptz,
               status text, decision_note text, left_at timestamptz, returned_at timestamptz, late_minutes int, can_act boolean)
language sql stable security definer set search_path = '' as $$
  select p.id, p.student_id, s.full_name, r.name, p.kind, p.reason, p.out_at, p.back_by, p.status, p.decision_note, p.left_at, p.returned_at,
         case when p.status = 'out' and now() > p.back_by then (extract(epoch from now() - p.back_by) / 60)::int
              when p.status = 'back' and p.returned_at > p.back_by then (extract(epoch from p.returned_at - p.back_by) / 60)::int end,
         app.runs_hostel(p.hostel_id) or coalesce(app.ops_in_unit(app.opsb_room_unit(r.id), 'staff'), false)
  from public.hostel_pass p join public.student s on s.id = p.student_id
  left join public.hostel_room r on r.id = app.opsb_student_room(p.student_id)
  where p.hostel_id = p_hostel and p.school_id = public.current_school_id()
    and (case when p_block is null then app.runs_hostel(p_hostel) or app.ops_in_unit(app.opsb_hostel_unit(p_hostel), 'viewer')
              else r.block_unit_id = p_block and (app.runs_hostel(p_hostel) or app.ops_in_unit(p_block, 'viewer')) end)
    and (case coalesce(p_view, 'open')
           when 'open' then p.status in ('pending', 'approved', 'out')
           when 'late' then (p.status = 'out' and now() > p.back_by) or (p.status = 'back' and p.returned_at > p.back_by and p.returned_at > now() - interval '14 days')
           else p.created_at > now() - interval '30 days' end)
  order by (p.status = 'pending') desc, p.out_at limit 300;
$$;

-- a pass given by hostel staff (already approved), for example an emergency home visit
create or replace function public.ops_hostel_pass_issue(p_student bigint, p_kind text, p_reason text, p_out timestamptz, p_back timestamptz) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_hostel bigint; v_id bigint;
begin
  if not app.opsb_sees_student(p_student, 'staff') then raise exception 'This student does not live in your hostel or block'; end if;
  v_hostel := app.student_hostel(p_student);
  if p_kind not in ('outing', 'home') then raise exception 'Choose outing or home'; end if;
  if nullif(trim(p_reason), '') is null or char_length(trim(p_reason)) < 3 then raise exception 'Give the reason'; end if;
  if p_back <= p_out then raise exception 'The return is after the leaving time'; end if;
  if p_out < now() - interval '6 hours' then raise exception 'The leaving time has passed'; end if;
  if p_back - p_out > interval '60 days' then raise exception 'Up to 60 days'; end if;
  if exists (select 1 from public.hostel_pass where student_id = p_student and status in ('pending', 'approved', 'out') and tstzrange(out_at, back_by) && tstzrange(p_out, p_back)) then raise exception 'A pass for that time already exists'; end if;
  insert into public.hostel_pass (school_id, student_id, hostel_id, kind, reason, out_at, back_by, status, requested_by, decided_by, decision_note)
  values (public.current_school_id(), p_student, v_hostel, p_kind, left(trim(p_reason), 300), p_out, p_back, 'approved', auth.uid(), app.my_staff_id(), 'Given by the hostel')
  returning id into v_id;
  perform public.notify_family(public.current_school_id(), 'announcement', 'hpass:' || v_id || ':issued', p_student,
    jsonb_build_object('out', to_char(p_out at time zone 'Asia/Kolkata', 'DD Mon HH24:MI'), 'back', to_char(p_back at time zone 'Asia/Kolkata', 'DD Mon HH24:MI')),
    'Hostel pass given', 'The hostel gave a pass from {out} to {back}.', '/dashboard/hostel');
  perform app.ops_audit_write('hostel', app.opsb_room_unit(app.opsb_student_room(p_student)), 'hostel_pass_issued', 'hostel_pass', v_id::text, null, null);
  return v_id;
end $$;

-- approve, decline, mark left, mark back or cancel a pass (hostel staff, or block staff for a resident of their block)
create or replace function public.ops_hostel_pass_step(p_id bigint, p_step text, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.hostel_pass; v_title text; v_body text;
begin
  select * into p from public.hostel_pass where id = p_id and school_id = public.current_school_id() for update;
  if p.id is null then raise exception 'Unknown pass'; end if;
  if not (app.runs_hostel(p.hostel_id) or app.opsb_sees_student(p.student_id, 'staff')) then raise exception 'Only the hostel staff can do this'; end if;
  if p_step = 'approve' and p.status = 'pending' then
    update public.hostel_pass set status = 'approved', decided_by = app.my_staff_id(), decision_note = left(nullif(trim(p_note), ''), 300) where id = p.id;
    v_title := 'Hostel pass approved'; v_body := 'The hostel pass from {out} to {back} is approved.';
  elsif p_step = 'decline' and p.status = 'pending' then
    if nullif(trim(p_note), '') is null then raise exception 'Say why it is declined'; end if;
    update public.hostel_pass set status = 'declined', decided_by = app.my_staff_id(), decision_note = left(trim(p_note), 300) where id = p.id;
    v_title := 'Hostel pass declined'; v_body := 'The hostel pass was declined: ' || left(trim(p_note), 300);
  elsif p_step = 'cancel' and p.status in ('pending', 'approved') then
    if nullif(trim(p_note), '') is null then raise exception 'Say why it is cancelled'; end if;
    update public.hostel_pass set status = 'cancelled', decided_by = app.my_staff_id(), decision_note = left(trim(p_note), 300) where id = p.id;
    v_title := 'Hostel pass cancelled'; v_body := 'The hostel cancelled the pass: ' || left(trim(p_note), 300);
  elsif p_step = 'left' and p.status = 'approved' then
    update public.hostel_pass set status = 'out', left_at = now() where id = p.id;
    v_title := 'Left the hostel'; v_body := 'Left the hostel at {now}; due back by {back}.';
  elsif p_step = 'back' and p.status = 'out' then
    update public.hostel_pass set status = 'back', returned_at = now() where id = p.id;
    v_title := case when now() > p.back_by then 'Back at the hostel (late)' else 'Back at the hostel' end; v_body := 'Back at the hostel at {now}.';
  else raise exception 'That step is not possible now';
  end if;
  perform public.notify_family(p.school_id, 'announcement', 'hpass:' || p.id || ':' || p_step, p.student_id,
    jsonb_build_object('out', to_char(p.out_at at time zone 'Asia/Kolkata', 'DD Mon HH24:MI'), 'back', to_char(p.back_by at time zone 'Asia/Kolkata', 'DD Mon HH24:MI'), 'now', to_char(now() at time zone 'Asia/Kolkata', 'DD Mon HH24:MI')),
    v_title, v_body, '/dashboard/hostel');
  if p_step in ('approve', 'decline', 'cancel') then
    perform app.ops_audit_write('hostel', app.opsb_hostel_unit(p.hostel_id), 'hostel_pass_' || p_step, 'hostel_pass', p.id::text, null, jsonb_build_object('note', left(p_note, 300)));
  end if;
end $$;

-- a new pass request (asked on CampusTwin) also tells the hostel unit staff of the student's hostel or block
create or replace function public.opsb_hostel_pass_notify() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  if new.status <> 'pending' then return null; end if;
  for r in select distinct s.staff_id from public.ops_unit_staff s
             where s.unit_id in (app.opsb_hostel_unit(new.hostel_id), app.opsb_room_unit(app.opsb_student_room(new.student_id)))
               and s.unit_role in ('head', 'staff') and (s.ends_on is null or s.ends_on >= app.opsb_today()) and (s.starts_on is null or s.starts_on <= app.opsb_today())
               and s.staff_id is distinct from (select h.warden_staff_id from public.hostel h where h.id = new.hostel_id) loop
    perform public.notify_safe(new.school_id, 'announcement', 'hpass:' || new.id || ':ops:' || r.staff_id, null, r.staff_id, null,
      jsonb_build_object('who', (select full_name from public.student where id = new.student_id)), 'Hostel pass asked', '{who} asked for a hostel pass. See Hostel in Operations.', '/hostel/passes');
  end loop;
  return null;
end $$;
drop trigger if exists trg_opsb_hostel_pass_notify on public.hostel_pass;
create trigger trg_opsb_hostel_pass_notify after insert on public.hostel_pass for each row execute function public.opsb_hostel_pass_notify();

-- ------------------------------------------------------------------ nightly roll for a hostel or one block
create or replace function public.ops_hostel_roll_sheet(p_hostel bigint, p_block bigint, p_day date)
returns table (student_id bigint, student_name text, room text, status text, on_pass boolean)
language sql stable security definer set search_path = '' as $$
  select s.id, s.full_name, r.name || coalesce(' / ' || a.bed_no, ''), hr.status,
    exists (select 1 from public.hostel_pass hp where hp.student_id = s.id and hp.left_at is not null
            and hp.left_at <= (case when p_day = app.opsb_today() then now() else (p_day + time '21:00') at time zone 'Asia/Kolkata' end)
            and coalesce(hp.returned_at, hp.back_by) >= (case when p_day = app.opsb_today() then now() else (p_day + time '21:00') at time zone 'Asia/Kolkata' end))
  from public.hostel_allocation a join public.hostel_room r on r.id = a.room_id join public.student s on s.id = a.student_id
  left join public.hostel_roll hr on hr.hostel_id = p_hostel and hr.on_date = p_day and hr.student_id = s.id
  where r.hostel_id = p_hostel and a.from_date <= p_day and (a.to_date is null or a.to_date >= p_day)
    and (p_block is null or r.block_unit_id = p_block)
    and app.opsb_unit_scope(p_hostel, p_block, 'viewer')
  order by r.name, a.bed_no, s.full_name;
$$;

create or replace function public.ops_hostel_mark_roll(p_hostel bigint, p_block bigint, p_day date, p_absent bigint[]) returns int
language plpgsql security definer set search_path = '' as $$
declare n int; r record;
begin
  if not app.opsb_unit_scope(p_hostel, p_block, 'staff') then raise exception 'Only the staff of this hostel or block can take the roll'; end if;
  if p_day > app.opsb_today() or p_day < app.opsb_today() - 3 then raise exception 'The roll is for today or the last three days'; end if;
  insert into public.hostel_roll (school_id, hostel_id, on_date, student_id, status, marked_by)
  select public.current_school_id(), p_hostel, p_day, x.student_id,
         case when x.on_pass then 'on_pass' when x.student_id = any(coalesce(p_absent, '{}')) then 'absent' else 'present' end, app.my_staff_id()
  from public.ops_hostel_roll_sheet(p_hostel, p_block, p_day) x
  on conflict (hostel_id, on_date, student_id) do update set status = excluded.status, marked_by = excluded.marked_by, marked_at = now();
  get diagnostics n = row_count;
  for r in select x.student_id from public.ops_hostel_roll_sheet(p_hostel, p_block, p_day) x where not x.on_pass and x.student_id = any(coalesce(p_absent, '{}')) loop
    perform public.notify_family(public.current_school_id(), 'announcement', 'hroll:' || p_hostel || ':' || p_day || ':' || r.student_id, r.student_id,
      jsonb_build_object('day', to_char(p_day, 'DD Mon')), 'Not at the hostel roll call', 'Not present at the hostel roll call on {day}. Please contact the warden.', '/dashboard/hostel');
  end loop;
  return n;
end $$;

-- ------------------------------------------------------------------ hostel desk: check-in / check-out and visitors
-- out: an approved pass for now is marked left; in: a pass that is out is marked back. Without a pass the movement is
-- still written down, with a warning. Visitors are written down with whom they visit.
create or replace function public.ops_hostel_checkin(p_hostel bigint, p_kind text, p_code text default null, p_student bigint default null,
  p_note text default null, p_visitor_name text default null, p_visitor_relation text default null, p_visitor_phone text default null)
returns table (ok boolean, message text, student_name text, room text, pass_id bigint)
language plpgsql security definer set search_path = '' as $$
declare v_stu bigint := p_student; v_room bigint; v_unit bigint; p public.hostel_pass; v_msg text; v_name text; v_room_name text;
begin
  if p_kind not in ('in', 'out', 'visitor_in', 'visitor_out') then raise exception 'Choose in, out, visitor in or visitor out'; end if;
  if v_stu is null and nullif(trim(p_code), '') is not null then v_stu := app.opsb_resolve_student(p_code); end if;
  if p_kind in ('in', 'out') and v_stu is null then return query select false, 'No student found for that card or number', null::text, null::text, null::bigint; return; end if;
  if v_stu is not null then
    v_room := app.opsb_student_room(v_stu);
    if v_room is null or (select hostel_id from public.hostel_room where id = v_room) <> p_hostel then
      select full_name into v_name from public.student where id = v_stu and school_id = public.current_school_id();
      return query select false, 'Not a resident of this hostel', v_name, null::text, null::bigint; return;
    end if;
    if not app.opsb_sees_room(v_room, 'staff') then raise exception 'This student does not live in your hostel or block'; end if;
    v_unit := app.opsb_room_unit(v_room);
  else
    if not (app.runs_hostel(p_hostel) or exists (select 1 from public.ops_unit b where b.kind = 'block' and b.parent_id = app.opsb_hostel_unit(p_hostel) and app.ops_in_unit(b.id, 'staff'))) then
      raise exception 'Only the hostel staff can write the visitor book';
    end if;
    v_unit := coalesce((select b.id from public.ops_unit b where b.kind = 'block' and b.parent_id = app.opsb_hostel_unit(p_hostel) and app.ops_in_unit(b.id, 'staff')
                          and not app.runs_hostel(p_hostel) order by b.id limit 1), app.opsb_hostel_unit(p_hostel));
  end if;
  if p_kind in ('visitor_in', 'visitor_out') and nullif(trim(p_visitor_name), '') is null then raise exception 'Give the visitor''s name'; end if;
  select s.full_name, r.name into v_name, v_room_name from public.student s left join public.hostel_room r on r.id = v_room where s.id = v_stu;

  if p_kind = 'out' then
    select * into p from public.hostel_pass x where x.student_id = v_stu and x.status = 'approved' and now() between x.out_at - interval '3 hours' and x.back_by order by x.out_at limit 1 for update;
    if p.id is not null then
      update public.hostel_pass set status = 'out', left_at = now() where id = p.id;
      perform public.notify_family(p.school_id, 'announcement', 'hpass:' || p.id || ':left', p.student_id,
        jsonb_build_object('now', to_char(now() at time zone 'Asia/Kolkata', 'DD Mon HH24:MI'), 'back', to_char(p.back_by at time zone 'Asia/Kolkata', 'DD Mon HH24:MI')),
        'Left the hostel', 'Left the hostel at {now}; due back by {back}.', '/dashboard/hostel');
      v_msg := 'Out on pass; due back ' || to_char(p.back_by at time zone 'Asia/Kolkata', 'DD Mon HH24:MI');
    else v_msg := 'Out without an approved pass: written down';
    end if;
  elsif p_kind = 'in' then
    select * into p from public.hostel_pass x where x.student_id = v_stu and x.status = 'out' order by x.left_at desc limit 1 for update;
    if p.id is not null then
      update public.hostel_pass set status = 'back', returned_at = now() where id = p.id;
      perform public.notify_family(p.school_id, 'announcement', 'hpass:' || p.id || ':back', p.student_id,
        jsonb_build_object('now', to_char(now() at time zone 'Asia/Kolkata', 'DD Mon HH24:MI')),
        case when now() > p.back_by then 'Back at the hostel (late)' else 'Back at the hostel' end, 'Back at the hostel at {now}.', '/dashboard/hostel');
      v_msg := case when now() > p.back_by then 'Back, late by ' || (extract(epoch from now() - p.back_by) / 60)::int || ' minutes' else 'Back on time' end;
    else v_msg := 'In: written down';
    end if;
  else v_msg := case p_kind when 'visitor_in' then 'Visitor in: written down' else 'Visitor out: written down' end;
  end if;
  insert into public.hostel_checkin_log (school_id, unit_id, hostel_id, student_id, kind, pass_id, visitor_name, visitor_relation, visitor_phone, note, by_staff)
  values (public.current_school_id(), v_unit, p_hostel, v_stu, p_kind, p.id, left(nullif(trim(p_visitor_name), ''), 80), left(nullif(trim(p_visitor_relation), ''), 40),
          nullif(trim(p_visitor_phone), ''), left(nullif(trim(p_note), ''), 200), app.my_staff_id());
  return query select true, v_msg, v_name, v_room_name, p.id;
end $$;

create or replace function public.ops_hostel_checkins(p_hostel bigint, p_block bigint default null, p_day date default null)
returns table (id bigint, at timestamptz, kind text, student_id bigint, student_name text, room text, visitor_name text, visitor_relation text,
               visitor_phone text, note text, pass_id bigint, by_name text)
language sql stable security definer set search_path = '' as $$
  select l.id, l.at, l.kind, l.student_id, s.full_name, r.name, l.visitor_name, l.visitor_relation, l.visitor_phone, l.note, l.pass_id, st.full_name
  from public.hostel_checkin_log l left join public.student s on s.id = l.student_id
  left join public.hostel_room r on r.id = app.opsb_student_room(l.student_id) left join public.staff st on st.id = l.by_staff
  where l.hostel_id = p_hostel and l.school_id = public.current_school_id()
    and (l.at at time zone 'Asia/Kolkata')::date = coalesce(p_day, app.opsb_today())
    and (case when p_block is null then app.runs_hostel(p_hostel) or app.ops_in_unit(app.opsb_hostel_unit(p_hostel), 'viewer')
              else l.unit_id = p_block and (app.runs_hostel(p_hostel) or app.ops_in_unit(p_block, 'viewer')) end)
  order by l.at desc limit 500;
$$;

-- ------------------------------------------------------------------ complaints, room-change requests, discipline notes
-- raised by a resident or the family (complaint, room change) or by hostel staff (any kind, for a student or a room)
create or replace function public.ops_hostel_complaint_raise(p_kind text, p_category text, p_title text, p_detail text default null,
  p_student bigint default null, p_room bigint default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_room bigint := p_room; v_staff boolean; v_id bigint; v_hostel bigint;
begin
  if p_kind not in ('complaint', 'room_change', 'discipline') then raise exception 'Unknown kind'; end if;
  if p_student is not null then
    if p_room is not null and p_room is distinct from app.opsb_student_room(p_student) then raise exception 'That is not the student''s room'; end if;
    v_room := app.opsb_student_room(p_student);
    if v_room is null then raise exception 'This student has no hostel room'; end if;
  end if;
  if v_room is null then raise exception 'Choose the student or the room'; end if;
  v_staff := app.opsb_sees_room(v_room, 'staff');
  if not v_staff then
    if p_student is null or not app.owns_student(p_student) then raise exception 'Not allowed'; end if;
    if p_kind = 'discipline' then raise exception 'Not allowed'; end if;
    if (select count(*) from public.hostel_complaint where student_id = p_student and status in ('open', 'in_progress')) >= 5 then raise exception 'Up to 5 open complaints at a time'; end if;
  end if;
  if p_kind = 'discipline' and p_student is null then raise exception 'A discipline note is about a student'; end if;
  if nullif(trim(p_title), '') is null or char_length(trim(p_title)) < 3 then raise exception 'Give a short title'; end if;
  select hostel_id into v_hostel from public.hostel_room where id = v_room;
  insert into public.hostel_complaint (school_id, unit_id, hostel_id, room_id, student_id, kind, category, title, detail, raised_by, raised_by_staff)
  values (public.current_school_id(), app.opsb_room_unit(v_room), v_hostel, v_room, p_student, p_kind,
          case when p_category in ('room', 'electrical', 'plumbing', 'cleaning', 'furniture', 'internet', 'water', 'security', 'mess', 'roommate', 'noise', 'conduct', 'other') then p_category else 'other' end,
          left(trim(p_title), 120), left(nullif(trim(p_detail), ''), 1000), auth.uid(), case when v_staff then app.my_staff_id() end)
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.ops_hostel_complaints(p_hostel bigint, p_block bigint default null, p_status text default 'open', p_kind text default null)
returns table (id bigint, kind text, category text, title text, detail text, status text, student_id bigint, student_name text, room text,
               assigned_staff_id bigint, assigned_name text, resolution text, raised_by_family boolean, created_at timestamptz, resolved_at timestamptz, can_act boolean)
language sql stable security definer set search_path = '' as $$
  select c.id, c.kind, c.category, c.title, c.detail, c.status, c.student_id, s.full_name, r.name, c.assigned_staff_id, st.full_name, c.resolution,
         c.raised_by_staff is null, c.created_at, c.resolved_at, app.runs_hostel(c.hostel_id) or app.ops_in_unit(c.unit_id, 'staff')
  from public.hostel_complaint c left join public.student s on s.id = c.student_id left join public.hostel_room r on r.id = c.room_id
  left join public.staff st on st.id = c.assigned_staff_id
  where c.hostel_id = p_hostel and c.school_id = public.current_school_id()
    and (case when p_block is null then app.runs_hostel(p_hostel) or app.ops_in_unit(app.opsb_hostel_unit(p_hostel), 'viewer')
              else c.unit_id = p_block and (app.runs_hostel(p_hostel) or app.ops_in_unit(p_block, 'viewer')) end)
    and (case coalesce(p_status, 'open') when 'open' then c.status in ('open', 'in_progress') when 'done' then c.status in ('resolved', 'closed') else true end)
    and (p_kind is null or c.kind = p_kind)
  order by (c.status = 'open') desc, c.created_at desc limit 300;
$$;

-- assign, start, resolve (with what was done), close, reopen
create or replace function public.ops_hostel_complaint_step(p_id bigint, p_step text, p_note text default null, p_staff bigint default null) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.hostel_complaint;
begin
  select * into c from public.hostel_complaint where id = p_id and school_id = public.current_school_id() for update;
  if c.id is null then raise exception 'Unknown complaint'; end if;
  if not (app.runs_hostel(c.hostel_id) or app.ops_in_unit(c.unit_id, 'staff')) then raise exception 'Only the hostel staff can do this'; end if;
  if p_step = 'assign' then
    if p_staff is null or not exists (select 1 from public.staff where id = p_staff and school_id = c.school_id and left_on is null) then raise exception 'Choose a staff member'; end if;
    update public.hostel_complaint set assigned_staff_id = p_staff, status = case when status = 'open' then 'in_progress' else status end, updated_at = now() where id = c.id;
    perform public.notify_safe(c.school_id, 'announcement', 'hcomp:' || c.id || ':assign:' || p_staff, null, p_staff, null, jsonb_build_object('t', c.title),
      'Hostel complaint for you', '{t}', '/hostel/complaints');
  elsif p_step = 'start' and c.status = 'open' then update public.hostel_complaint set status = 'in_progress', updated_at = now() where id = c.id;
  elsif p_step = 'resolve' and c.status in ('open', 'in_progress') then
    if nullif(trim(p_note), '') is null then raise exception 'Say what was done'; end if;
    update public.hostel_complaint set status = 'resolved', resolution = left(trim(p_note), 500), resolved_at = now(), updated_at = now() where id = c.id;
    if c.kind <> 'discipline' and c.student_id is not null and c.raised_by_staff is null then
      perform public.notify_family(c.school_id, 'announcement', 'hcomp:' || c.id || ':resolved', c.student_id, jsonb_build_object('t', c.title, 'n', left(trim(p_note), 200)),
        'Hostel complaint resolved', '{t}: {n}', '/dashboard/hostel');
    end if;
  elsif p_step = 'close' and c.status in ('open', 'in_progress', 'resolved') then
    update public.hostel_complaint set status = 'closed', resolution = coalesce(left(nullif(trim(p_note), ''), 500), resolution), resolved_at = coalesce(resolved_at, now()), updated_at = now() where id = c.id;
  elsif p_step = 'reopen' and c.status in ('resolved', 'closed') then
    update public.hostel_complaint set status = 'open', resolved_at = null, updated_at = now() where id = c.id;
  else raise exception 'That step is not possible now';
  end if;
end $$;

-- a family's own complaints and room-change requests (never discipline notes), for CampusTwin
create or replace function public.my_hostel_complaints(p_student bigint)
returns table (id bigint, kind text, category text, title text, status text, resolution text, created_at timestamptz, resolved_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select c.id, c.kind, c.category, c.title, c.status, c.resolution, c.created_at, c.resolved_at from public.hostel_complaint c
   where c.student_id = p_student and c.kind <> 'discipline' and app.owns_student(p_student) and c.school_id = public.current_school_id()
   order by c.created_at desc limit 50;
$$;

-- grants: every ops_hostel_* function checks the person itself
do $$ declare f text; begin
  foreach f in array array['public.ops_hostel_list()', 'public.ops_hostel_blocks(bigint)', 'public.ops_hostel_rooms(bigint)',
    'public.ops_hostel_room_save(bigint, bigint, text, int, int, bigint)', 'public.ops_hostel_room_remove(bigint)', 'public.ops_hostel_find_students(text)',
    'public.ops_hostel_allot(bigint, int, bigint, date)', 'public.ops_hostel_vacate(bigint, date)', 'public.ops_hostel_move(bigint, bigint, int, date, bigint)',
    'public.ops_hostel_passes(bigint, bigint, text)', 'public.ops_hostel_pass_issue(bigint, text, text, timestamptz, timestamptz)', 'public.ops_hostel_pass_step(bigint, text, text)',
    'public.ops_hostel_roll_sheet(bigint, bigint, date)', 'public.ops_hostel_mark_roll(bigint, bigint, date, bigint[])',
    'public.ops_hostel_checkin(bigint, text, text, bigint, text, text, text, text)', 'public.ops_hostel_checkins(bigint, bigint, date)',
    'public.ops_hostel_complaint_raise(text, text, text, text, bigint, bigint)', 'public.ops_hostel_complaints(bigint, bigint, text, text)',
    'public.ops_hostel_complaint_step(bigint, text, text, bigint)', 'public.my_hostel_complaints(bigint)', 'public.ops_hostel_setup(bigint, text)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
revoke all on function public.opsb_room_block_guard(), public.opsb_hostel_pass_notify() from public, anon, authenticated;
commit;
notify pgrst, 'reload schema';
