-- 0909 Hostel booking from CampusTwin, allotment by hostel staff in Operations (owner, 10 Dec 2026).
--
-- Editions: on by default for colleges and universities (public.is_higher_ed); a school only when the office switches it on (boarding
-- schools). ops.hostel_booking_setting holds the institution's own choice; without a row the edition default applies.
--
-- Flow:
--   * Operations (hostel head or office, app.ops_manages('hostel')) opens a booking window: dates, check-in day, who may apply (years,
--     gender, programmes; empty = everyone), up to 1-3 choices, roommate requests, first come or merit, an optional booking fee (and
--     whether it must be paid before a room is given), and the room types on offer (ops.hostel_booking_option: hostel, beds per room,
--     a label, the hostel fee charged on confirmation, seats).
--   * CampusTwin (student, or parent for a school): sees open windows they may apply to, the room types with fees and seats left, picks
--     choices in order and an optional roommate (admission or university number), submits; the booking fee is raised at once through
--     public.ct_raise_bill (CampusTwin fees, or Finance for a cut-over school) and paid in Fees with the existing online payment.
--   * Operations, hostel staff (the hostel's staff for their hostel; the head or office for all): the application list; auto-allot
--     (by preference, then merit or first come, gender, roommate pairing, seats and free beds) or allot / re-allot by hand; approve
--     (confirm: the bed is booked in ops.hostel_allocation from the check-in day and the hostel fee is billed), reject or move to the
--     waiting list with a reason; check in. The waiting list is ranked (merit or first come); when a bed is freed (a stay ended or
--     removed, an offer withdrawn or rejected) the first student on the list who fits is offered it automatically and told.
--     Vacating, room changes and swaps stay in the existing hostel screens (ops_hostel_vacate, ops_hostel_move, room-change requests).
--   * The student sees: Applied -> Waiting list #12 -> Room offered -> Allotted Room B-204 (check-in day) -> Checked in.
-- Statuses: submitted, waitlisted, allotted (offered, not yet confirmed), confirmed, checked_in, rejected, withdrawn.
-- Every table: school_id with the restrictive school rule; writes only through the functions below; internal helpers ops._hb_* are
-- revoked from public, anon and authenticated. Self-test: scripts/test-0909.sql. Needs 0315, 0650, 0866.
begin;

create table if not exists ops.hostel_booking_setting (
  school_id  bigint primary key references public.school(id) on delete cascade,
  enabled    boolean not null,
  updated_by bigint references public.staff(id) on delete set null,
  updated_at timestamptz not null default now()
);
create index if not exists idx_fk_hb_setting_by on ops.hostel_booking_setting (updated_by) where updated_by is not null;

create table if not exists ops.hostel_booking_window (
  id               bigint generated always as identity primary key,
  school_id        bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  name             text not null check (char_length(btrim(name)) between 2 and 80),
  opens_at         timestamptz not null,
  closes_at        timestamptz not null,
  check_in         date,
  status           text not null default 'draft' check (status in ('draft', 'open', 'closed', 'done')),
  max_choices      smallint not null default 3 check (max_choices between 1 and 3),
  roommates        boolean not null default true,
  allot_by         text not null default 'first_come' check (allot_by in ('first_come', 'merit')),
  booking_fee      numeric(10,2) not null default 0 check (booking_fee >= 0),
  pay_first        boolean not null default false,
  fee_due_days     smallint not null default 7 check (fee_due_days between 0 and 60),
  rule_years       int[] not null default '{}',
  rule_genders     text[] not null default '{}',
  rule_programmes  bigint[] not null default '{}',
  note             text check (note is null or char_length(note) <= 500),
  created_by       bigint references public.staff(id) on delete set null,
  created_at       timestamptz not null default now(),
  check (closes_at > opens_at)
);
create index if not exists idx_hb_window_school on ops.hostel_booking_window (school_id, status);
create index if not exists idx_fk_hb_window_by on ops.hostel_booking_window (created_by) where created_by is not null;

create table if not exists ops.hostel_booking_option (
  id        bigint generated always as identity primary key,
  school_id bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  window_id bigint not null references ops.hostel_booking_window(id) on delete cascade,
  hostel_id bigint not null references ops.hostel(id) on delete restrict,
  sharing   smallint not null check (sharing between 1 and 20),
  label     text not null check (char_length(btrim(label)) between 2 and 60),
  fee       numeric(12,2) not null default 0 check (fee >= 0),
  seats     int not null check (seats between 1 and 5000),
  unique (window_id, hostel_id, sharing, label)
);
create index if not exists idx_hb_option_window on ops.hostel_booking_option (window_id);
create index if not exists idx_fk_hb_option_hostel on ops.hostel_booking_option (hostel_id);
create index if not exists idx_hb_option_school on ops.hostel_booking_option (school_id);

create table if not exists ops.hostel_booking_app (
  id             bigint generated always as identity primary key,
  school_id      bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  window_id      bigint not null references ops.hostel_booking_window(id) on delete cascade,
  student_id     bigint not null references public.student(id) on delete cascade,
  choices        bigint[] not null check (cardinality(choices) between 1 and 3),
  roommate_id    bigint references public.student(id) on delete set null,
  note           text check (note is null or char_length(note) <= 300),
  status         text not null default 'submitted' check (status in ('submitted', 'waitlisted', 'allotted', 'confirmed', 'checked_in', 'rejected', 'withdrawn')),
  merit          numeric(8,2),
  booking_bill_id bigint,
  fee_bill_id    bigint,
  option_id      bigint references ops.hostel_booking_option(id) on delete set null,
  room_id        bigint references ops.hostel_room(id) on delete set null,
  bed_no         smallint,
  allocation_id  bigint references ops.hostel_allocation(id) on delete set null,
  reason         text check (reason is null or char_length(reason) <= 200),
  decided_by     bigint references public.staff(id) on delete set null,
  submitted_at   timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  checked_in_at  timestamptz,
  unique (window_id, student_id)
);
create index if not exists idx_hb_app_window on ops.hostel_booking_app (window_id, status);
create index if not exists idx_hb_app_student on ops.hostel_booking_app (student_id);
create index if not exists idx_hb_app_school on ops.hostel_booking_app (school_id);
create index if not exists idx_hb_app_room on ops.hostel_booking_app (room_id, bed_no) where room_id is not null;
create index if not exists idx_fk_hb_app_mate on ops.hostel_booking_app (roommate_id) where roommate_id is not null;
create index if not exists idx_fk_hb_app_option on ops.hostel_booking_app (option_id) where option_id is not null;
create index if not exists idx_fk_hb_app_alloc on ops.hostel_booking_app (allocation_id) where allocation_id is not null;
create index if not exists idx_fk_hb_app_by on ops.hostel_booking_app (decided_by) where decided_by is not null;

do $$ declare t text; begin
  foreach t in array array['hostel_booking_setting', 'hostel_booking_window', 'hostel_booking_option', 'hostel_booking_app'] loop
    execute format('alter table ops.%I enable row level security', t);
    execute format('drop policy if exists tenant_isolation on ops.%I', t);
    execute format('create policy tenant_isolation on ops.%I as restrictive for all to authenticated using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()))', t);
    execute format('revoke all on ops.%I from anon, authenticated', t);
    execute format('grant select on ops.%I to authenticated', t);
    execute format('grant all on ops.%I to service_role', t);
    perform app.ops_audit_attach(('ops.' || t)::regclass);
  end loop;
end $$;
drop policy if exists hbs_read on ops.hostel_booking_setting;
create policy hbs_read on ops.hostel_booking_setting for select to authenticated using (true);
drop policy if exists hbw_read on ops.hostel_booking_window;
create policy hbw_read on ops.hostel_booking_window for select to authenticated using (status <> 'draft' or app.ops_manages('hostel'));
drop policy if exists hbo_read on ops.hostel_booking_option;
create policy hbo_read on ops.hostel_booking_option for select to authenticated using (true);
drop policy if exists hba_read on ops.hostel_booking_app;
create policy hba_read on ops.hostel_booking_app for select to authenticated
  using (app.owns_student(student_id) or app.ops_manages('hostel') or app.ops_head('hostel') or app.opsb_sees_student(student_id, 'viewer'));

-- ------------------------------------------------------------------ helpers (internal)
create or replace function ops._hb_on(p_school bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select s.enabled from ops.hostel_booking_setting s where s.school_id = p_school), public.is_higher_ed(p_school)) $$;

