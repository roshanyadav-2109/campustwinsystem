-- 0908 Mess coupons, closures, caterer billing and join requests (Eternity Operations; shown in CampusTwin). Owner, 10 Dec 2026.
-- Plan: eternity-plans/digii-study.md (8) "MISSING vs Digii": per-meal coupons and vendor billing from counts.
--
-- Editions: every edition that runs a mess (schools with boarding, colleges, universities). Nothing here is limited to one edition;
-- hostel booking (0909) is the edition-gated part.
--
-- 1. Coupons (ops.mess_coupon). Operations makes them for students on a mess plan: one per day and meal, or one per day covering the
--    plan's meals (p_per_day). Each has its own random 128-bit token (extensions.gen_random_bytes), printed in the QR as "CTM:<token>";
--    the counter scan looks the token up (nothing in the QR is trusted by itself), so a coupon cannot be made up or altered.
--    A coupon is good only on its day (it "opens" at 12 AM India time; CampusTwin shows the QR only that day) and only inside the meal's
--    window (mess setting, default breakfast 07:00-10:00, lunch 12:00-15:00, snacks 16:30-18:30, dinner 19:30-22:30); after the window it
--    is expired. Single use per meal: the scan marks the meal used (used_mask) and a second scan is refused "Already served at 13:05".
--    A skipped meal (mess_meal_log 'skipped', by the student or by a closure) voids that meal of the coupon (void_mask) by trigger; an
--    undone skip restores it. Lost coupons: cancel with a reason, and reissue (new token, the old one stops working); every cancel and
--    reissue is in ops.mess_coupon_log. A plan that ends or changes cancels the unused coupons it no longer covers (at commit).
--    Guests: the office issues a paid guest coupon (a mess_guest row plus a coupon): paid in cash, added to a student's month mess bill
--    (the existing guest billing of mess_close_month), or billed now through public.ct_raise_bill (CampusTwin fees or Finance).
--    Share link (ops.mess_coupon_share): a per-student link (48 hex) that opens the student's coupons without signing in
--    (public.mess_coupons_by_token, the only function here open to anon); revocable, ends after up to 62 days.
--    Counter: ops_mess_scan takes coupon QRs as well as ID cards; the mess setting scan_accepts says id_card, coupon or either
--    (default either, as before). Served coupon meals are written to mess_meal_log as a scan, so head counts and bills are unchanged.
-- 2. Closures (ops.mess_closure): a mess holiday or a closed meal (a day, a range, one meal; the whole mess or one hostel's residents) with
--    a reason. Planned meals in it are written as skipped (source 'closed'), so coupons are voided, head counts (expected) and vendor
--    statements leave them out, and per-meal bills do not charge them. Flat monthly bills: closed whole days are taken off when the
--    mess setting closure_rebate is on (default on), otherwise charged (mess_close_month patched). Students see "Mess closed: <reason>".
-- 3. Caterer (ops.mess_caterer): the contractor of a mess (an Operations vendor, ops.pur_vendor, or a name), per-head rates per meal,
--    from a date. ops_mess_vendor_statement gives a month's served heads (students scanned or ticked, plus guests, closed meals left out)
--    by day and meal at the rate in force that day; Operations prints or exports it. A Finance purchase bill is not made from it
--    (Finance's PO bill needs a purchase order): accounts enter the caterer's invoice in Finance against the statement.
-- 4. Join requests (ops.mess_join_request): a student not on a plan may ask to join a mess that takes requests (mess setting
--    join_requests); the mess staff approve (the student is enrolled) or decline with a reason.
-- Every table: school_id with the restrictive school rule; writes only through the functions below. Internal helpers ops._mc_* are
-- revoked from public, anon and authenticated. Self-test: scripts/test-0908.sql. Needs 0316, 0422, 0534, 0850, 0866.
begin;

-- ------------------------------------------------------------------ settings
alter table ops.mess_setting add column if not exists scan_accepts text not null default 'either';
alter table ops.mess_setting drop constraint if exists mess_setting_scan_accepts_check;
alter table ops.mess_setting add constraint mess_setting_scan_accepts_check check (scan_accepts in ('id_card', 'coupon', 'either'));
alter table ops.mess_setting add column if not exists windows jsonb not null
  default '{"breakfast": ["07:00", "10:00"], "lunch": ["12:00", "15:00"], "snacks": ["16:30", "18:30"], "dinner": ["19:30", "22:30"]}'::jsonb;
alter table ops.mess_setting add column if not exists join_requests boolean not null default false;
alter table ops.mess_setting add column if not exists closure_rebate boolean not null default true;

-- a closed meal is written as skipped with source 'closed'
alter table ops.mess_meal_log drop constraint if exists mess_meal_log_source_check;
alter table ops.mess_meal_log add constraint mess_meal_log_source_check check (source in ('scan', 'manual', 'self', 'closed'));

-- ------------------------------------------------------------------ tables
create table if not exists ops.mess_coupon (
  id           bigint generated always as identity primary key,
  school_id    bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  mess_id      bigint not null references ops.ops_unit(id) on delete restrict,
  student_id   bigint references public.student(id) on delete cascade,
  guest_id     bigint references ops.mess_guest(id) on delete cascade,
  on_date      date not null,
  meals        smallint not null check (meals between 1 and 15),
  used_mask    smallint not null default 0,
  void_mask    smallint not null default 0,
  used_at      timestamptz,
  used_by      bigint references public.staff(id) on delete set null,
  token        text not null unique check (token ~ '^[a-f0-9]{32}$'),
  status       text not null default 'issued' check (status in ('issued', 'cancelled')),
  cancel_reason text check (cancel_reason is null or char_length(cancel_reason) <= 200),
  replaces_id  bigint references ops.mess_coupon(id) on delete set null,
  fee_bill_id  bigint,
  created_by   bigint references public.staff(id) on delete set null,
  created_at   timestamptz not null default now(),
  check ((student_id is null) <> (guest_id is null)),
  check ((used_mask & ~meals) = 0 and (void_mask & ~meals) = 0)
);
create unique index if not exists uq_mess_coupon_live on ops.mess_coupon (student_id, on_date, meals) where status = 'issued' and student_id is not null;
create index if not exists idx_mess_coupon_mess_day on ops.mess_coupon (school_id, mess_id, on_date);
create index if not exists idx_mess_coupon_student on ops.mess_coupon (student_id, on_date) where student_id is not null;
create index if not exists idx_fk_mess_coupon_guest on ops.mess_coupon (guest_id) where guest_id is not null;
create index if not exists idx_fk_mess_coupon_used_by on ops.mess_coupon (used_by) where used_by is not null;
create index if not exists idx_fk_mess_coupon_replaces on ops.mess_coupon (replaces_id) where replaces_id is not null;
create index if not exists idx_fk_mess_coupon_by on ops.mess_coupon (created_by) where created_by is not null;
create index if not exists idx_mess_coupon_mess on ops.mess_coupon (mess_id);

create table if not exists ops.mess_coupon_log (
  id         bigint generated always as identity primary key,
  school_id  bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  mess_id    bigint not null references ops.ops_unit(id) on delete cascade,
  coupon_id  bigint references ops.mess_coupon(id) on delete set null,
  new_id     bigint references ops.mess_coupon(id) on delete set null,
  action     text not null check (action in ('cancelled', 'reissued', 'shared', 'share_revoked')),
  student_id bigint references public.student(id) on delete cascade,
  reason     text check (reason is null or char_length(reason) <= 200),
  by_staff   bigint references public.staff(id) on delete set null,
  at         timestamptz not null default now()
);
create index if not exists idx_mess_coupon_log_mess on ops.mess_coupon_log (school_id, mess_id, at desc);
create index if not exists idx_fk_mess_coupon_log_coupon on ops.mess_coupon_log (coupon_id) where coupon_id is not null;
create index if not exists idx_fk_mess_coupon_log_new on ops.mess_coupon_log (new_id) where new_id is not null;
create index if not exists idx_fk_mess_coupon_log_student on ops.mess_coupon_log (student_id) where student_id is not null;
create index if not exists idx_fk_mess_coupon_log_by on ops.mess_coupon_log (by_staff) where by_staff is not null;
create index if not exists idx_mess_coupon_log_mess_only on ops.mess_coupon_log (mess_id);

create table if not exists ops.mess_coupon_share (
  id         bigint generated always as identity primary key,
  school_id  bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  mess_id    bigint not null references ops.ops_unit(id) on delete cascade,
  student_id bigint not null references public.student(id) on delete cascade,
  token      text not null unique check (token ~ '^[a-f0-9]{48}$'),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_by bigint references public.staff(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists idx_mess_coupon_share_student on ops.mess_coupon_share (student_id);
create index if not exists idx_mess_coupon_share_mess on ops.mess_coupon_share (school_id, mess_id);
create index if not exists idx_fk_mess_coupon_share_mess on ops.mess_coupon_share (mess_id);
create index if not exists idx_fk_mess_coupon_share_by on ops.mess_coupon_share (created_by) where created_by is not null;

create table if not exists ops.mess_closure (
  id         bigint generated always as identity primary key,
  school_id  bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  mess_id    bigint not null references ops.ops_unit(id) on delete cascade,
  hostel_id  bigint references ops.hostel(id) on delete cascade,
  from_date  date not null,
  to_date    date not null,
  meals      smallint not null default 15 check (meals between 1 and 15),
  reason     text not null check (char_length(reason) between 3 and 200),
  created_by bigint references public.staff(id) on delete set null,
  created_at timestamptz not null default now(),
  check (to_date >= from_date and to_date - from_date <= 62)
);
create index if not exists idx_mess_closure_mess on ops.mess_closure (school_id, mess_id, from_date);
create index if not exists idx_fk_mess_closure_mess on ops.mess_closure (mess_id);
create index if not exists idx_fk_mess_closure_hostel on ops.mess_closure (hostel_id) where hostel_id is not null;
create index if not exists idx_fk_mess_closure_by on ops.mess_closure (created_by) where created_by is not null;

create table if not exists ops.mess_caterer (
  id             bigint generated always as identity primary key,
  school_id      bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  mess_id        bigint not null references ops.ops_unit(id) on delete cascade,
  vendor_id      bigint references ops.pur_vendor(id) on delete set null,
  name           text not null check (char_length(btrim(name)) between 2 and 120),
  rate_breakfast numeric(8,2) not null default 0 check (rate_breakfast >= 0),
  rate_lunch     numeric(8,2) not null default 0 check (rate_lunch >= 0),
  rate_snacks    numeric(8,2) not null default 0 check (rate_snacks >= 0),
  rate_dinner    numeric(8,2) not null default 0 check (rate_dinner >= 0),
  from_date      date not null,
  to_date        date,
  note           text check (note is null or char_length(note) <= 300),
  created_by     bigint references public.staff(id) on delete set null,
  created_at     timestamptz not null default now(),
  check (to_date is null or to_date >= from_date)
);
create index if not exists idx_mess_caterer_mess on ops.mess_caterer (school_id, mess_id, from_date);
create index if not exists idx_fk_mess_caterer_mess on ops.mess_caterer (mess_id);
create index if not exists idx_fk_mess_caterer_vendor on ops.mess_caterer (vendor_id) where vendor_id is not null;
create index if not exists idx_fk_mess_caterer_by on ops.mess_caterer (created_by) where created_by is not null;

create table if not exists ops.mess_join_request (
  id            bigint generated always as identity primary key,
  school_id     bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  mess_id       bigint not null references ops.ops_unit(id) on delete cascade,
  student_id    bigint not null references public.student(id) on delete cascade,
  from_date     date not null,
  meals         smallint not null default 15 check (meals between 1 and 15),
  note          text check (note is null or char_length(note) <= 300),
  status        text not null default 'requested' check (status in ('requested', 'approved', 'declined', 'cancelled')),
  decision_note text check (decision_note is null or char_length(decision_note) <= 200),
  decided_by    bigint references public.staff(id) on delete set null,
  decided_at    timestamptz,
  requested_by  uuid default auth.uid(),
  created_at    timestamptz not null default now()
);
create unique index if not exists uq_mess_join_open on ops.mess_join_request (student_id) where status = 'requested';
create index if not exists idx_mess_join_mess on ops.mess_join_request (school_id, mess_id, status);
create index if not exists idx_fk_mess_join_mess on ops.mess_join_request (mess_id);
create index if not exists idx_fk_mess_join_by on ops.mess_join_request (decided_by) where decided_by is not null;

do $$ declare t text; begin
  foreach t in array array['mess_coupon', 'mess_coupon_log', 'mess_coupon_share', 'mess_closure', 'mess_caterer', 'mess_join_request'] loop
    execute format('alter table ops.%I enable row level security', t);
    execute format('drop policy if exists tenant_isolation on ops.%I', t);
    execute format('create policy tenant_isolation on ops.%I as restrictive for all to authenticated using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()))', t);
    execute format('revoke all on ops.%I from anon, authenticated', t);
    execute format('grant all on ops.%I to service_role', t);
    -- coupons and share links hold tokens: their own log (mess_coupon_log) instead of the audit trail
    if t not in ('mess_coupon', 'mess_coupon_share') then perform app.ops_audit_attach(('ops.' || t)::regclass); end if;
  end loop;
end $$;
-- tokens are read only through the functions (no direct read of coupons or share links); closures, caterers and requests are readable
grant select on ops.mess_closure, ops.mess_caterer, ops.mess_join_request, ops.mess_coupon_log to authenticated;
drop policy if exists mcl_read on ops.mess_closure;
create policy mcl_read on ops.mess_closure for select to authenticated using (true);
drop policy if exists mca_read on ops.mess_caterer;
create policy mca_read on ops.mess_caterer for select to authenticated using (mess_id = any ((select app.my_ops_unit_ids('viewer'))::bigint[]) or (select app.is_finance()));
drop policy if exists mjr_read on ops.mess_join_request;
create policy mjr_read on ops.mess_join_request for select to authenticated using (mess_id = any ((select app.my_ops_unit_ids('viewer'))::bigint[]) or app.owns_student(student_id));
drop policy if exists mclog_read on ops.mess_coupon_log;
create policy mclog_read on ops.mess_coupon_log for select to authenticated using (mess_id = any ((select app.my_ops_unit_ids('viewer'))::bigint[]));

-- ------------------------------------------------------------------ helpers (internal)
create or replace function ops._mc_default_windows() returns jsonb
language sql immutable set search_path = '' as $$
  select '{"breakfast": ["07:00", "10:00"], "lunch": ["12:00", "15:00"], "snacks": ["16:30", "18:30"], "dinner": ["19:30", "22:30"]}'::jsonb $$;

-- the window of a meal at a mess: [start, end] as times of day (India time)
create or replace function ops._mc_win(p_mess bigint, p_meal text) returns time[]
language sql stable security definer set search_path = '' as $$
  select array[(w ->> 0)::time, (w ->> 1)::time]
    from (select coalesce((select s.windows -> p_meal from ops.mess_setting s where s.unit_id = p_mess), ops._mc_default_windows() -> p_meal) w) x $$;

-- when the last of these meals ends on that day (a coupon with nothing left of it in this set has expired by then)
create or replace function ops._mc_until(p_mess bigint, p_day date, p_mask int) returns timestamptz
language sql stable security definer set search_path = '' as $$
  select max((p_day + (ops._mc_win(p_mess, m.meal))[2]) at time zone 'Asia/Kolkata')
    from (values ('breakfast', 1), ('lunch', 2), ('snacks', 4), ('dinner', 8)) m(meal, bit) where p_mask & m.bit > 0 $$;

create or replace function ops._mc_token() returns text
language sql volatile set search_path = '' as $$ select encode(extensions.gen_random_bytes(16), 'hex') $$;

-- the closure (reason) of a meal at a mess on a day, for a student (a closure for one hostel only covers its residents that day)
create or replace function ops._mc_closed(p_mess bigint, p_day date, p_bit int, p_student bigint) returns text
language sql stable security definer set search_path = '' as $$
  select c.reason from ops.mess_closure c
   where c.mess_id = p_mess and p_day between c.from_date and c.to_date and c.meals & p_bit > 0
     and (c.hostel_id is null or (p_student is not null and exists (select 1 from ops.hostel_allocation a join ops.hostel_room r on r.id = a.room_id
            where a.student_id = p_student and r.hostel_id = c.hostel_id and a.from_date <= p_day and (a.to_date is null or a.to_date >= p_day))))
   order by c.id limit 1 $$;

-- the meal names of a bitmask ("lunch, dinner")
create or replace function ops._mc_meal_names(p_mask int) returns text
language sql immutable set search_path = '' as $$
  select string_agg(m.meal, ', ' order by m.bit) from (values ('breakfast', 1), ('lunch', 2), ('snacks', 4), ('dinner', 8)) m(meal, bit) where p_mask & m.bit > 0 $$;

-- a coupon in words for the student's screens: open (QR shown), locked (a later day), used, void (skipped or closed), expired, cancelled
create or replace function ops._mc_state(c ops.mess_coupon) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when c.status = 'cancelled' then 'cancelled'
    when c.meals & ~(c.used_mask | c.void_mask) = 0 then case when c.used_mask > 0 then 'used' else 'void' end
    when c.on_date > app.opsb_today() then 'locked'
    when c.on_date < app.opsb_today() or now() > ops._mc_until(c.mess_id, c.on_date, c.meals & ~(c.used_mask | c.void_mask)) then 'expired'
    else 'open' end $$;

-- skips (by the student or a closure) void that meal of the coupon; an undone skip restores it
create or replace function ops._mc_on_meal_log() returns trigger
language plpgsql security definer set search_path = '' as $$
declare b smallint;
begin
  if tg_op in ('INSERT', 'UPDATE') and new.status = 'skipped' then
    b := app.opsb_meal_bit(new.meal);
    update ops.mess_coupon set void_mask = (void_mask | b)::smallint
     where student_id = new.student_id and on_date = new.on_date and status = 'issued' and meals & b > 0 and used_mask & b = 0 and void_mask & b = 0;
  end if;
  if tg_op in ('UPDATE', 'DELETE') and old.status = 'skipped' and (tg_op = 'DELETE' or new.status <> 'skipped') then
    b := app.opsb_meal_bit(old.meal);
    update ops.mess_coupon set void_mask = (void_mask & ~b)::smallint
     where student_id = old.student_id and on_date = old.on_date and status = 'issued' and void_mask & b > 0;
  end if;
  return null;
end $$;
drop trigger if exists trg_mc_meal_log on ops.mess_meal_log;
create trigger trg_mc_meal_log after insert or update or delete on ops.mess_meal_log for each row execute function ops._mc_on_meal_log();

-- a plan that ends or changes: unused coupons it no longer covers are cancelled (at commit, after a change has made its new plan)
create or replace function ops._mc_plan_changed() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_student bigint := coalesce(new.student_id, old.student_id); v_mess bigint := coalesce(new.mess_id, old.mess_id);
begin
  update ops.mess_coupon c set status = 'cancelled', cancel_reason = 'Mess plan ended or changed'
   where c.student_id = v_student and c.mess_id = v_mess and c.status = 'issued' and c.used_mask = 0 and c.on_date >= app.opsb_today()
     and not exists (select 1 from ops.mess_plan p where p.student_id = c.student_id and p.mess_id = c.mess_id and p.from_date <= c.on_date
                       and (p.to_date is null or p.to_date >= c.on_date) and p.meals & c.meals = c.meals);
  return null;
end $$;
drop trigger if exists trg_mc_plan_changed on ops.mess_plan;
create constraint trigger trg_mc_plan_changed after update or delete on ops.mess_plan deferrable initially deferred
  for each row execute function ops._mc_plan_changed();

-- ------------------------------------------------------------------ settings for coupons
create or replace function public.ops_mess_coupon_settings(p_mess bigint, p_scan_accepts text, p_windows jsonb, p_join_requests boolean, p_closure_rebate boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare k text; a time; b time; v jsonb := '{}';
begin
  if not app.opsb_is_mess(p_mess) then raise exception 'Unknown mess'; end if;
  if not app.ops_in_unit(p_mess, 'head') then raise exception 'Only the mess head (or the office) can change mess settings'; end if;
  if not exists (select 1 from ops.mess_setting where unit_id = p_mess) then raise exception 'Save the mess rates first'; end if;
  if p_scan_accepts not in ('id_card', 'coupon', 'either') then raise exception 'Choose ID card, coupon or either'; end if;
  foreach k in array array['breakfast', 'lunch', 'snacks', 'dinner'] loop
    begin
      a := (coalesce(p_windows, ops._mc_default_windows()) -> k ->> 0)::time;
      b := (coalesce(p_windows, ops._mc_default_windows()) -> k ->> 1)::time;
    exception when others then raise exception 'Give the % times as HH:MM', k;
    end;
    if a is null or b is null or b <= a then raise exception 'The % window must end after it starts', k; end if;
    v := v || jsonb_build_object(k, jsonb_build_array(to_char(a, 'HH24:MI'), to_char(b, 'HH24:MI')));
  end loop;
  update ops.mess_setting set scan_accepts = p_scan_accepts, windows = v, join_requests = coalesce(p_join_requests, false),
         closure_rebate = coalesce(p_closure_rebate, true), updated_at = now() where unit_id = p_mess;
  perform app.ops_audit_write('mess', p_mess, 'mess_coupon_settings', 'mess_setting', p_mess::text, app.opsb_mess_name(p_mess),
    jsonb_build_object('scan_accepts', p_scan_accepts, 'windows', v, 'join_requests', p_join_requests, 'closure_rebate', p_closure_rebate));
end $$;

-- ------------------------------------------------------------------ coupons: make, list, cancel and reissue
-- Coupons for everyone on the mess's plan for these days (optionally one hostel's residents, or chosen students). Days already holding
-- a live coupon for a meal are left alone, so running it again only fills gaps. Skipped and closed meals are made void.
create or replace function public.ops_mess_coupons_generate(p_mess bigint, p_from date, p_to date, p_hostel bigint default null, p_per_day boolean default false,
  p_students bigint[] default null) returns int
language plpgsql security definer set search_path = '' as $$
declare s ops.mess_setting; n int; v_want int; v_school bigint := public.current_school_id(); v_staff bigint := app.my_staff_id(); v_cl boolean;
begin
  if not app.opsb_is_mess(p_mess) or not app.ops_in_unit(p_mess, 'staff') then raise exception 'Only the mess staff can make coupons'; end if;
  select * into s from ops.mess_setting where unit_id = p_mess;
  if s.unit_id is null then raise exception 'Set the mess rates and meals first'; end if;
  if p_from is null or p_to is null or p_to < p_from then raise exception 'Choose the days'; end if;
  if p_from < app.opsb_today() then raise exception 'Coupons are made from today on'; end if;
  if p_to - p_from > 30 then raise exception 'Up to 31 days at a time'; end if;
  if p_to > app.opsb_today() + 62 then raise exception 'Up to two months ahead'; end if;
  if p_hostel is not null and not exists (select 1 from ops.hostel where id = p_hostel and school_id = v_school) then raise exception 'Unknown hostel'; end if;
  create temp table if not exists _mc_want (student_id bigint, day date, meals smallint) on commit drop;
  truncate pg_temp._mc_want;
  with m(meal, bit) as (values ('breakfast', 1), ('lunch', 2), ('snacks', 4), ('dinner', 8)),
  days as (
    select p.student_id, d::date as day, (p.meals & s.meals)::int mask
      from ops.mess_plan p cross join lateral generate_series(greatest(p.from_date, p_from), least(coalesce(p.to_date, p_to), p_to), interval '1 day') d
     where p.mess_id = p_mess and p.school_id = v_school and p.from_date <= p_to and coalesce(p.to_date, p_to) >= p_from and (p.meals & s.meals) > 0
       and (p_students is null or p.student_id = any(p_students))
       and (p_hostel is null or exists (select 1 from ops.hostel_allocation a join ops.hostel_room r on r.id = a.room_id
              where a.student_id = p.student_id and r.hostel_id = p_hostel and a.from_date <= d::date and (a.to_date is null or a.to_date >= d::date))))
  insert into pg_temp._mc_want (student_id, day, meals)
  select d.student_id, d.day, d.mask::smallint from days d where coalesce(p_per_day, false)
  union all
  select d.student_id, d.day, m.bit::smallint from days d cross join m where not coalesce(p_per_day, false) and d.mask & m.bit > 0;
  select count(*) into v_want from pg_temp._mc_want;
  if v_want > 40000 then raise exception 'That is % coupons at once; choose fewer days or one hostel', v_want; end if;
  v_cl := exists (select 1 from ops.mess_closure x where x.mess_id = p_mess and x.from_date <= p_to and x.to_date >= p_from);
  with m(meal, bit) as (values ('breakfast', 1), ('lunch', 2), ('snacks', 4), ('dinner', 8)),
  free as (
    select w.* from pg_temp._mc_want w
     where not exists (select 1 from ops.mess_coupon c where c.student_id = w.student_id and c.on_date = w.day and c.status = 'issued' and c.meals & w.meals > 0))
  insert into ops.mess_coupon (school_id, mess_id, student_id, on_date, meals, void_mask, token, created_by)
  select v_school, p_mess, f.student_id, f.day, f.meals,
         (f.meals & (coalesce((select bit_or(m.bit) from ops.mess_meal_log l join m on m.meal = l.meal
                                where l.student_id = f.student_id and l.on_date = f.day and l.status = 'skipped'), 0)
                    | case when v_cl then coalesce((select bit_or(m.bit) from m where ops._mc_closed(p_mess, f.day, m.bit, f.student_id) is not null), 0) else 0 end))::smallint,
         ops._mc_token(), v_staff
    from free f;
  get diagnostics n = row_count;
  perform app.ops_audit_write('mess', p_mess, 'mess_coupons_generate', 'mess_coupon', to_char(p_from, 'YYYY-MM-DD') || '..' || to_char(p_to, 'YYYY-MM-DD'), null,
    jsonb_build_object('made', n, 'hostel', p_hostel, 'per_day', coalesce(p_per_day, false), 'students', cardinality(p_students)));
  return n;
end $$;

-- coupons of a mess for a day (or up to 31 days) with the student's name, roll, class, photo and room: for the office screen and printing
create or replace function public.ops_mess_coupons(p_mess bigint, p_from date, p_to date default null, p_hostel bigint default null, p_q text default null)
returns table (id bigint, student_id bigint, name text, admission_no text, roll text, class_label text, photo text, room text, on_date date, meals smallint,
               used_mask smallint, void_mask smallint, status text, state text, token text, guest_name text, guests smallint, used_at timestamptz, cancel_reason text)
language sql stable security definer set search_path = '' as $$
  select c.id, c.student_id, coalesce(s.full_name, g.guest_name), s.admission_no,
         coalesce(nullif(s.university_reg_no, ''), (select e.roll_no::text from public.student_enrollment e where e.student_id = s.id and e.status = 'active' order by e.id desc limit 1)),
         case when s.id is not null then app.opsb_class_label(s.id) end, s.photo_path,
         case when s.id is not null then (select h.name || ' ' || r.name from ops.hostel_room r join ops.hostel h on h.id = r.hostel_id where r.id = app.opsb_student_room(s.id)) end,
         c.on_date, c.meals, c.used_mask, c.void_mask, c.status, ops._mc_state(c), c.token, g.guest_name, g.guests, c.used_at, c.cancel_reason
    from ops.mess_coupon c left join public.student s on s.id = c.student_id left join ops.mess_guest g on g.id = c.guest_id
   where c.mess_id = p_mess and c.school_id = public.current_school_id() and app.ops_in_unit(p_mess, 'staff')
     and c.on_date between p_from and coalesce(p_to, p_from) and coalesce(p_to, p_from) - p_from <= 31
     and (p_hostel is null or exists (select 1 from ops.hostel_allocation a join ops.hostel_room r on r.id = a.room_id
            where a.student_id = c.student_id and r.hostel_id = p_hostel and a.from_date <= c.on_date and (a.to_date is null or a.to_date >= c.on_date)))
     and (coalesce(btrim(p_q), '') = '' or coalesce(s.full_name, g.guest_name) ilike '%' || replace(replace(btrim(p_q), '%', ''), '_', '') || '%'
          or lower(s.admission_no) = lower(btrim(p_q)) or lower(s.university_reg_no) = lower(btrim(p_q)))
   order by c.on_date, coalesce(s.full_name, g.guest_name), c.meals, c.id
   limit 6000;
$$;

-- cancel a coupon with a reason; reissue (default) gives a new token for what is left of it, and the old QR stops working
create or replace function public.ops_mess_coupon_cancel(p_id bigint, p_reason text, p_reissue boolean default true) returns bigint
language plpgsql security definer set search_path = '' as $$
declare c ops.mess_coupon; v_new bigint; v_reason text := left(nullif(btrim(p_reason), ''), 200);
begin
  select * into c from ops.mess_coupon where id = p_id and school_id = public.current_school_id() for update;
  if c.id is null or not app.ops_in_unit(c.mess_id, 'staff') then raise exception 'Unknown coupon'; end if;
  if v_reason is null or char_length(v_reason) < 3 then raise exception 'Say why (for example: lost)'; end if;
  if c.status = 'cancelled' then raise exception 'This coupon is already cancelled'; end if;
  if c.on_date < app.opsb_today() then raise exception 'This coupon''s day is over'; end if;
  if c.meals & ~(c.used_mask | c.void_mask) = 0 then raise exception 'Nothing is left on this coupon'; end if;
  update ops.mess_coupon set status = 'cancelled', cancel_reason = v_reason where id = c.id;
  if coalesce(p_reissue, true) then
    insert into ops.mess_coupon (school_id, mess_id, student_id, guest_id, on_date, meals, used_mask, void_mask, token, replaces_id, fee_bill_id, created_by)
    values (c.school_id, c.mess_id, c.student_id, c.guest_id, c.on_date, c.meals, c.used_mask, c.void_mask, ops._mc_token(), c.id, c.fee_bill_id, app.my_staff_id())
    returning id into v_new;
  end if;
  insert into ops.mess_coupon_log (school_id, mess_id, coupon_id, new_id, action, student_id, reason, by_staff)
  values (c.school_id, c.mess_id, c.id, v_new, case when v_new is null then 'cancelled' else 'reissued' end, c.student_id, v_reason, app.my_staff_id());
  return v_new;
end $$;

create or replace function public.ops_mess_coupon_log(p_mess bigint)
returns table (at timestamptz, action text, name text, on_date date, meals smallint, reason text, by_name text)
language sql stable security definer set search_path = '' as $$
  select l.at, l.action, coalesce(s.full_name, g.guest_name), c.on_date, c.meals, l.reason, st.full_name
    from ops.mess_coupon_log l left join ops.mess_coupon c on c.id = l.coupon_id left join public.student s on s.id = l.student_id
    left join ops.mess_guest g on g.id = c.guest_id left join public.staff st on st.id = l.by_staff
   where l.mess_id = p_mess and l.school_id = public.current_school_id() and app.ops_in_unit(p_mess, 'viewer')
   order by l.at desc limit 300;
$$;

-- a paid guest coupon: the guest is written down (as ops_mess_guest_add) and gets a coupon for that meal.
-- p_pay: cash (paid at the desk), mess_bill (added to the student's month mess bill), fee (billed now in Fees), free (official guest)
create or replace function public.ops_mess_guest_coupon(p_mess bigint, p_day date, p_meal text, p_name text, p_guests int, p_pay text,
  p_student bigint default null, p_note text default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_gid bigint; v_id bigint; v_rate numeric; v_amt numeric; v_bill bigint; v_year bigint; v_due int; v_school bigint := public.current_school_id();
  v_label text;
begin
  if not app.opsb_is_mess(p_mess) or not app.ops_in_unit(p_mess, 'staff') then raise exception 'Only the mess staff can issue guest coupons'; end if;
  if app.opsb_meal_bit(p_meal) is null then raise exception 'Unknown meal'; end if;
  if p_day is null or p_day < app.opsb_today() or p_day > app.opsb_today() + 7 then raise exception 'Guest coupons are for today up to a week ahead'; end if;
  if p_pay not in ('cash', 'mess_bill', 'fee', 'free') then raise exception 'Choose how the guest pays'; end if;
  if p_pay in ('mess_bill', 'fee') and p_student is null then raise exception 'Choose the student who pays'; end if;
  if ops._mc_closed(p_mess, p_day, app.opsb_meal_bit(p_meal), null) is not null then raise exception 'The mess is closed for this meal'; end if;
  v_gid := public.ops_mess_guest_add(p_mess, p_day, p_meal, p_name, p_guests, case when p_pay = 'mess_bill' then p_student end, p_pay = 'cash', p_note);
  if p_pay = 'free' then update ops.mess_guest set rate = 0 where id = v_gid; end if;
  if p_pay = 'fee' then
    select rate * guests into v_amt from ops.mess_guest where id = v_gid;
    if coalesce(v_amt, 0) <= 0 then raise exception 'Set the guest meal rate first (mess settings)'; end if;
    select id into v_year from public.academic_year where school_id = v_school and is_current limit 1;
    if v_year is null then raise exception 'Set the current academic year first (Fees need it)'; end if;
    select coalesce(fee_due_days, 15) into v_due from ops.mess_setting where unit_id = p_mess;
    v_label := left('Mess guest meal (' || app.opsb_mess_name(p_mess) || ', ' || to_char(p_day, 'DD Mon') || ')', 80);
    v_bill := public.ct_raise_bill(p_student, 'mess', 'mess', v_amt, v_label, app.opsb_today() + coalesce(v_due, 15), 'ops.mess_guest:' || v_gid,
                                   app.student_section(p_student, v_year), v_year, v_school);
    if fees.school_source(v_school) = 'ct' then
      update fees.fee_invoice set created_by = app.my_staff_id() where id = v_bill;
      insert into fees.fee_invoice_line (invoice_id, fee_head_id, amount, kind, label, school_id) values (v_bill, null, v_amt, 'other', v_label, v_school);
    end if;
    perform public.notify_family(v_school, 'announcement', 'mguest:' || v_gid, p_student, jsonb_build_object('amount', to_char(v_amt, 'FM99,99,99,990.00')),
      'Mess guest meal', 'A guest meal of Rs {amount} is billed in Fees.', '/dashboard/fees');
  end if;
  insert into ops.mess_coupon (school_id, mess_id, guest_id, on_date, meals, token, fee_bill_id, created_by)
  values (v_school, p_mess, v_gid, p_day, app.opsb_meal_bit(p_meal), ops._mc_token(), v_bill, app.my_staff_id()) returning id into v_id;
  return v_id;
end $$;

-- removing a guest: refused once the guest coupon is used; a guest billed now in Fees has the unpaid bill cancelled
create or replace function public.ops_mess_guest_remove(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare g ops.mess_guest; v_bill bigint; v_paid numeric;
begin
  select * into g from ops.mess_guest where id = p_id and school_id = public.current_school_id();
  if g.id is null or not app.ops_in_unit(g.mess_id, 'staff') then raise exception 'Unknown guest entry'; end if;
  if exists (select 1 from ops.mess_bill b where b.mess_id = g.mess_id and b.month = date_trunc('month', g.on_date)::date and b.status = 'posted') then raise exception 'This month is already billed'; end if;
  if exists (select 1 from ops.mess_coupon c where c.guest_id = g.id and c.used_mask > 0) then raise exception 'This guest was already served'; end if;
  select c.fee_bill_id into v_bill from ops.mess_coupon c where c.guest_id = g.id and c.fee_bill_id is not null limit 1;
  if v_bill is not null then
    select x.paid_amount into v_paid from fees.bill x where x.id = v_bill;
    if coalesce(v_paid, 0) > 0 then raise exception 'The guest meal is already paid in Fees; refund it there first'; end if;
    update fees.fee_invoice set status = 'cancelled' where id = v_bill and status <> 'cancelled';
    perform public.ct_cancel_bill(v_bill, 'Mess guest removed');
  end if;
  delete from ops.mess_guest where id = g.id;
end $$;

-- a share link for a student's coupons (opens without signing in); the last link of the student at this mess is replaced
create or replace function public.ops_mess_coupon_share(p_mess bigint, p_student bigint, p_days int default 31) returns text
language plpgsql security definer set search_path = '' as $$
declare v_tok text := encode(extensions.gen_random_bytes(24), 'hex');
begin
  if not app.opsb_is_mess(p_mess) or not app.ops_in_unit(p_mess, 'staff') then raise exception 'Only the mess staff can share coupons'; end if;
  if not exists (select 1 from ops.mess_plan p where p.student_id = p_student and p.mess_id = p_mess and (p.to_date is null or p.to_date >= app.opsb_today())
                   and p.school_id = public.current_school_id()) then raise exception 'This student is not on this mess''s plan'; end if;
  update ops.mess_coupon_share set revoked_at = now() where student_id = p_student and mess_id = p_mess and revoked_at is null;
  insert into ops.mess_coupon_share (school_id, mess_id, student_id, token, expires_at, created_by)
  values (public.current_school_id(), p_mess, p_student, v_tok, now() + make_interval(days => greatest(1, least(coalesce(p_days, 31), 62))), app.my_staff_id());
  insert into ops.mess_coupon_log (school_id, mess_id, action, student_id, by_staff) values (public.current_school_id(), p_mess, 'shared', p_student, app.my_staff_id());
  return v_tok;
end $$;

create or replace function public.ops_mess_coupon_unshare(p_mess bigint, p_student bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.opsb_is_mess(p_mess) or not app.ops_in_unit(p_mess, 'staff') then raise exception 'Only the mess staff can do this'; end if;
  update ops.mess_coupon_share set revoked_at = now() where student_id = p_student and mess_id = p_mess and revoked_at is null and school_id = public.current_school_id();
  insert into ops.mess_coupon_log (school_id, mess_id, action, student_id, by_staff) values (public.current_school_id(), p_mess, 'share_revoked', p_student, app.my_staff_id());
end $$;

-- a student's coupons as one list for the screens (yesterday's week to two weeks ahead). The QR token is given only for today's open
-- coupons, and only to the student themself or a share link: a parent sees the coupons read-only.
create or replace function ops._mc_student_view(p_student bigint, p_mess bigint, p_with_token boolean) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'today', app.opsb_today(), 'now', now(),
    'windows', coalesce((select s.windows from ops.mess_setting s where s.unit_id = p_mess), ops._mc_default_windows()),
    'scan_accepts', coalesce((select s.scan_accepts from ops.mess_setting s where s.unit_id = p_mess), 'either'),
    'coupons', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'day', c.on_date, 'meals', c.meals, 'used', c.used_mask, 'void', c.void_mask,
                     'used_at', c.used_at, 'state', ops._mc_state(c),
                     'token', case when p_with_token and ops._mc_state(c) = 'open' then c.token end) order by c.on_date, c.meals)
                 from ops.mess_coupon c where c.student_id = p_student and c.mess_id = p_mess and c.status = 'issued'
                  and c.on_date between app.opsb_today() - 7 and app.opsb_today() + 14), '[]'::jsonb),
    'closures', coalesce((select jsonb_agg(jsonb_build_object('from', x.from_date, 'to', x.to_date, 'meals', x.meals, 'reason', x.reason) order by x.from_date)
                 from ops.mess_closure x where x.mess_id = p_mess and x.to_date >= app.opsb_today() - 7 and x.from_date <= app.opsb_today() + 14
                  and (x.hostel_id is null or exists (select 1 from ops.hostel_allocation a join ops.hostel_room r on r.id = a.room_id
                         where a.student_id = p_student and r.hostel_id = x.hostel_id and (a.to_date is null or a.to_date >= x.from_date) and a.from_date <= x.to_date))), '[]'::jsonb)) $$;

create or replace function public.my_mess_coupons(p_student bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_mess bigint; v_self boolean;
begin
  if not app.owns_student(p_student) then return null; end if;
  select p.mess_id into v_mess from ops.mess_plan p where p.student_id = p_student and p.school_id = public.current_school_id()
     and p.from_date <= app.opsb_today() + 14 and (p.to_date is null or p.to_date >= app.opsb_today() - 7) order by (p.to_date is null) desc, p.from_date desc limit 1;
  if v_mess is null then return jsonb_build_object('mess', null); end if;
  v_self := exists (select 1 from public.profile pr where pr.id = auth.uid() and pr.student_id = p_student);
  return ops._mc_student_view(p_student, v_mess, v_self) || jsonb_build_object('mess', app.opsb_mess_name(v_mess), 'mess_id', v_mess, 'self', v_self);
end $$;

-- the share link page (no sign-in): the student's name, institution and coupons; today's open coupons with their QR
create or replace function public.mess_coupons_by_token(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare sh ops.mess_coupon_share;
begin
  if p_token is null or p_token !~ '^[a-f0-9]{48}$' then return null; end if;
  select * into sh from ops.mess_coupon_share where token = p_token and revoked_at is null and expires_at > now();
  if sh.id is null then return null; end if;
  return ops._mc_student_view(sh.student_id, sh.mess_id, true) || jsonb_build_object(
    'student', (select s.full_name from public.student s where s.id = sh.student_id and s.status = 'active'),
    'admission_no', (select s.admission_no from public.student s where s.id = sh.student_id),
    'school', (select coalesce(sc.short_name, sc.name) from public.school sc where sc.id = sh.school_id),
    'mess', (select u.name from ops.ops_unit u where u.id = sh.mess_id), 'expires_at', sh.expires_at);
end $$;

-- ------------------------------------------------------------------ the counter: ID cards and coupons
create or replace function public.ops_mess_scan(p_mess bigint, p_meal text, p_code text)
returns table (ok boolean, message text, student_name text, diet text, avoid text[], sick text)
language plpgsql security definer set search_path = '' as $$
declare v_stu bigint; v_day date := app.opsb_today(); v_name text; v_diet text; v_avoid text[]; v_prev text; v_prev_at timestamptz; v_plan boolean; v_sick text;
  v_mode text; v_code text := btrim(coalesce(p_code, '')); v_tok text; c ops.mess_coupon; v_bit smallint := app.opsb_meal_bit(p_meal); w time[];
  v_now time := (now() at time zone 'Asia/Kolkata')::time; v_closed text; g ops.mess_guest;
begin
  if not app.opsb_is_mess(p_mess) or not app.ops_in_unit(p_mess, 'staff') then raise exception 'Only the mess staff can mark meals'; end if;
  if v_bit is null then raise exception 'Unknown meal'; end if;
  v_mode := coalesce((select s.scan_accepts from ops.mess_setting s where s.unit_id = p_mess), 'either');
  if v_code ~* '^ctm:[a-f0-9]{32}$' then
    -- ---------------- a coupon
    v_tok := lower(substr(v_code, 5));
    if v_mode = 'id_card' then return query select false, 'This counter takes ID cards, not coupons', null::text, null::text, null::text[], null::text; return; end if;
    select * into c from ops.mess_coupon x where x.token = v_tok and x.school_id = public.current_school_id() for update;
    if c.id is null then return query select false, 'Not a valid coupon', null::text, null::text, null::text[], null::text; return; end if;
    if c.student_id is not null then
      select s.full_name, coalesce(pr.diet, 'veg'), coalesce(pr.avoid, '{}') into v_name, v_diet, v_avoid
        from public.student s left join ops.hostel_mess_preference pr on pr.student_id = s.id where s.id = c.student_id;
    else
      select * into g from ops.mess_guest where id = c.guest_id;
      v_name := 'Guest: ' || g.guest_name || case when g.guests > 1 then ' (' || g.guests || ')' else '' end;
    end if;
    if c.mess_id <> p_mess then return query select false, 'This coupon is for ' || app.opsb_mess_name(c.mess_id), v_name, v_diet, v_avoid, null::text; return; end if;
    if c.status = 'cancelled' then return query select false, 'This coupon was cancelled' || case when exists (select 1 from ops.mess_coupon n where n.replaces_id = c.id) then ' and a new one given' else '' end,
      v_name, v_diet, v_avoid, null::text; return; end if;
    if c.on_date > v_day then return query select false, 'This coupon is for ' || to_char(c.on_date, 'DD Mon'), v_name, v_diet, v_avoid, null::text; return; end if;
    if c.on_date < v_day then return query select false, 'Expired: it was for ' || to_char(c.on_date, 'DD Mon'), v_name, v_diet, v_avoid, null::text; return; end if;
    if c.meals & v_bit = 0 then return query select false, 'This coupon is for ' || ops._mc_meal_names(c.meals), v_name, v_diet, v_avoid, null::text; return; end if;
    if c.used_mask & v_bit > 0 then
      v_prev_at := coalesce((select l.at from ops.mess_meal_log l where l.student_id = c.student_id and l.on_date = c.on_date and l.meal = p_meal and l.status = 'present'), c.used_at);
      return query select false, 'Already served at ' || to_char(v_prev_at at time zone 'Asia/Kolkata', 'HH24:MI'), v_name, v_diet, v_avoid, null::text; return;
    end if;
    v_closed := ops._mc_closed(p_mess, v_day, v_bit, c.student_id);
    if v_closed is not null then return query select false, 'Mess closed: ' || v_closed, v_name, v_diet, v_avoid, null::text; return; end if;
    if c.void_mask & v_bit > 0 then return query select false, 'This meal was skipped, so the coupon is void', v_name, v_diet, v_avoid, null::text; return; end if;
    w := ops._mc_win(p_mess, p_meal);
    if v_now < w[1] then return query select false, 'Too early: ' || p_meal || ' is ' || to_char(w[1], 'HH24:MI') || ' to ' || to_char(w[2], 'HH24:MI'), v_name, v_diet, v_avoid, null::text; return; end if;
    if v_now > w[2] then return query select false, 'Expired: ' || p_meal || ' ended at ' || to_char(w[2], 'HH24:MI'), v_name, v_diet, v_avoid, null::text; return; end if;
    if c.student_id is not null then
      select l.status, l.at into v_prev, v_prev_at from ops.mess_meal_log l where l.student_id = c.student_id and l.on_date = v_day and l.meal = p_meal;
      if v_prev = 'present' then
        update ops.mess_coupon set used_mask = (used_mask | v_bit)::smallint, used_at = coalesce(used_at, v_prev_at) where id = c.id;
        return query select false, 'Already served at ' || to_char(v_prev_at at time zone 'Asia/Kolkata', 'HH24:MI'), v_name, v_diet, v_avoid, null::text; return;
      end if;
      select sm.service into v_sick from ops.mess_sick_meal sm where sm.student_id = c.student_id and sm.mess_id = p_mess and sm.status = 'accepted'
         and v_day between sm.from_date and sm.to_date and sm.meals & v_bit > 0 limit 1;
      insert into ops.mess_meal_log (school_id, mess_id, student_id, on_date, meal, status, source, by_staff)
      values (public.current_school_id(), p_mess, c.student_id, v_day, p_meal, 'present', 'scan', app.my_staff_id())
      on conflict (student_id, on_date, meal) do update set status = 'present', source = 'scan', mess_id = excluded.mess_id, by_staff = excluded.by_staff, at = now();
    end if;
    update ops.mess_coupon set used_mask = (used_mask | v_bit)::smallint, used_at = now(), used_by = app.my_staff_id() where id = c.id;
    return query select true, 'Served (coupon)', v_name, v_diet, v_avoid, v_sick; return;
  end if;

  -- ---------------- an ID card or a typed number (as before)
  if v_mode = 'coupon' then return query select false, 'This mess takes meal coupons only. Ask for today''s coupon', null::text, null::text, null::text[], null::text; return; end if;
  v_stu := app.opsb_resolve_student(v_code);
  if v_stu is null then return query select false, 'No student found for that card or number', null::text, null::text, null::text[], null::text; return; end if;
  select s.full_name, coalesce(pr.diet, 'veg'), coalesce(pr.avoid, '{}') into v_name, v_diet, v_avoid
    from public.student s left join ops.hostel_mess_preference pr on pr.student_id = s.id where s.id = v_stu;
  select exists (select 1 from ops.mess_plan p where p.student_id = v_stu and p.mess_id = p_mess and p.from_date <= v_day and (p.to_date is null or p.to_date >= v_day)
                   and p.meals & v_bit > 0) into v_plan;
  select sm.service into v_sick from ops.mess_sick_meal sm where sm.student_id = v_stu and sm.mess_id = p_mess and sm.status = 'accepted'
     and v_day between sm.from_date and sm.to_date and sm.meals & v_bit > 0 limit 1;
  select l.status, l.at into v_prev, v_prev_at from ops.mess_meal_log l where l.student_id = v_stu and l.on_date = v_day and l.meal = p_meal;
  if v_prev = 'present' then return query select false, 'Already served at ' || to_char(v_prev_at at time zone 'Asia/Kolkata', 'HH24:MI'), v_name, v_diet, v_avoid, v_sick; return; end if;
  v_closed := ops._mc_closed(p_mess, v_day, v_bit, v_stu);
  if v_closed is not null then return query select false, 'Mess closed: ' || v_closed, v_name, v_diet, v_avoid, v_sick; return; end if;
  insert into ops.mess_meal_log (school_id, mess_id, student_id, on_date, meal, status, source, by_staff)
  values (public.current_school_id(), p_mess, v_stu, v_day, p_meal, 'present', 'scan', app.my_staff_id())
  on conflict (student_id, on_date, meal) do update set status = 'present', source = 'scan', mess_id = excluded.mess_id, by_staff = excluded.by_staff, at = now();
  -- the day's coupon for this meal cannot be used again
  update ops.mess_coupon set used_mask = (used_mask | v_bit)::smallint, used_at = now(), used_by = app.my_staff_id()
   where student_id = v_stu and on_date = v_day and mess_id = p_mess and status = 'issued' and meals & v_bit > 0 and used_mask & v_bit = 0;
  return query select true, case when not v_plan then 'Served: not on this mess''s plan for this meal (charged as a casual meal)'
                                 when v_prev = 'skipped' then 'Served (had skipped this meal)' else 'Served' end, v_name, v_diet, v_avoid, v_sick;
end $$;

-- ------------------------------------------------------------------ closures
create or replace function public.ops_mess_closure_add(p_mess bigint, p_from date, p_to date, p_meals int, p_hostel bigint, p_reason text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint; v_school bigint := public.current_school_id(); v_to date := coalesce(p_to, p_from); s ops.mess_setting; n int;
begin
  if not app.opsb_is_mess(p_mess) then raise exception 'Unknown mess'; end if;
  if not app.ops_in_unit(p_mess, 'head') then raise exception 'Only the mess head (or the office) can close the mess'; end if;
  if p_from is null or v_to < p_from then raise exception 'Choose the days'; end if;
  if p_from < app.opsb_today() then raise exception 'Closures are from today on'; end if;
  if v_to - p_from > 62 or v_to > app.opsb_today() + 180 then raise exception 'Up to two months at a time, within six months'; end if;
  if coalesce(p_meals, 0) not between 1 and 15 then raise exception 'Choose the meals'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Give the reason students will see'; end if;
  if p_hostel is not null and not exists (select 1 from ops.hostel where id = p_hostel and school_id = v_school) then raise exception 'Unknown hostel'; end if;
  select * into s from ops.mess_setting where unit_id = p_mess;
  insert into ops.mess_closure (school_id, mess_id, hostel_id, from_date, to_date, meals, reason, created_by)
  values (v_school, p_mess, p_hostel, p_from, v_to, p_meals, left(btrim(p_reason), 200), app.my_staff_id()) returning id into v_id;
  -- planned meals in it are skipped ('closed'): coupons void (trigger), counts and per-meal bills leave them out (the closure itself is audited)
  perform set_config('audit.quiet', 'on', true);
  with m(meal, bit) as (values ('breakfast', 1), ('lunch', 2), ('snacks', 4), ('dinner', 8))
  insert into ops.mess_meal_log (school_id, mess_id, student_id, on_date, meal, status, source, by_staff)
  select v_school, p_mess, p.student_id, d::date, m.meal, 'skipped', 'closed', app.my_staff_id()
    from ops.mess_plan p cross join lateral generate_series(greatest(p.from_date, p_from), least(coalesce(p.to_date, v_to), v_to), interval '1 day') d cross join m
   where p.mess_id = p_mess and p.school_id = v_school and p.from_date <= v_to and coalesce(p.to_date, v_to) >= p_from
     and p.meals & m.bit > 0 and p_meals & m.bit > 0 and coalesce(s.meals, 15) & m.bit > 0
     and (p_hostel is null or exists (select 1 from ops.hostel_allocation a join ops.hostel_room r on r.id = a.room_id
            where a.student_id = p.student_id and r.hostel_id = p_hostel and a.from_date <= d::date and (a.to_date is null or a.to_date >= d::date)))
  on conflict (student_id, on_date, meal) do nothing;
  get diagnostics n = row_count;
  perform set_config('audit.quiet', 'off', true);
  -- guests' coupons for those meals (whole-mess closures)
  if p_hostel is null then
    update ops.mess_coupon c set void_mask = c.meals
     where c.mess_id = p_mess and c.guest_id is not null and c.status = 'issued' and c.on_date between p_from and v_to and c.meals & p_meals > 0 and c.used_mask = 0;
  end if;
  perform app.ops_audit_write('mess', p_mess, 'mess_closure_add', 'mess_closure', v_id::text, left(btrim(p_reason), 120),
    jsonb_build_object('from', p_from, 'to', v_to, 'meals', p_meals, 'hostel', p_hostel, 'skipped', n));
  return v_id;
end $$;

-- take a closure back (today on): its skipped rows go, coupons come back; days already past stay closed
create or replace function public.ops_mess_closure_remove(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare x ops.mess_closure; v_from date;
begin
  select * into x from ops.mess_closure where id = p_id and school_id = public.current_school_id() for update;
  if x.id is null or not app.ops_in_unit(x.mess_id, 'head') then raise exception 'Unknown closure'; end if;
  if x.to_date < app.opsb_today() then raise exception 'This closure is over'; end if;
  v_from := greatest(x.from_date, app.opsb_today());
  delete from ops.mess_meal_log l where l.mess_id = x.mess_id and l.source = 'closed' and l.status = 'skipped' and l.on_date between v_from and x.to_date
     and x.meals & app.opsb_meal_bit(l.meal) > 0
     and not exists (select 1 from ops.mess_closure o where o.id <> x.id and o.mess_id = x.mess_id and l.on_date between o.from_date and o.to_date and o.meals & app.opsb_meal_bit(l.meal) > 0)
     and (x.hostel_id is null or exists (select 1 from ops.hostel_allocation a join ops.hostel_room r on r.id = a.room_id
            where a.student_id = l.student_id and r.hostel_id = x.hostel_id and a.from_date <= l.on_date and (a.to_date is null or a.to_date >= l.on_date)));
  if x.hostel_id is null then
    update ops.mess_coupon c set void_mask = 0
     where c.mess_id = x.mess_id and c.guest_id is not null and c.status = 'issued' and c.on_date between v_from and x.to_date and c.meals & x.meals > 0 and c.used_mask = 0;
  end if;
  if x.from_date < app.opsb_today() then update ops.mess_closure set to_date = app.opsb_today() - 1 where id = x.id;
  else delete from ops.mess_closure where id = x.id; end if;
  perform app.ops_audit_write('mess', x.mess_id, 'mess_closure_remove', 'mess_closure', x.id::text, x.reason, jsonb_build_object('from', v_from, 'to', x.to_date));
end $$;

-- skipping: undoing a skip never removes a closure; a closed meal cannot be "un-skipped" by the student
do $patch$
declare d text := replace(pg_get_functiondef('public.mess_skip_meal(bigint, date, text, boolean)'::regprocedure), E'\r', ''); n int;
  f text := 'meal = p_meal and status = ''skipped'';';
begin
  if position('and source = ''self'';' in d) = 0 then
    n := (length(d) - length(replace(d, f, ''))) / length(f);
    if n <> 1 then raise exception '0908: mess_skip_meal anchor found % times', n; end if;
    execute replace(d, f, 'meal = p_meal and status = ''skipped'' and source = ''self'';');
  end if;
end $patch$;

-- flat monthly bills: closed whole days come off when the mess setting closure_rebate is on (per-meal bills never charge closed meals)
do $patch$
declare d text := replace(pg_get_functiondef('public.mess_close_month(bigint, date)'::regprocedure), E'\r', ''); n int; i int;
  finds text[] := array['r.b >= sl.at) away', 'bool_and(x.away) all_away,', 'count(*) filter (where pd.all_away)::int away_days,',
                        's.monthly_rate * d.away_days / v_days else 0 end', '''days_in_month'', v_days'];
  repls text[] := array['r.b >= sl.at) away, coalesce(l.source = ''closed'', false) closed',
                        'bool_and(x.away) all_away, (bool_and(x.closed) and not bool_and(x.away)) all_closed,',
                        'count(*) filter (where pd.all_away)::int away_days, count(*) filter (where pd.all_closed)::int closed_days,',
                        's.monthly_rate * d.away_days / v_days else 0 end' || E'\n' || '                     - case when s.closure_rebate then s.monthly_rate * coalesce(d.closed_days, 0) / v_days else 0 end',
                        '''days_in_month'', v_days, ''closed_days'', coalesce(d.closed_days, 0)'];
begin
  if position('all_closed' in d) > 0 then return; end if;
  for i in 1 .. cardinality(finds) loop
    n := (length(d) - length(replace(d, finds[i], ''))) / length(finds[i]);
    if n <> 1 then raise exception '0908: mess_close_month anchor % found % times', i, n; end if;
    d := replace(d, finds[i], repls[i]);
  end loop;
  execute d;
end $patch$;

create or replace function public.ops_mess_closures(p_mess bigint)
returns table (id bigint, hostel text, from_date date, to_date date, meals smallint, reason text, by_name text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select x.id, h.name, x.from_date, x.to_date, x.meals, x.reason, st.full_name, x.created_at
    from ops.mess_closure x left join ops.hostel h on h.id = x.hostel_id left join public.staff st on st.id = x.created_by
   where x.mess_id = p_mess and x.school_id = public.current_school_id() and app.ops_in_unit(p_mess, 'viewer') and x.to_date >= app.opsb_today() - 60
   order by x.from_date desc limit 200;
$$;

-- ------------------------------------------------------------------ caterer and the vendor statement
create or replace function public.ops_mess_caterer_save(p_mess bigint, p_vendor bigint, p_name text, p_rates numeric[], p_from date, p_note text default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint; v_name text := nullif(btrim(coalesce(p_name, '')), ''); v_school bigint := public.current_school_id();
begin
  if not app.opsb_is_mess(p_mess) then raise exception 'Unknown mess'; end if;
  if not (app.ops_in_unit(p_mess, 'head') or coalesce(app.is_finance(), false)) then raise exception 'Only the mess head, the office or finance can set the caterer'; end if;
  if p_vendor is not null then
    select coalesce(v_name, v.name) into v_name from ops.pur_vendor v where v.id = p_vendor and v.school_id = v_school and v.status = 'active';
    if not found then raise exception 'Choose an active vendor'; end if;
  end if;
  if v_name is null or char_length(v_name) < 2 then raise exception 'Give the caterer''s name or choose a vendor'; end if;
  if p_rates is null or cardinality(p_rates) <> 4 or exists (select 1 from unnest(p_rates) r where r is null or r < 0 or r > 10000) then raise exception 'Give the four per-head rates (0 if not served)'; end if;
  if p_from is null or p_from < app.opsb_today() - 62 or p_from > app.opsb_today() + 120 then raise exception 'The start date is within two months back and four months ahead'; end if;
  -- the contract running then ends the day before; later ones are replaced
  delete from ops.mess_caterer where mess_id = p_mess and from_date >= p_from;
  update ops.mess_caterer set to_date = p_from - 1 where mess_id = p_mess and from_date < p_from and (to_date is null or to_date >= p_from);
  insert into ops.mess_caterer (school_id, mess_id, vendor_id, name, rate_breakfast, rate_lunch, rate_snacks, rate_dinner, from_date, note, created_by)
  values (v_school, p_mess, p_vendor, left(v_name, 120), p_rates[1], p_rates[2], p_rates[3], p_rates[4], p_from, left(nullif(btrim(p_note), ''), 300), app.my_staff_id())
  returning id into v_id;
  perform app.ops_audit_write('mess', p_mess, 'mess_caterer_save', 'mess_caterer', v_id::text, v_name, jsonb_build_object('rates', p_rates, 'from', p_from));
  return v_id;
end $$;

create or replace function public.ops_mess_caterers(p_mess bigint)
returns table (id bigint, vendor_id bigint, name text, rate_breakfast numeric, rate_lunch numeric, rate_snacks numeric, rate_dinner numeric, from_date date, to_date date, note text)
language sql stable security definer set search_path = '' as $$
  select c.id, c.vendor_id, c.name, c.rate_breakfast, c.rate_lunch, c.rate_snacks, c.rate_dinner, c.from_date, c.to_date, c.note
    from ops.mess_caterer c where c.mess_id = p_mess and c.school_id = public.current_school_id()
     and (app.ops_in_unit(p_mess, 'viewer') or coalesce(app.is_finance(), false))
   order by c.from_date desc limit 50;
$$;

-- active vendors to choose from (the store's vendor list)
create or replace function public.ops_mess_vendor_choices()
returns table (id bigint, name text, gstin text)
language sql stable security definer set search_path = '' as $$
  select v.id, v.name, v.gstin from ops.pur_vendor v
   where v.school_id = public.current_school_id() and v.status = 'active'
     and (exists (select 1 from ops.ops_unit u where u.school_id = v.school_id and u.kind = 'mess' and app.ops_in_unit(u.id, 'head')) or coalesce(app.is_finance(), false))
   order by v.name limit 500;
$$;

-- a month's heads served per day and meal (students scanned or ticked + guests; closed meals out) at the caterer's rate that day
create or replace function public.ops_mess_vendor_statement(p_mess bigint, p_month date)
returns table (on_date date, meal text, students int, guests int, heads int, rate numeric, amount numeric, caterer text)
language sql stable security definer set search_path = '' as $$
  with ok as (select app.opsb_is_mess(p_mess) and (app.ops_in_unit(p_mess, 'viewer') or coalesce(app.is_finance(), false)) v),
  r as (select date_trunc('month', p_month)::date a, (date_trunc('month', p_month) + interval '1 month - 1 day')::date b),
  m(meal, bit) as (values ('breakfast', 1), ('lunch', 2), ('snacks', 4), ('dinner', 8)),
  st as (select l.on_date, l.meal, count(*)::int n from ops.mess_meal_log l, r
          where (select v from ok) and l.mess_id = p_mess and l.status = 'present' and l.on_date between r.a and r.b group by 1, 2),
  gu as (select g.on_date, g.meal, sum(g.guests)::int n from ops.mess_guest g, r
          where (select v from ok) and g.mess_id = p_mess and g.on_date between r.a and r.b
            and not exists (select 1 from ops.mess_closure x where x.mess_id = p_mess and x.hostel_id is null and g.on_date between x.from_date and x.to_date
                              and x.meals & app.opsb_meal_bit(g.meal) > 0)
            and not exists (select 1 from ops.mess_coupon c where c.guest_id = g.id and c.void_mask > 0)
          group by 1, 2),
  k as (select on_date, meal from st union select on_date, meal from gu)
  select k.on_date, k.meal, coalesce(st.n, 0), coalesce(gu.n, 0), coalesce(st.n, 0) + coalesce(gu.n, 0),
         case k.meal when 'breakfast' then c.rate_breakfast when 'lunch' then c.rate_lunch when 'snacks' then c.rate_snacks else c.rate_dinner end,
         round((coalesce(st.n, 0) + coalesce(gu.n, 0)) * coalesce(case k.meal when 'breakfast' then c.rate_breakfast when 'lunch' then c.rate_lunch
                                                                            when 'snacks' then c.rate_snacks else c.rate_dinner end, 0), 2),
         c.name
    from k join m on m.meal = k.meal left join st on st.on_date = k.on_date and st.meal = k.meal left join gu on gu.on_date = k.on_date and gu.meal = k.meal
    left join lateral (select x.* from ops.mess_caterer x where x.mess_id = p_mess and x.from_date <= k.on_date and (x.to_date is null or x.to_date >= k.on_date)
                        order by x.from_date desc limit 1) c on true
   order by k.on_date, m.bit;
$$;

-- ------------------------------------------------------------------ join requests (students not on a plan)
-- the campus's messes for a student without a plan: rates, whether a request can be sent, and the student's last request
create or replace function public.my_mess_options(p_student bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when app.owns_student(p_student) then jsonb_build_object(
    'messes', coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'name', u.name, 'hostel', h.name, 'billing', s.billing, 'monthly', s.monthly_rate,
                 'rates', jsonb_build_array(s.rate_breakfast, s.rate_lunch, s.rate_snacks, s.rate_dinner), 'meals', s.meals, 'requests', s.join_requests) order by u.name)
               from ops.ops_unit u join ops.mess_setting s on s.unit_id = u.id left join ops.hostel h on h.id = s.hostel_id
              where u.kind = 'mess' and u.active and u.school_id = public.current_school_id()), '[]'::jsonb),
    'request', (select jsonb_build_object('id', r.id, 'mess', u.name, 'from', r.from_date, 'meals', r.meals, 'status', r.status, 'note', r.decision_note, 'at', r.created_at)
                  from ops.mess_join_request r join ops.ops_unit u on u.id = r.mess_id where r.student_id = p_student order by r.created_at desc limit 1)) end;
$$;

create or replace function public.mess_join_request(p_student bigint, p_mess bigint, p_from date, p_meals int, p_note text default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  if not app.owns_student(p_student) then raise exception 'Not allowed'; end if;
  if not exists (select 1 from ops.mess_setting s join ops.ops_unit u on u.id = s.unit_id where s.unit_id = p_mess and s.join_requests and u.active
                   and u.school_id = public.current_school_id()) then raise exception 'This mess does not take requests; ask the office'; end if;
  if p_from is null or p_from < app.opsb_today() or p_from > app.opsb_today() + 90 then raise exception 'Choose a start date from today, up to three months ahead'; end if;
  if coalesce(p_meals, 0) not between 1 and 15 then raise exception 'Choose the meals'; end if;
  if exists (select 1 from ops.mess_plan p where p.student_id = p_student and (p.to_date is null or p.to_date >= p_from)) then raise exception 'Already on a mess plan from that day'; end if;
  if exists (select 1 from ops.mess_join_request r where r.student_id = p_student and r.status = 'requested') then raise exception 'A request is already waiting'; end if;
  insert into ops.mess_join_request (school_id, mess_id, student_id, from_date, meals, note)
  values (public.current_school_id(), p_mess, p_student, p_from, p_meals, left(nullif(btrim(p_note), ''), 300)) returning id into v_id;
  return v_id;
end $$;

create or replace function public.mess_join_cancel(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare r ops.mess_join_request;
begin
  select * into r from ops.mess_join_request where id = p_id and school_id = public.current_school_id() for update;
  if r.id is null or not app.owns_student(r.student_id) then raise exception 'Unknown request'; end if;
  if r.status <> 'requested' then raise exception 'This request is already decided'; end if;
  update ops.mess_join_request set status = 'cancelled' where id = r.id;
end $$;

create or replace function public.ops_mess_join_requests(p_mess bigint, p_open boolean default true)
returns table (id bigint, student_id bigint, name text, admission_no text, class_label text, room text, from_date date, meals smallint, note text,
               status text, decision_note text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select r.id, s.id, s.full_name, s.admission_no, app.opsb_class_label(s.id),
         (select h.name || ' ' || rm.name from ops.hostel_room rm join ops.hostel h on h.id = rm.hostel_id where rm.id = app.opsb_student_room(s.id)),
         r.from_date, r.meals, r.note, r.status, r.decision_note, r.created_at
    from ops.mess_join_request r join public.student s on s.id = r.student_id
   where r.mess_id = p_mess and r.school_id = public.current_school_id() and app.ops_in_unit(p_mess, 'viewer')
     and (not p_open or r.status = 'requested')
   order by r.created_at limit 500;
$$;

create or replace function public.ops_mess_join_decide(p_id bigint, p_approve boolean, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare r ops.mess_join_request; n int;
begin
  select * into r from ops.mess_join_request where id = p_id and school_id = public.current_school_id() for update;
  if r.id is null or not app.ops_in_unit(r.mess_id, 'staff') then raise exception 'Unknown request'; end if;
  if r.status <> 'requested' then raise exception 'This request is already decided'; end if;
  if p_approve then
    n := public.ops_mess_enrol(r.mess_id, array[r.student_id], greatest(r.from_date, app.opsb_today()), r.meals);
    if n = 0 then raise exception 'The student is already on a mess plan from that day'; end if;
  elsif char_length(btrim(coalesce(p_note, ''))) < 3 then raise exception 'Say why it is declined';
  end if;
  update ops.mess_join_request set status = case when p_approve then 'approved' else 'declined' end, decision_note = left(nullif(btrim(p_note), ''), 200),
         decided_by = app.my_staff_id(), decided_at = now() where id = r.id;
  perform public.notify_family(r.school_id, 'announcement', 'mjoin:' || r.id, r.student_id,
    jsonb_build_object('mess', app.opsb_mess_name(r.mess_id), 'from', to_char(greatest(r.from_date, app.opsb_today()), 'DD Mon')),
    case when p_approve then 'Mess plan approved' else 'Mess request declined' end,
    case when p_approve then 'You are on the {mess} plan from {from}.' else 'The request to join {mess} was declined. See Hostel, Mess.' end, '/dashboard/hostel?tab=mess');
end $$;

-- ------------------------------------------------------------------ grants
revoke all on function ops._mc_default_windows(), ops._mc_win(bigint, text), ops._mc_until(bigint, date, int), ops._mc_token(),
  ops._mc_closed(bigint, date, int, bigint), ops._mc_meal_names(int), ops._mc_state(ops.mess_coupon), ops._mc_on_meal_log(), ops._mc_plan_changed(),
  ops._mc_student_view(bigint, bigint, boolean) from public, anon, authenticated;
do $$ declare f text; begin
  foreach f in array array['public.ops_mess_coupon_settings(bigint, text, jsonb, boolean, boolean)',
    'public.ops_mess_coupons_generate(bigint, date, date, bigint, boolean, bigint[])', 'public.ops_mess_coupons(bigint, date, date, bigint, text)',
    'public.ops_mess_coupon_cancel(bigint, text, boolean)', 'public.ops_mess_coupon_log(bigint)',
    'public.ops_mess_guest_coupon(bigint, date, text, text, int, text, bigint, text)', 'public.ops_mess_guest_remove(bigint)',
    'public.ops_mess_coupon_share(bigint, bigint, int)', 'public.ops_mess_coupon_unshare(bigint, bigint)', 'public.my_mess_coupons(bigint)',
    'public.ops_mess_scan(bigint, text, text)', 'public.ops_mess_closure_add(bigint, date, date, int, bigint, text)', 'public.ops_mess_closure_remove(bigint)',
    'public.ops_mess_closures(bigint)', 'public.ops_mess_caterer_save(bigint, bigint, text, numeric[], date, text)', 'public.ops_mess_caterers(bigint)',
    'public.ops_mess_vendor_choices()', 'public.ops_mess_vendor_statement(bigint, date)', 'public.my_mess_options(bigint)',
    'public.mess_join_request(bigint, bigint, date, int, text)', 'public.mess_join_cancel(bigint)', 'public.ops_mess_join_requests(bigint, boolean)',
    'public.ops_mess_join_decide(bigint, boolean, text)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
-- the share-link page is the one thing a person without a login may open
revoke all on function public.mess_coupons_by_token(text) from public;
grant execute on function public.mess_coupons_by_token(text) to anon, authenticated;

commit;
notify pgrst, 'reload schema';