-- why a student may not apply to a window (null: may apply)
create or replace function ops._hb_ineligible(p_window bigint, p_student bigint) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when s.id is null or s.status <> 'active' or s.school_id <> w.school_id then 'Only active students of the institution can apply'
    when cardinality(w.rule_genders) > 0 and not coalesce(s.gender::text = any(w.rule_genders), false) then 'This booking is not open to you'
    when cardinality(w.rule_years) > 0 and not coalesce(coalesce(c.year_no, c.level)::int = any(w.rule_years), false) then 'This booking is not open to your year'
    when cardinality(w.rule_programmes) > 0 and not coalesce(c.programme_id = any(w.rule_programmes), false) then 'This booking is not open to your programme'
  end
  from ops.hostel_booking_window w
  left join public.student s on s.id = p_student
  left join lateral (select cl.year_no, cl.level, cl.programme_id from public.student_enrollment e join public.section sec on sec.id = e.section_id
                       join public.class cl on cl.id = sec.class_id
                      where e.student_id = p_student and e.status = 'active'
                        and e.academic_year_id = (select y.id from public.academic_year y where y.school_id = w.school_id and y.is_current limit 1) limit 1) c on true
  where w.id = p_window $$;

-- the hostel staff who work an application's hostels: the head or office, or the staff of a hostel on offer in the window
create or replace function ops._hb_staff(p_window bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(app.ops_manages('hostel'), false)
      or exists (select 1 from ops.hostel_booking_option o where o.window_id = p_window and app.opsb_sees_hostel(o.hostel_id, 'staff')) $$;

-- a bill through the fee door (CampusTwin fees or Finance); a CampusTwin bill gets its one "hostel" line
create or replace function ops._hb_bill(p_school bigint, p_student bigint, p_amount numeric, p_label text, p_due date, p_source text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_year bigint; v_bill bigint;
begin
  select id into v_year from public.academic_year where school_id = p_school and is_current limit 1;
  if v_year is null then raise exception 'Set the current academic year first (Fees need it)'; end if;
  v_bill := public.ct_raise_bill(p_student, 'hostel', 'hostel', p_amount, left(p_label, 80), p_due, p_source, app.student_section(p_student, v_year), v_year, p_school);
  if fees.school_source(p_school) = 'ct' then
    insert into fees.fee_invoice_line (invoice_id, fee_head_id, amount, kind, label, school_id) values (v_bill, null, p_amount, 'hostel', left(p_label, 80), p_school);
  end if;
  return v_bill;
end $$;

-- cancel a bill nothing is paid on (true if cancelled or nothing to cancel)
create or replace function ops._hb_cancel_bill(p_bill bigint, p_reason text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_paid numeric;
begin
  if p_bill is null then return true; end if;
  select x.paid_amount into v_paid from fees.bill x where x.id = p_bill;
  if coalesce(v_paid, 0) > 0 then return false; end if;
  update fees.fee_invoice set status = 'cancelled' where id = p_bill and status <> 'cancelled';
  perform public.ct_cancel_bill(p_bill, left(p_reason, 200));
  return true;
end $$;

create or replace function ops._hb_tell(p_app bigint, p_key text, p_title text, p_body text, p_vars jsonb default '{}') returns void
language plpgsql security definer set search_path = '' as $$
declare v_school bigint; v_student bigint;
begin
  select x.school_id, x.student_id into v_school, v_student from ops.hostel_booking_app x where x.id = p_app;
  if v_student is null then return; end if;
  perform public.notify_family(v_school, 'announcement', 'hbook:' || p_app || ':' || p_key, v_student, p_vars, p_title, p_body, '/dashboard/hostel?tab=booking');
end $$;

-- places of a room type in use: offered (not yet confirmed) applications, and confirmed ones whose booked stay still runs at check-in
-- (a stay that ended or was removed gives its place back)
create or replace function ops._hb_taken(p_option bigint) returns int
language sql stable security definer set search_path = '' as $$
  select count(*)::int from ops.hostel_booking_app y join ops.hostel_booking_window w on w.id = y.window_id
   where y.option_id = p_option
     and (y.status = 'allotted'
          or (y.status in ('confirmed', 'checked_in') and exists (select 1 from ops.hostel_allocation al where al.id = y.allocation_id
                and (al.to_date is null or al.to_date >= greatest(coalesce(w.check_in, app.opsb_today()), app.opsb_today()))))) $$;

-- the place of an application on its window's waiting list (1 = next)
create or replace function ops._hb_rank(p_app bigint) returns int
language sql stable security definer set search_path = '' as $$
  select q.rk::int from (
    select a.id, row_number() over (order by case when w.allot_by = 'merit' then a.merit end desc nulls last, a.submitted_at, a.id) rk
      from ops.hostel_booking_app a join ops.hostel_booking_window w on w.id = a.window_id
     where a.window_id = (select x.window_id from ops.hostel_booking_app x where x.id = p_app) and a.status = 'waitlisted') q
  where q.id = p_app $$;

-- give beds: every waiting-list application in order, then up to p_limit new ones. A choice is taken when its seats are not used up
-- and a bed is free from the check-in day in a room of its hostel with that many beds (the roommate's room first), the hostel's
-- gender rule allowing. Applications not placed go on the waiting list. Waiting-list students placed are told.
create or replace function ops._hb_run(p_window bigint, p_limit int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare w ops.hostel_booking_window; a record; o ops.hostel_booking_option; v_from date; v_room bigint; v_bed int; v_mate_room bigint; i int;
  v_new int := 0; v_allot int := 0; v_wait int := 0; v_gender text; v_placed boolean;
begin
  select * into w from ops.hostel_booking_window where id = p_window for update;
  if w.id is null or w.status not in ('open', 'closed') then return jsonb_build_object('allotted', 0, 'waitlisted', 0, 'left', 0); end if;
  v_from := greatest(coalesce(w.check_in, app.opsb_today()), app.opsb_today());
  for a in select x.*, s.gender::text gender from ops.hostel_booking_app x join public.student s on s.id = x.student_id
            where x.window_id = w.id and x.status in ('submitted', 'waitlisted')
              and (not w.pay_first or x.booking_bill_id is null or public.ct_bill_state(x.booking_bill_id) = 'paid')
            order by case when w.allot_by = 'merit' then x.merit end desc nulls last, x.submitted_at, x.id loop
    if a.status = 'submitted' then
      if v_new >= coalesce(p_limit, 0) then continue; end if;
      v_new := v_new + 1;
    end if;
    v_placed := false;
    v_mate_room := (select m.room_id from ops.hostel_booking_app m where m.window_id = w.id and m.student_id = a.roommate_id
                      and m.status in ('allotted', 'confirmed', 'checked_in') limit 1);
    for i in 1 .. cardinality(a.choices) loop
      select * into o from ops.hostel_booking_option where id = a.choices[i] and window_id = w.id;
      if o.id is null then continue; end if;
      if ops._hb_taken(o.id) >= o.seats then continue; end if;
      select h.kind into v_gender from ops.hostel h where h.id = o.hostel_id;
      if (v_gender = 'boys' and a.gender = 'female') or (v_gender = 'girls' and a.gender = 'male') then continue; end if;
      select r.id, b.n into v_room, v_bed
        from ops.hostel_room r cross join lateral generate_series(1, r.beds) b(n)
       where r.hostel_id = o.hostel_id and r.beds = o.sharing
         and not exists (select 1 from ops.hostel_allocation al where al.room_id = r.id and al.bed_no = b.n and al.student_id <> a.student_id
                           and (al.to_date is null or al.to_date >= v_from))
         and not exists (select 1 from ops.hostel_booking_app z where z.room_id = r.id and z.bed_no = b.n and z.id <> a.id
                           and z.status = 'allotted')
       order by (r.id = v_mate_room) desc nulls last, r.name, b.n limit 1;
      if v_room is null then continue; end if;
      update ops.hostel_booking_app set status = 'allotted', option_id = o.id, room_id = v_room, bed_no = v_bed, reason = null, updated_at = now() where id = a.id;
      v_allot := v_allot + 1; v_placed := true;
      if a.status = 'waitlisted' then
        perform ops._hb_tell(a.id, 'offer' || v_room || '-' || v_bed, 'Hostel room offered',
          'A room is free for you: {room}. The hostel office will confirm it.',
          jsonb_build_object('room', (select h.name || ' ' || r.name from ops.hostel_room r join ops.hostel h on h.id = r.hostel_id where r.id = v_room)));
      end if;
      v_room := null;
      exit;
    end loop;
    if not v_placed and a.status = 'submitted' then
      update ops.hostel_booking_app set status = 'waitlisted', updated_at = now() where id = a.id;
      v_wait := v_wait + 1;
    end if;
  end loop;
  return jsonb_build_object('allotted', v_allot, 'waitlisted', v_wait,
    'left', (select count(*) from ops.hostel_booking_app x where x.window_id = w.id and x.status = 'submitted'));
end $$;

-- a bed freed in a hostel (a stay ended or removed): the waiting lists of the institution's running windows that offer that hostel move up
create or replace function ops._hb_on_alloc() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_w bigint; v_hostel bigint;
begin
  if coalesce(current_setting('ops.hb_busy', true), '') = '1' then return null; end if;
  if tg_op = 'UPDATE' and new.to_date is not distinct from old.to_date and new.room_id = old.room_id and new.bed_no = old.bed_no then return null; end if;
  select r.hostel_id into v_hostel from ops.hostel_room r where r.id = old.room_id;
  for v_w in select distinct w.id from ops.hostel_booking_window w join ops.hostel_booking_option o on o.window_id = w.id
              where w.school_id = old.school_id and w.status in ('open', 'closed') and o.hostel_id = v_hostel
                and exists (select 1 from ops.hostel_booking_app x where x.window_id = w.id and x.status = 'waitlisted') loop
    perform ops._hb_run(v_w, 0);
  end loop;
  return null;
end $$;
drop trigger if exists trg_hb_on_alloc on ops.hostel_allocation;
create trigger trg_hb_on_alloc after update or delete on ops.hostel_allocation for each row execute function ops._hb_on_alloc();

-- ------------------------------------------------------------------ the institution's switch
create or replace function public.ops_hostel_booking_settings() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('on', ops._hb_on(public.current_school_id()), 'higher_ed', public.is_higher_ed(public.current_school_id()),
    'chosen', exists (select 1 from ops.hostel_booking_setting s where s.school_id = public.current_school_id()),
    'manage', coalesce(app.ops_manages('hostel'), false)) $$;

create or replace function public.ops_hostel_booking_switch(p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(app.ops_manages('hostel'), false) then raise exception 'Only the hostel head or the office can switch hostel booking'; end if;
  insert into ops.hostel_booking_setting (school_id, enabled, updated_by) values (public.current_school_id(), coalesce(p_on, false), app.my_staff_id())
  on conflict (school_id) do update set enabled = excluded.enabled, updated_by = excluded.updated_by, updated_at = now();
end $$;

-- ------------------------------------------------------------------ windows and room types
create or replace function public.ops_hostel_booking_window_save(p_id bigint, p_name text, p_opens timestamptz, p_closes timestamptz, p_check_in date,
  p_max_choices int, p_roommates boolean, p_allot_by text, p_booking_fee numeric, p_pay_first boolean, p_years int[], p_genders text[], p_programmes bigint[],
  p_note text default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint; v_school bigint := public.current_school_id();
begin
  if not coalesce(app.ops_manages('hostel'), false) then raise exception 'Only the hostel head or the office can set up hostel booking'; end if;
  if not ops._hb_on(v_school) then raise exception 'Hostel booking is off for this institution; switch it on first'; end if;
  if char_length(btrim(coalesce(p_name, ''))) < 2 then raise exception 'Give the booking a name'; end if;
  if p_opens is null or p_closes is null or p_closes <= p_opens then raise exception 'The booking must close after it opens'; end if;
  if p_check_in is not null and (p_check_in < app.opsb_today() or p_check_in > app.opsb_today() + 366) then raise exception 'The check-in day is within a year from today'; end if;
  if coalesce(p_max_choices, 0) not between 1 and 3 then raise exception 'Students pick 1 to 3 choices'; end if;
  if p_allot_by not in ('first_come', 'merit') then raise exception 'Choose first come or merit'; end if;
  if coalesce(p_booking_fee, 0) < 0 or coalesce(p_booking_fee, 0) > 1000000 then raise exception 'Give the booking fee in rupees'; end if;
  if not (coalesce(p_genders, '{}') <@ array['male', 'female', 'other']::text[]) then raise exception 'Choose the genders from the list'; end if;
  if exists (select 1 from unnest(coalesce(p_programmes, '{}')) x where not exists (select 1 from public.programme pr where pr.id = x and pr.school_id = v_school)) then
    raise exception 'Unknown programme'; end if;
  if p_id is null then
    insert into ops.hostel_booking_window (school_id, name, opens_at, closes_at, check_in, max_choices, roommates, allot_by, booking_fee, pay_first,
                                           rule_years, rule_genders, rule_programmes, note, created_by)
    values (v_school, btrim(p_name), p_opens, p_closes, p_check_in, p_max_choices, coalesce(p_roommates, true), p_allot_by, coalesce(p_booking_fee, 0),
            coalesce(p_pay_first, false), coalesce(p_years, '{}'), coalesce(p_genders, '{}'), coalesce(p_programmes, '{}'), left(nullif(btrim(p_note), ''), 500), app.my_staff_id())
    returning id into v_id;
  else
    update ops.hostel_booking_window set name = btrim(p_name), opens_at = p_opens, closes_at = p_closes, check_in = p_check_in, max_choices = p_max_choices,
           roommates = coalesce(p_roommates, true), allot_by = p_allot_by, booking_fee = coalesce(p_booking_fee, 0), pay_first = coalesce(p_pay_first, false),
           rule_years = coalesce(p_years, '{}'), rule_genders = coalesce(p_genders, '{}'), rule_programmes = coalesce(p_programmes, '{}'), note = left(nullif(btrim(p_note), ''), 500)
     where id = p_id and school_id = v_school and status <> 'done' returning id into v_id;
    if v_id is null then raise exception 'Unknown or finished booking'; end if;
  end if;
  return v_id;
end $$;

-- open (students can apply between the dates), close (no new applications; allotment goes on), reopen, done (finished: the waiting list stops)
create or replace function public.ops_hostel_booking_window_step(p_id bigint, p_step text) returns void
language plpgsql security definer set search_path = '' as $$
declare w ops.hostel_booking_window;
begin
  if not coalesce(app.ops_manages('hostel'), false) then raise exception 'Only the hostel head or the office can do this'; end if;
  select * into w from ops.hostel_booking_window where id = p_id and school_id = public.current_school_id() for update;
  if w.id is null then raise exception 'Unknown booking'; end if;
  if p_step = 'open' and w.status in ('draft', 'closed') then
    if not exists (select 1 from ops.hostel_booking_option o where o.window_id = w.id) then raise exception 'Add the room types on offer first'; end if;
    update ops.hostel_booking_window set status = 'open' where id = w.id;
  elsif p_step = 'close' and w.status = 'open' then update ops.hostel_booking_window set status = 'closed' where id = w.id;
  elsif p_step = 'done' and w.status in ('open', 'closed') then
    update ops.hostel_booking_window set status = 'done' where id = w.id;
    update ops.hostel_booking_app set status = 'rejected', reason = 'Booking closed: no room was free', updated_at = now() where window_id = w.id and status in ('submitted', 'waitlisted');
  elsif p_step = 'delete' and w.status = 'draft' and not exists (select 1 from ops.hostel_booking_app x where x.window_id = w.id) then
    delete from ops.hostel_booking_window where id = w.id;
  else raise exception 'That step is not possible now';
  end if;
end $$;

create or replace function public.ops_hostel_booking_option_save(p_id bigint, p_window bigint, p_hostel bigint, p_sharing int, p_label text, p_fee numeric, p_seats int) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint; v_beds int; v_school bigint := public.current_school_id();
begin
  if not coalesce(app.ops_manages('hostel'), false) then raise exception 'Only the hostel head or the office can set room types'; end if;
  if not exists (select 1 from ops.hostel_booking_window w where w.id = p_window and w.school_id = v_school and w.status <> 'done') then raise exception 'Unknown or finished booking'; end if;
  if not exists (select 1 from ops.hostel h where h.id = p_hostel and h.school_id = v_school) then raise exception 'Choose a hostel'; end if;
  if coalesce(p_sharing, 0) not between 1 and 20 then raise exception 'Give the beds per room'; end if;
  select coalesce(sum(r.beds), 0) into v_beds from ops.hostel_room r where r.hostel_id = p_hostel and r.beds = p_sharing;
  if v_beds = 0 then raise exception 'This hostel has no rooms with % beds', p_sharing; end if;
  if coalesce(p_seats, 0) < 1 then raise exception 'Give the seats on offer'; end if;
  if p_seats > v_beds then raise exception 'Only % beds are in rooms of % in this hostel', v_beds, p_sharing; end if;
  if coalesce(p_fee, 0) < 0 or coalesce(p_fee, 0) > 10000000 then raise exception 'Give the fee in rupees (0 if billed elsewhere)'; end if;
  if char_length(btrim(coalesce(p_label, ''))) < 2 then raise exception 'Give the room type a name (for example: Two sharing)'; end if;
  if p_id is null then
    insert into ops.hostel_booking_option (school_id, window_id, hostel_id, sharing, label, fee, seats)
    values (v_school, p_window, p_hostel, p_sharing, btrim(p_label), coalesce(p_fee, 0), p_seats) returning id into v_id;
  else
    update ops.hostel_booking_option set hostel_id = p_hostel, sharing = p_sharing, label = btrim(p_label), fee = coalesce(p_fee, 0), seats = p_seats
     where id = p_id and window_id = p_window returning id into v_id;
    if v_id is null then raise exception 'Unknown room type'; end if;
  end if;
  return v_id;
exception when unique_violation then raise exception 'This room type is already on offer';
end $$;

create or replace function public.ops_hostel_booking_option_remove(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare o ops.hostel_booking_option;
begin
  if not coalesce(app.ops_manages('hostel'), false) then raise exception 'Only the hostel head or the office can set room types'; end if;
  select * into o from ops.hostel_booking_option where id = p_id and school_id = public.current_school_id();
  if o.id is null then raise exception 'Unknown room type'; end if;
  if exists (select 1 from ops.hostel_booking_app x where x.window_id = o.window_id and o.id = any(x.choices)) then raise exception 'Students have chosen this room type'; end if;
  delete from ops.hostel_booking_option where id = o.id;
end $$;

create or replace function public.ops_hostel_booking_windows()
returns table (id bigint, name text, status text, opens_at timestamptz, closes_at timestamptz, check_in date, max_choices smallint, roommates boolean,
               allot_by text, booking_fee numeric, pay_first boolean, rule_years int[], rule_genders text[], rule_programmes bigint[], note text,
               options int, applied int, waiting int, offered int, confirmed int, checked_in int, manage boolean)
language sql stable security definer set search_path = '' as $$
  select w.id, w.name, w.status, w.opens_at, w.closes_at, w.check_in, w.max_choices, w.roommates, w.allot_by, w.booking_fee, w.pay_first,
         w.rule_years, w.rule_genders, w.rule_programmes, w.note,
         (select count(*)::int from ops.hostel_booking_option o where o.window_id = w.id),
         (select count(*)::int from ops.hostel_booking_app x where x.window_id = w.id and x.status = 'submitted'),
         (select count(*)::int from ops.hostel_booking_app x where x.window_id = w.id and x.status = 'waitlisted'),
         (select count(*)::int from ops.hostel_booking_app x where x.window_id = w.id and x.status = 'allotted'),
         (select count(*)::int from ops.hostel_booking_app x where x.window_id = w.id and x.status = 'confirmed'),
         (select count(*)::int from ops.hostel_booking_app x where x.window_id = w.id and x.status = 'checked_in'),
         coalesce(app.ops_manages('hostel'), false)
    from ops.hostel_booking_window w
   where w.school_id = public.current_school_id() and ops._hb_staff(w.id)
   order by w.created_at desc limit 100;
$$;

create or replace function public.ops_hostel_booking_options(p_window bigint)
returns table (id bigint, hostel_id bigint, hostel text, kind text, sharing smallint, label text, fee numeric, seats int, taken int, free_beds int)
language sql stable security definer set search_path = '' as $$
  select o.id, h.id, h.name, h.kind, o.sharing, o.label, o.fee, o.seats,
         ops._hb_taken(o.id),
         (select count(*)::int from ops.hostel_room r cross join lateral generate_series(1, r.beds) b(n)
           where r.hostel_id = o.hostel_id and r.beds = o.sharing
             and not exists (select 1 from ops.hostel_allocation al where al.room_id = r.id and al.bed_no = b.n
                               and (al.to_date is null or al.to_date >= greatest(coalesce(w.check_in, app.opsb_today()), app.opsb_today())))
             and not exists (select 1 from ops.hostel_booking_app z where z.room_id = r.id and z.bed_no = b.n and z.status = 'allotted'))
    from ops.hostel_booking_option o join ops.hostel h on h.id = o.hostel_id join ops.hostel_booking_window w on w.id = o.window_id
   where o.window_id = p_window and o.school_id = public.current_school_id()
   order by h.name, o.sharing, o.label;
$$;

-- ------------------------------------------------------------------ applications (Operations)
create or replace function public.ops_hostel_booking_apps(p_window bigint, p_status text default null)
returns table (id bigint, student_id bigint, name text, admission_no text, gender text, class_label text, choices text[], roommate text, note text, merit numeric,
               status text, rank int, room text, room_id bigint, bed_no smallint, booking_bill_id bigint, booking_state text, fee_bill_id bigint, reason text,
               submitted_at timestamptz, checked_in_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select a.id, s.id, s.full_name, s.admission_no, s.gender::text, app.opsb_class_label(s.id),
         array(select h.name || ', ' || o.label from unnest(a.choices) with ordinality c(oid, k) join ops.hostel_booking_option o on o.id = c.oid
                 join ops.hostel h on h.id = o.hostel_id order by c.k),
         (select m.full_name || ' (' || m.admission_no || ')' from public.student m where m.id = a.roommate_id), a.note, a.merit, a.status,
         a.rk,
         (select h.name || ' ' || r.name || ', bed ' || a.bed_no from ops.hostel_room r join ops.hostel h on h.id = r.hostel_id where r.id = a.room_id), a.room_id, a.bed_no,
         a.booking_bill_id, case when a.booking_bill_id is not null then public.ct_bill_state(a.booking_bill_id) end, a.fee_bill_id, a.reason,
         a.submitted_at, a.checked_in_at
    from (select x.*, case when x.status = 'waitlisted' then (row_number() over (partition by x.status = 'waitlisted'
                 order by case when w.allot_by = 'merit' then x.merit end desc nulls last, x.submitted_at, x.id))::int end rk
            from ops.hostel_booking_app x join ops.hostel_booking_window w on w.id = x.window_id where x.window_id = p_window) a
    join public.student s on s.id = a.student_id
   where a.school_id = public.current_school_id() and ops._hb_staff(p_window)
     and (p_status is null or a.status = p_status)
   order by case a.status when 'allotted' then 1 when 'submitted' then 2 when 'waitlisted' then 3 when 'confirmed' then 4 when 'checked_in' then 5 else 6 end,
            a.rk, a.submitted_at
   limit 5000;
$$;

create or replace function public.ops_hostel_booking_merit(p_window bigint, p_students bigint[], p_scores numeric[]) returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if not ops._hb_staff(p_window) then raise exception 'Only the hostel staff can do this'; end if;
  if cardinality(coalesce(p_students, '{}')) <> cardinality(coalesce(p_scores, '{}')) then raise exception 'Give a score for each student'; end if;
  if exists (select 1 from unnest(p_scores) x where x is not null and (x < 0 or x > 100000)) then raise exception 'Scores are between 0 and 100000'; end if;
  update ops.hostel_booking_app a set merit = round(x.sc, 2), updated_at = now()
    from unnest(p_students, p_scores) x(sid, sc)
   where a.window_id = p_window and a.student_id = x.sid and a.school_id = public.current_school_id();
  get diagnostics n = row_count;
  return n;
end $$;

-- auto-allot: the waiting list in order, then up to 400 new applications (run again for the rest)
create or replace function public.ops_hostel_booking_auto(p_window bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from ops.hostel_booking_window w where w.id = p_window and w.school_id = public.current_school_id()) then raise exception 'Unknown booking'; end if;
  if not ops._hb_staff(p_window) then raise exception 'Only the hostel staff can allot rooms'; end if;
  return ops._hb_run(p_window, 400);
end $$;

-- free beds for placing an application by hand (rooms of the hostels on offer that the student's gender may use)
create or replace function public.ops_hostel_booking_free_beds(p_app bigint)
returns table (room_id bigint, hostel text, room text, beds smallint, bed_no int, option_label text)
language sql stable security definer set search_path = '' as $$
  select r.id, h.name, r.name, r.beds, b.n::int,
         (select o.label from ops.hostel_booking_option o where o.window_id = a.window_id and o.hostel_id = h.id and o.sharing = r.beds order by o.id limit 1)
    from ops.hostel_booking_app a join ops.hostel_booking_window w on w.id = a.window_id join public.student s on s.id = a.student_id
    join ops.hostel h on h.id in (select o.hostel_id from ops.hostel_booking_option o where o.window_id = a.window_id)
    join ops.hostel_room r on r.hostel_id = h.id cross join lateral generate_series(1, r.beds) b(n)
   where a.id = p_app and a.school_id = public.current_school_id() and ops._hb_staff(a.window_id)
     and not ((h.kind = 'boys' and s.gender::text = 'female') or (h.kind = 'girls' and s.gender::text = 'male'))
     and not exists (select 1 from ops.hostel_allocation al where al.room_id = r.id and al.bed_no = b.n and al.student_id <> a.student_id
                       and (al.to_date is null or al.to_date >= greatest(coalesce(w.check_in, app.opsb_today()), app.opsb_today())))
     and not exists (select 1 from ops.hostel_booking_app z where z.room_id = r.id and z.bed_no = b.n and z.id <> a.id and z.status = 'allotted')
   order by h.name, r.name, b.n limit 500;
$$;

-- allot or re-allot by hand (a bed in a hostel on offer); before confirmation only (after it, move the bed in Rooms)
create or replace function public.ops_hostel_booking_place(p_app bigint, p_room bigint, p_bed int) returns void
language plpgsql security definer set search_path = '' as $$
declare a ops.hostel_booking_app; r ops.hostel_room; v_gender text; v_kind text; v_from date; v_opt bigint;
begin
  select * into a from ops.hostel_booking_app where id = p_app and school_id = public.current_school_id() for update;
  if a.id is null or not ops._hb_staff(a.window_id) then raise exception 'Unknown application'; end if;
  if a.status not in ('submitted', 'waitlisted', 'allotted') then raise exception 'Only applications not yet confirmed can be placed here; a confirmed bed is moved in Rooms'; end if;
  select * into r from ops.hostel_room where id = p_room and school_id = a.school_id;
  if r.id is null then raise exception 'Choose a room'; end if;
  if not exists (select 1 from ops.hostel_booking_option o where o.window_id = a.window_id and o.hostel_id = r.hostel_id) then raise exception 'This hostel is not on offer in this booking'; end if;
  if not (coalesce(app.ops_manages('hostel'), false) or app.opsb_sees_hostel(r.hostel_id, 'staff')) then raise exception 'This room is not in your hostel'; end if;
  if p_bed is null or p_bed < 1 or p_bed > r.beds then raise exception 'Room % has beds 1 to %', r.name, r.beds; end if;
  select h.kind into v_kind from ops.hostel h where h.id = r.hostel_id;
  select s.gender::text into v_gender from public.student s where s.id = a.student_id;
  if (v_kind = 'boys' and v_gender = 'female') or (v_kind = 'girls' and v_gender = 'male') then raise exception 'This is a % hostel', v_kind; end if;
  select greatest(coalesce(w.check_in, app.opsb_today()), app.opsb_today()) into v_from from ops.hostel_booking_window w where w.id = a.window_id;
  if exists (select 1 from ops.hostel_allocation al where al.room_id = r.id and al.bed_no = p_bed and al.student_id <> a.student_id and (al.to_date is null or al.to_date >= v_from))
     or exists (select 1 from ops.hostel_booking_app z where z.room_id = r.id and z.bed_no = p_bed and z.id <> a.id and z.status = 'allotted') then
    raise exception 'This bed is taken';
  end if;
  select o.id into v_opt from ops.hostel_booking_option o where o.window_id = a.window_id and o.hostel_id = r.hostel_id and o.sharing = r.beds
   order by (o.id = any(a.choices)) desc, o.id limit 1;
  update ops.hostel_booking_app set status = 'allotted', room_id = r.id, bed_no = p_bed, option_id = v_opt, reason = null, decided_by = app.my_staff_id(), updated_at = now()
   where id = a.id;
end $$;

-- reject or put on the waiting list, with a reason; an offered room goes to the next on the waiting list
create or replace function public.ops_hostel_booking_decide(p_app bigint, p_step text, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare a ops.hostel_booking_app; v_reason text := left(nullif(btrim(p_reason), ''), 200);
begin
  select * into a from ops.hostel_booking_app where id = p_app and school_id = public.current_school_id() for update;
  if a.id is null or not ops._hb_staff(a.window_id) then raise exception 'Unknown application'; end if;
  if v_reason is null or char_length(v_reason) < 3 then raise exception 'Give the reason the student will see'; end if;
  if p_step = 'reject' and a.status in ('submitted', 'waitlisted', 'allotted') then
    update ops.hostel_booking_app set status = 'rejected', reason = v_reason, room_id = null, bed_no = null, option_id = null, decided_by = app.my_staff_id(), updated_at = now() where id = a.id;
    if not ops._hb_cancel_bill(a.booking_bill_id, 'Hostel application rejected') then null; end if;
    perform ops._hb_tell(a.id, 'rejected', 'Hostel application', 'Your hostel application was not accepted: {reason}', jsonb_build_object('reason', v_reason));
  elsif p_step = 'waitlist' and a.status in ('submitted', 'allotted') then
    update ops.hostel_booking_app set status = 'waitlisted', reason = v_reason, room_id = null, bed_no = null, option_id = null, decided_by = app.my_staff_id(), updated_at = now() where id = a.id;
    perform ops._hb_tell(a.id, 'waitlisted', 'Hostel waiting list', 'Your hostel application is on the waiting list: {reason}', jsonb_build_object('reason', v_reason));
  else raise exception 'That step is not possible now';
  end if;
  if a.status = 'allotted' then perform ops._hb_run(a.window_id, 0); end if;
end $$;

-- confirm offered rooms (one application, or every offered one of a window, 300 a call): the bed is booked from the check-in day
-- (a current stay elsewhere ends the day before) and the hostel fee is billed; the student is told
create or replace function public.ops_hostel_booking_confirm(p_window bigint, p_app bigint default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare w ops.hostel_booking_window; a record; o ops.hostel_booking_option; cur ops.hostel_allocation; v_from date; v_alloc bigint; v_bill bigint;
  n int := 0; v_fail jsonb := '[]'; v_label text;
begin
  select * into w from ops.hostel_booking_window where id = p_window and school_id = public.current_school_id();
  if w.id is null or not ops._hb_staff(w.id) then raise exception 'Unknown booking'; end if;
  v_from := greatest(coalesce(w.check_in, app.opsb_today()), app.opsb_today());
  perform set_config('ops.hb_busy', '1', true);
  for a in select x.* from ops.hostel_booking_app x where x.window_id = w.id and x.status = 'allotted' and (p_app is null or x.id = p_app)
            order by x.id limit 300 loop
    begin
      if not (coalesce(app.ops_manages('hostel'), false) or app.opsb_sees_room(a.room_id, 'staff')) then raise exception 'This room is not in your hostel'; end if;
      select * into cur from ops.hostel_allocation where student_id = a.student_id and to_date is null;
      if cur.id is not null and cur.room_id = a.room_id and cur.bed_no = a.bed_no then v_alloc := cur.id;
      else
        if cur.id is not null then
          if cur.from_date >= v_from then raise exception 'already has a stay from %', to_char(cur.from_date, 'DD Mon'); end if;
          update ops.hostel_allocation set to_date = v_from - 1 where id = cur.id;
        end if;
        insert into ops.hostel_allocation (school_id, room_id, bed_no, student_id, from_date) values (a.school_id, a.room_id, a.bed_no, a.student_id, v_from)
        returning id into v_alloc;
      end if;
      v_bill := a.fee_bill_id;
      select * into o from ops.hostel_booking_option where id = a.option_id;
      if v_bill is null and coalesce(o.fee, 0) > 0 then
        v_label := 'Hostel fee: ' || (select h.name from ops.hostel h where h.id = o.hostel_id) || ', ' || o.label;
        v_bill := ops._hb_bill(a.school_id, a.student_id, o.fee, v_label, greatest(v_from, app.opsb_today() + w.fee_due_days), 'ops.hostel_booking_fee:' || a.id);
      end if;
      update ops.hostel_booking_app set status = 'confirmed', allocation_id = v_alloc, fee_bill_id = v_bill, decided_by = app.my_staff_id(), updated_at = now() where id = a.id;
      perform ops._hb_tell(a.id, 'confirmed', 'Hostel room allotted',
        'Your room is {room}. Check in from {day}.{fee}',
        jsonb_build_object('room', (select h.name || ' ' || r.name from ops.hostel_room r join ops.hostel h on h.id = r.hostel_id where r.id = a.room_id),
                           'day', to_char(v_from, 'DD Mon'), 'fee', case when v_bill is not null and a.fee_bill_id is null then ' The hostel fee is in Fees.' else '' end));
      n := n + 1;
    exception when others then
      v_fail := v_fail || jsonb_build_array(jsonb_build_object('app', a.id, 'student', (select s.full_name from public.student s where s.id = a.student_id), 'error', left(sqlerrm, 160)));
    end;
  end loop;
  perform set_config('ops.hb_busy', '', true);
  return jsonb_build_object('confirmed', n, 'failed', v_fail);
end $$;

create or replace function public.ops_hostel_booking_checkin(p_app bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare a ops.hostel_booking_app;
begin
  select * into a from ops.hostel_booking_app where id = p_app and school_id = public.current_school_id() for update;
  if a.id is null or not ops._hb_staff(a.window_id) then raise exception 'Unknown application'; end if;
  if a.status <> 'confirmed' then raise exception 'Only a confirmed room can be checked in'; end if;
  if not (coalesce(app.ops_manages('hostel'), false) or app.opsb_sees_room(a.room_id, 'staff')) then raise exception 'This room is not in your hostel'; end if;
  -- checking in early: the stay starts today
  update ops.hostel_allocation set from_date = app.opsb_today() where id = a.allocation_id and from_date > app.opsb_today();
  update ops.hostel_booking_app set status = 'checked_in', checked_in_at = now(), updated_at = now() where id = a.id;
end $$;

-- ------------------------------------------------------------------ the student (CampusTwin)
create or replace function public.my_hostel_booking(p_student bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when app.owns_student(p_student) then jsonb_build_object(
    'on', ops._hb_on(public.current_school_id()),
    'windows', coalesce((select jsonb_agg(jsonb_build_object('id', w.id, 'name', w.name, 'opens_at', w.opens_at, 'closes_at', w.closes_at, 'check_in', w.check_in,
                 'max_choices', w.max_choices, 'roommates', w.roommates, 'booking_fee', w.booking_fee, 'pay_first', w.pay_first, 'note', w.note,
                 'state', case when now() < w.opens_at then 'upcoming' else 'open' end, 'why_not', ops._hb_ineligible(w.id, p_student),
                 'applied', exists (select 1 from ops.hostel_booking_app x where x.window_id = w.id and x.student_id = p_student),
                 'options', (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'hostel', h.name, 'kind', h.kind, 'sharing', o.sharing, 'label', o.label, 'fee', o.fee,
                               'seats_left', greatest(0, o.seats - ops._hb_taken(o.id))) order by h.name, o.sharing), '[]'::jsonb)
                               from ops.hostel_booking_option o join ops.hostel h on h.id = o.hostel_id where o.window_id = w.id)) order by w.opens_at)
               from ops.hostel_booking_window w
              where w.school_id = public.current_school_id() and w.status = 'open' and w.closes_at > now() and w.opens_at < now() + interval '30 days'
                and ops._hb_on(w.school_id)), '[]'::jsonb),
    'apps', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'window_id', a.window_id, 'window', w.name, 'status', a.status,
                 'rank', case when a.status = 'waitlisted' then ops._hb_rank(a.id) end, 'reason', a.reason, 'submitted_at', a.submitted_at, 'checked_in_at', a.checked_in_at,
                 'check_in', w.check_in, 'open', w.status = 'open' and now() between w.opens_at and w.closes_at, 'choice_ids', a.choices,
                 'choices', array(select h.name || ', ' || o.label from unnest(a.choices) with ordinality c(oid, k) join ops.hostel_booking_option o on o.id = c.oid
                                    join ops.hostel h on h.id = o.hostel_id order by c.k),
                 'roommate', (select m.full_name from public.student m where m.id = a.roommate_id),
                 'room', case when a.status in ('allotted', 'confirmed', 'checked_in') then
                           (select h.name || ' ' || r.name from ops.hostel_room r join ops.hostel h on h.id = r.hostel_id where r.id = a.room_id) end,
                 'roommates', case when a.status in ('confirmed', 'checked_in') then
                           (select coalesce(jsonb_agg(distinct m.full_name), '[]'::jsonb) from public.student m
                             where m.id <> a.student_id and m.status = 'active'
                               and (exists (select 1 from ops.hostel_allocation al where al.room_id = a.room_id and al.student_id = m.id
                                              and (al.to_date is null or al.to_date >= greatest(coalesce(w.check_in, app.opsb_today()), app.opsb_today())))
                                    or exists (select 1 from ops.hostel_booking_app z where z.room_id = a.room_id and z.student_id = m.id and z.status in ('confirmed', 'checked_in')))) end,
                 'booking_bill', a.booking_bill_id, 'booking_state', case when a.booking_bill_id is not null then public.ct_bill_state(a.booking_bill_id) end,
                 'fee_bill', a.fee_bill_id) order by a.submitted_at desc)
               from ops.hostel_booking_app a join ops.hostel_booking_window w on w.id = a.window_id
              where a.student_id = p_student and a.submitted_at > now() - interval '400 days'), '[]'::jsonb)) end;
$$;

-- apply (or change the choices while the booking is open and nothing is decided); the booking fee is raised once
create or replace function public.hostel_booking_apply(p_student bigint, p_window bigint, p_choices bigint[], p_roommate text default null, p_note text default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare w ops.hostel_booking_window; v_why text; v_mate bigint; v_id bigint; x ops.hostel_booking_app; v_gender text; v_bill bigint;
begin
  if not app.owns_student(p_student) then raise exception 'Not allowed'; end if;
  select * into w from ops.hostel_booking_window where id = p_window and school_id = public.current_school_id();
  if w.id is null or w.status <> 'open' or not ops._hb_on(w.school_id) then raise exception 'This booking is not open'; end if;
  if now() < w.opens_at then raise exception 'Booking opens on %', to_char(w.opens_at at time zone 'Asia/Kolkata', 'DD Mon, HH24:MI'); end if;
  if now() > w.closes_at then raise exception 'Booking has closed'; end if;
  v_why := ops._hb_ineligible(w.id, p_student);
  if v_why is not null then raise exception '%', v_why; end if;
  if p_choices is null or cardinality(p_choices) < 1 then raise exception 'Choose at least one room type'; end if;
  if cardinality(p_choices) > w.max_choices then raise exception 'Up to % choices', w.max_choices; end if;
  if (select count(distinct c) from unnest(p_choices) c) <> cardinality(p_choices) then raise exception 'Choose each room type once'; end if;
  if exists (select 1 from unnest(p_choices) c where not exists (select 1 from ops.hostel_booking_option o where o.id = c and o.window_id = w.id)) then raise exception 'Unknown room type'; end if;
  select s.gender::text into v_gender from public.student s where s.id = p_student;
  if exists (select 1 from unnest(p_choices) c join ops.hostel_booking_option o on o.id = c join ops.hostel h on h.id = o.hostel_id
              where (h.kind = 'boys' and v_gender = 'female') or (h.kind = 'girls' and v_gender = 'male')) then raise exception 'Choose hostels open to you'; end if;
  if nullif(btrim(coalesce(p_roommate, '')), '') is not null then
    if not w.roommates then raise exception 'This booking does not take roommate requests'; end if;
    select s.id into v_mate from public.student s where s.school_id = w.school_id and s.status = 'active' and s.id <> p_student
       and (lower(s.admission_no) = lower(btrim(p_roommate)) or lower(s.university_reg_no) = lower(btrim(p_roommate))) limit 1;
    if v_mate is null then raise exception 'No student found with that number for the roommate'; end if;
  end if;
  select * into x from ops.hostel_booking_app where window_id = w.id and student_id = p_student for update;
  if x.id is not null then
    if x.status not in ('submitted', 'waitlisted', 'withdrawn') then raise exception 'Your application is already decided'; end if;
    update ops.hostel_booking_app set choices = p_choices, roommate_id = v_mate, note = left(nullif(btrim(p_note), ''), 300),
           status = case when x.status = 'withdrawn' then 'submitted' else x.status end,
           submitted_at = case when x.status = 'withdrawn' then now() else x.submitted_at end, updated_at = now()
     where id = x.id returning id into v_id;
  else
    insert into ops.hostel_booking_app (school_id, window_id, student_id, choices, roommate_id, note)
    values (w.school_id, w.id, p_student, p_choices, v_mate, left(nullif(btrim(p_note), ''), 300)) returning id into v_id;
  end if;
  if w.booking_fee > 0 and (x.id is null or x.booking_bill_id is null or public.ct_bill_state(x.booking_bill_id) = 'cancelled') then
    v_bill := ops._hb_bill(w.school_id, p_student, w.booking_fee, 'Hostel booking fee: ' || w.name, app.opsb_today() + w.fee_due_days, 'ops.hostel_booking:' || v_id || ':' || extract(epoch from now())::bigint);
    update ops.hostel_booking_app set booking_bill_id = v_bill where id = v_id;
  end if;
  return v_id;
end $$;

-- withdraw: before confirmation, or after it until the stay starts (the booked bed is released); unpaid fees are cancelled
create or replace function public.hostel_booking_withdraw(p_app bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare a ops.hostel_booking_app; al ops.hostel_allocation;
begin
  select * into a from ops.hostel_booking_app where id = p_app and school_id = public.current_school_id() for update;
  if a.id is null or not app.owns_student(a.student_id) then raise exception 'Unknown application'; end if;
  if a.status not in ('submitted', 'waitlisted', 'allotted', 'confirmed') then raise exception 'This application can no longer be withdrawn; ask the hostel office'; end if;
  if a.status = 'confirmed' then
    select * into al from ops.hostel_allocation where id = a.allocation_id;
    if al.id is not null and al.from_date <= app.opsb_today() then raise exception 'Your stay has started; ask the warden to vacate the room'; end if;
    perform set_config('ops.hb_busy', '1', true);
    delete from ops.hostel_allocation where id = al.id;
    perform set_config('ops.hb_busy', '', true);
    perform ops._hb_cancel_bill(a.fee_bill_id, 'Hostel booking withdrawn');
  end if;
  perform ops._hb_cancel_bill(a.booking_bill_id, 'Hostel booking withdrawn');
  update ops.hostel_booking_app set status = 'withdrawn', room_id = null, bed_no = null, option_id = null, allocation_id = null, updated_at = now() where id = a.id;
  if a.status in ('allotted', 'confirmed') then perform ops._hb_run(a.window_id, 0); end if;
end $$;

-- ------------------------------------------------------------------ grants
revoke all on function ops._hb_on(bigint), ops._hb_taken(bigint), ops._hb_ineligible(bigint, bigint), ops._hb_staff(bigint), ops._hb_bill(bigint, bigint, numeric, text, date, text),
  ops._hb_cancel_bill(bigint, text), ops._hb_tell(bigint, text, text, text, jsonb), ops._hb_rank(bigint), ops._hb_run(bigint, int), ops._hb_on_alloc()
  from public, anon, authenticated;
do $$ declare f text; begin
  foreach f in array array['public.ops_hostel_booking_settings()', 'public.ops_hostel_booking_switch(boolean)',
    'public.ops_hostel_booking_window_save(bigint, text, timestamptz, timestamptz, date, int, boolean, text, numeric, boolean, int[], text[], bigint[], text)',
    'public.ops_hostel_booking_window_step(bigint, text)', 'public.ops_hostel_booking_option_save(bigint, bigint, bigint, int, text, numeric, int)',
    'public.ops_hostel_booking_option_remove(bigint)', 'public.ops_hostel_booking_windows()', 'public.ops_hostel_booking_options(bigint)',
    'public.ops_hostel_booking_apps(bigint, text)', 'public.ops_hostel_booking_merit(bigint, bigint[], numeric[])', 'public.ops_hostel_booking_auto(bigint)',
    'public.ops_hostel_booking_free_beds(bigint)', 'public.ops_hostel_booking_place(bigint, bigint, int)', 'public.ops_hostel_booking_decide(bigint, text, text)',
    'public.ops_hostel_booking_confirm(bigint, bigint)', 'public.ops_hostel_booking_checkin(bigint)', 'public.my_hostel_booking(bigint)',
    'public.hostel_booking_apply(bigint, bigint, bigint[], text, text)', 'public.hostel_booking_withdraw(bigint)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

commit;
notify pgrst, 'reload schema';
