-- Eternity Operations, package B, part 2 (0316): messes, menus, meal plans, meal counts and scanning, guests, sick-meal
-- requests (staff side), coarse diet preferences, stock issued to the mess, and monthly mess bills that are posted into
-- the CampusTwin fee records (fee_invoice + one fee_invoice_line of kind 'other' labelled "Mess (...)"), so the existing
-- fee screens, receipts, reminders and the Finance sync handle them with no change.
-- Needs 0314 (ops_unit kind 'mess', app.ops_in_unit) and 0315 (helpers, hostel_mess_preference).
--
-- A mess is an ops_unit of kind 'mess'; its settings live in mess_setting (one row per mess unit, made on first save).
-- Mess staff (unit role staff/head on the mess unit) and the mess head (mess_head grant or position, through app.ops_in_unit) see only
-- their messes. Students and families read the menu of their campus, their own meals and bills, and may skip a meal
-- before the cut-off (CampusTwin screens for this are left to package F; the functions are here).
-- Billing, per mess:
--   per_meal: every planned meal is charged unless skipped in time or the student was away on a hostel pass at meal time
--             (left_at .. returned_at); a meal served without a plan is charged too; guests billed to a student are added.
--   flat:     the monthly rate for the days on the plan; when the student was away on a pass for whole days, and those days
--             reach the rebate minimum, those days are taken off. Skipped meals do not reduce a flat bill.
-- Diet data is coarse only (diet kind + a fixed list of foods to avoid). Sick-meal requests carry the student, dates,
-- meals, the kind of service and the status: no reason, no link to health records.
begin;

-- ------------------------------------------------------------------ tables
create table if not exists public.mess_setting (
  unit_id           bigint primary key references public.ops_unit(id) on delete cascade,
  school_id         bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  hostel_id         bigint references public.hostel(id) on delete set null,
  capacity          int check (capacity is null or capacity between 1 and 20000),
  billing           text not null default 'per_meal' check (billing in ('per_meal', 'flat')),
  rate_breakfast    numeric(8,2) not null default 0 check (rate_breakfast >= 0),
  rate_lunch        numeric(8,2) not null default 0 check (rate_lunch >= 0),
  rate_snacks       numeric(8,2) not null default 0 check (rate_snacks >= 0),
  rate_dinner       numeric(8,2) not null default 0 check (rate_dinner >= 0),
  monthly_rate      numeric(10,2) not null default 0 check (monthly_rate >= 0),
  rebate_min_days   smallint not null default 3 check (rebate_min_days between 1 and 31),
  guest_rate        numeric(8,2) not null default 0 check (guest_rate >= 0),
  skip_cutoff_hours smallint not null default 6 check (skip_cutoff_hours between 0 and 72),
  fee_due_days      smallint not null default 15 check (fee_due_days between 0 and 90),
  meals             smallint not null default 15 check (meals between 1 and 15),
  updated_at        timestamptz not null default now()
);
create index if not exists idx_fk_mess_setting_hostel on public.mess_setting (hostel_id) where hostel_id is not null;
create index if not exists idx_mess_setting_school on public.mess_setting (school_id);

create table if not exists public.mess_menu (
  id        bigint generated always as identity primary key,
  school_id bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  mess_id   bigint not null references public.ops_unit(id) on delete cascade,
  on_date   date not null,
  meal      text not null check (meal in ('breakfast', 'lunch', 'snacks', 'dinner')),
  items     text[] not null check (cardinality(items) between 1 and 20),
  veg       boolean not null default true,
  note      text check (note is null or char_length(note) <= 200),
  updated_by bigint references public.staff(id) on delete set null,
  unique (mess_id, on_date, meal)
);
create index if not exists idx_mess_menu_school on public.mess_menu (school_id, on_date);
create index if not exists idx_fk_mess_menu_by on public.mess_menu (updated_by) where updated_by is not null;

create table if not exists public.mess_plan (
  id         bigint generated always as identity primary key,
  school_id  bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  mess_id    bigint not null references public.ops_unit(id) on delete restrict,
  student_id bigint not null references public.student(id) on delete cascade,
  from_date  date not null,
  to_date    date,
  meals      smallint not null default 15 check (meals between 1 and 15),
  created_by bigint references public.staff(id) on delete set null,
  created_at timestamptz not null default now(),
  check (to_date is null or to_date >= from_date)
);
create unique index if not exists uq_mess_plan_open on public.mess_plan (student_id) where to_date is null;
create index if not exists idx_mess_plan_mess on public.mess_plan (school_id, mess_id, from_date);
create index if not exists idx_mess_plan_student on public.mess_plan (student_id, from_date);
create index if not exists idx_fk_mess_plan_by on public.mess_plan (created_by) where created_by is not null;

create table if not exists public.mess_meal_log (
  id         bigint generated always as identity primary key,
  school_id  bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  mess_id    bigint not null references public.ops_unit(id) on delete restrict,
  student_id bigint not null references public.student(id) on delete cascade,
  on_date    date not null,
  meal       text not null check (meal in ('breakfast', 'lunch', 'snacks', 'dinner')),
  status     text not null check (status in ('present', 'skipped')),
  source     text not null check (source in ('scan', 'manual', 'self')),
  at         timestamptz not null default now(),
  by_staff   bigint references public.staff(id) on delete set null,
  unique (student_id, on_date, meal)
);
create index if not exists idx_mess_meal_log_mess on public.mess_meal_log (school_id, mess_id, on_date, meal);
create index if not exists idx_fk_mess_meal_log_by on public.mess_meal_log (by_staff) where by_staff is not null;

create table if not exists public.mess_guest (
  id              bigint generated always as identity primary key,
  school_id       bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  mess_id         bigint not null references public.ops_unit(id) on delete restrict,
  on_date         date not null,
  meal            text not null check (meal in ('breakfast', 'lunch', 'snacks', 'dinner')),
  guest_name      text not null check (char_length(guest_name) between 2 and 80),
  guests          smallint not null default 1 check (guests between 1 and 50),
  rate            numeric(8,2) not null default 0 check (rate >= 0),
  bill_student_id bigint references public.student(id) on delete set null,
  paid_cash       boolean not null default false,
  note            text check (note is null or char_length(note) <= 200),
  by_staff        bigint references public.staff(id) on delete set null,
  at              timestamptz not null default now(),
  check (not (paid_cash and bill_student_id is not null))
);
create index if not exists idx_mess_guest_mess on public.mess_guest (school_id, mess_id, on_date);
create index if not exists idx_fk_mess_guest_student on public.mess_guest (bill_student_id) where bill_student_id is not null;
create index if not exists idx_fk_mess_guest_by on public.mess_guest (by_staff) where by_staff is not null;

create table if not exists public.mess_sick_meal (
  id           bigint generated always as identity primary key,
  school_id    bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  mess_id      bigint not null references public.ops_unit(id) on delete restrict,
  student_id   bigint not null references public.student(id) on delete cascade,
  from_date    date not null,
  to_date      date not null,
  meals        smallint not null default 15 check (meals between 1 and 15),
  service      text not null default 'room_delivery' check (service in ('room_delivery', 'light_diet', 'both')),
  status       text not null default 'requested' check (status in ('requested', 'accepted', 'declined', 'cancelled', 'done')),
  requested_by uuid default auth.uid(),
  by_staff     bigint references public.staff(id) on delete set null,
  decided_by   bigint references public.staff(id) on delete set null,
  created_at   timestamptz not null default now(),
  check (to_date >= from_date and to_date - from_date <= 14)
);
create index if not exists idx_mess_sick_mess on public.mess_sick_meal (school_id, mess_id, status, from_date);
create index if not exists idx_mess_sick_student on public.mess_sick_meal (student_id, from_date);
create index if not exists idx_fk_mess_sick_by on public.mess_sick_meal (by_staff) where by_staff is not null;
create index if not exists idx_fk_mess_sick_decided on public.mess_sick_meal (decided_by) where decided_by is not null;

create table if not exists public.mess_bill (
  id             bigint generated always as identity primary key,
  school_id      bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  mess_id        bigint not null references public.ops_unit(id) on delete restrict,
  student_id     bigint not null references public.student(id) on delete cascade,
  month          date not null check (extract(day from month) = 1),
  meals          int not null default 0,
  rebate_days    int not null default 0,
  guest_amount   numeric(12,2) not null default 0,
  amount         numeric(12,2) not null check (amount >= 0),
  detail         jsonb not null default '{}',
  status         text not null default 'draft' check (status in ('draft', 'posted', 'cancelled')),
  fee_invoice_id bigint references public.fee_invoice(id) on delete set null,
  posted_at      timestamptz,
  posted_by      bigint references public.staff(id) on delete set null,
  cancel_reason  text check (cancel_reason is null or char_length(cancel_reason) <= 200),
  created_at     timestamptz not null default now(),
  unique (mess_id, student_id, month)
);
create index if not exists idx_mess_bill_month on public.mess_bill (school_id, mess_id, month, status);
create index if not exists idx_mess_bill_student on public.mess_bill (student_id, month);
create index if not exists idx_fk_mess_bill_invoice on public.mess_bill (fee_invoice_id) where fee_invoice_id is not null;
create index if not exists idx_fk_mess_bill_posted_by on public.mess_bill (posted_by) where posted_by is not null;

create table if not exists public.mess_stock_issue (
  id        bigint generated always as identity primary key,
  school_id bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  mess_id   bigint not null references public.ops_unit(id) on delete restrict,
  item_id   bigint not null references public.inventory_item(id) on delete restrict,
  qty       numeric(10,2) not null check (qty > 0),
  on_date   date not null default (now() at time zone 'Asia/Kolkata')::date,
  note      text check (note is null or char_length(note) <= 200),
  move_id   bigint references public.inventory_move(id) on delete set null,
  by_staff  bigint references public.staff(id) on delete set null,
  at        timestamptz not null default now()
);
create index if not exists idx_mess_stock_issue_mess on public.mess_stock_issue (school_id, mess_id, on_date desc);
create index if not exists idx_fk_mess_stock_issue_item on public.mess_stock_issue (item_id);
create index if not exists idx_fk_mess_stock_issue_move on public.mess_stock_issue (move_id) where move_id is not null;
create index if not exists idx_fk_mess_stock_issue_by on public.mess_stock_issue (by_staff) where by_staff is not null;

do $$ declare t text; begin
  foreach t in array array['mess_setting', 'mess_menu', 'mess_plan', 'mess_meal_log', 'mess_guest', 'mess_sick_meal', 'mess_bill', 'mess_stock_issue'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists tenant_isolation on public.%I', t);
    execute format('create policy tenant_isolation on public.%I as restrictive for all to authenticated using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()))', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    perform app.ops_audit_attach(('public.' || t)::regclass);
  end loop;
end $$;
drop policy if exists ms_read on public.mess_setting;
create policy ms_read on public.mess_setting for select to authenticated using (unit_id = any ((select app.my_ops_unit_ids('viewer'))::bigint[]));
-- the menu is for everyone at the campus (students, families, teachers, staff)
drop policy if exists mm_read on public.mess_menu;
create policy mm_read on public.mess_menu for select to authenticated using (true);
drop policy if exists mp_read on public.mess_plan;
create policy mp_read on public.mess_plan for select to authenticated using (mess_id = any ((select app.my_ops_unit_ids('viewer'))::bigint[]) or app.owns_student(student_id));
drop policy if exists mml_read on public.mess_meal_log;
create policy mml_read on public.mess_meal_log for select to authenticated using (mess_id = any ((select app.my_ops_unit_ids('viewer'))::bigint[]) or app.owns_student(student_id));
drop policy if exists mg_read on public.mess_guest;
create policy mg_read on public.mess_guest for select to authenticated using (mess_id = any ((select app.my_ops_unit_ids('viewer'))::bigint[]));
drop policy if exists msm_read on public.mess_sick_meal;
create policy msm_read on public.mess_sick_meal for select to authenticated using (mess_id = any ((select app.my_ops_unit_ids('viewer'))::bigint[]) or app.owns_student(student_id) or app.opsb_sees_student(student_id, 'viewer'));
drop policy if exists mb_read on public.mess_bill;
create policy mb_read on public.mess_bill for select to authenticated using (mess_id = any ((select app.my_ops_unit_ids('viewer'))::bigint[]) or app.owns_student(student_id) or (select app.is_finance()));
drop policy if exists msi_read on public.mess_stock_issue;
create policy msi_read on public.mess_stock_issue for select to authenticated using (mess_id = any ((select app.my_ops_unit_ids('viewer'))::bigint[]));

-- ------------------------------------------------------------------ helpers
create or replace function app.opsb_meal_bit(p_meal text) returns smallint
language sql immutable set search_path = '' as $$
  select (case p_meal when 'breakfast' then 1 when 'lunch' then 2 when 'snacks' then 4 when 'dinner' then 8 end)::smallint $$;
-- when a meal is served (India time)
create or replace function app.opsb_meal_at(p_day date, p_meal text) returns timestamptz
language sql immutable set search_path = '' as $$
  select (p_day + (case p_meal when 'breakfast' then time '08:00' when 'lunch' then time '13:00' when 'snacks' then time '17:00' else time '20:30' end)) at time zone 'Asia/Kolkata' $$;
-- away on a hostel pass at a moment: p_planned also counts approved passes not yet used (for head counts ahead)
create or replace function app.opsb_away(p_student bigint, p_at timestamptz, p_planned boolean default false) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.hostel_pass hp where hp.student_id = p_student and (
      (hp.left_at is not null and hp.left_at <= p_at and coalesce(hp.returned_at, case when hp.status = 'out' then greatest(hp.back_by, now()) else hp.back_by end) >= p_at)
      or (p_planned and hp.status = 'approved' and p_at between hp.out_at and hp.back_by)));
$$;
create or replace function app.opsb_is_mess(p_mess bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.ops_unit u where u.id = p_mess and u.kind = 'mess' and u.school_id = public.current_school_id());
$$;
-- the mess staff of a student's current mess may read the student's diet
create or replace function app.opsb_mess_sees_student(p_student bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.mess_plan p where p.student_id = p_student and (p.to_date is null or p.to_date >= app.opsb_today() - 31)
                   and app.ops_in_unit(p.mess_id, 'viewer'));
$$;
create or replace function app.opsb_mess_name(p_mess bigint) returns text
language sql stable security definer set search_path = '' as $$ select name from public.ops_unit where id = p_mess $$;
revoke all on function app.opsb_meal_bit(text), app.opsb_meal_at(date, text), app.opsb_away(bigint, timestamptz, boolean), app.opsb_is_mess(bigint),
  app.opsb_mess_sees_student(bigint), app.opsb_mess_name(bigint) from public, anon;
grant execute on function app.opsb_mess_sees_student(bigint) to authenticated;
drop policy if exists hmp_mess_read on public.hostel_mess_preference;
create policy hmp_mess_read on public.hostel_mess_preference for select to authenticated using (app.opsb_mess_sees_student(student_id));

-- ------------------------------------------------------------------ messes and settings
create or replace function public.ops_mess_list()
returns table (unit_id bigint, name text, hostel_id bigint, hostel_name text, billing text, capacity int, members int, my_level text, has_settings boolean)
language sql stable security definer set search_path = '' as $$
  select u.id, u.name, s.hostel_id, h.name, coalesce(s.billing, 'per_meal'), s.capacity,
    (select count(*)::int from public.mess_plan p where p.mess_id = u.id and p.from_date <= app.opsb_today() and (p.to_date is null or p.to_date >= app.opsb_today())),
    case when app.ops_in_unit(u.id, 'head') then 'head' when app.ops_in_unit(u.id, 'staff') then 'staff' else 'viewer' end, s.unit_id is not null
  from public.ops_unit u left join public.mess_setting s on s.unit_id = u.id left join public.hostel h on h.id = s.hostel_id
  where u.kind = 'mess' and u.active and u.school_id = public.current_school_id() and app.ops_in_unit(u.id, 'viewer') order by u.name;
$$;

create or replace function public.ops_mess_settings(p_mess bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when app.opsb_is_mess(p_mess) and app.ops_in_unit(p_mess, 'viewer') then
    coalesce((select to_jsonb(s) from public.mess_setting s where s.unit_id = p_mess),
             jsonb_build_object('unit_id', p_mess, 'billing', 'per_meal', 'rate_breakfast', 0, 'rate_lunch', 0, 'rate_snacks', 0, 'rate_dinner', 0, 'monthly_rate', 0,
                                'rebate_min_days', 3, 'guest_rate', 0, 'skip_cutoff_hours', 6, 'fee_due_days', 15, 'meals', 15))
      || jsonb_build_object('name', app.opsb_mess_name(p_mess), 'is_head', app.ops_in_unit(p_mess, 'head'), 'is_staff', app.ops_in_unit(p_mess, 'staff')) end;
$$;

create or replace function public.ops_mess_save_settings(p_mess bigint, p_hostel bigint, p_capacity int, p_billing text, p_rates numeric[], p_monthly numeric,
  p_rebate_min_days int, p_guest_rate numeric, p_skip_cutoff int, p_due_days int, p_meals int) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.opsb_is_mess(p_mess) then raise exception 'Unknown mess'; end if;
  if not app.ops_in_unit(p_mess, 'head') then raise exception 'Only the mess head (or the office) can change mess settings'; end if;
  if p_billing not in ('per_meal', 'flat') then raise exception 'Choose per meal or a monthly rate'; end if;
  if p_rates is null or cardinality(p_rates) <> 4 or exists (select 1 from unnest(p_rates) r where r is null or r < 0 or r > 10000) then raise exception 'Give the four meal rates (0 if not charged)'; end if;
  if p_hostel is not null and not exists (select 1 from public.hostel where id = p_hostel and school_id = public.current_school_id()) then raise exception 'Unknown hostel'; end if;
  if coalesce(p_meals, 0) not between 1 and 15 then raise exception 'Choose the meals this mess serves'; end if;
  insert into public.mess_setting (unit_id, school_id, hostel_id, capacity, billing, rate_breakfast, rate_lunch, rate_snacks, rate_dinner, monthly_rate,
                                   rebate_min_days, guest_rate, skip_cutoff_hours, fee_due_days, meals, updated_at)
  values (p_mess, public.current_school_id(), p_hostel, p_capacity, p_billing, p_rates[1], p_rates[2], p_rates[3], p_rates[4], greatest(coalesce(p_monthly, 0), 0),
          coalesce(p_rebate_min_days, 3), greatest(coalesce(p_guest_rate, 0), 0), coalesce(p_skip_cutoff, 6), coalesce(p_due_days, 15), p_meals, now())
  on conflict (unit_id) do update set hostel_id = excluded.hostel_id, capacity = excluded.capacity, billing = excluded.billing,
    rate_breakfast = excluded.rate_breakfast, rate_lunch = excluded.rate_lunch, rate_snacks = excluded.rate_snacks, rate_dinner = excluded.rate_dinner,
    monthly_rate = excluded.monthly_rate, rebate_min_days = excluded.rebate_min_days, guest_rate = excluded.guest_rate,
    skip_cutoff_hours = excluded.skip_cutoff_hours, fee_due_days = excluded.fee_due_days, meals = excluded.meals, updated_at = now();
  perform app.ops_audit_write('mess', p_mess, 'mess_settings', 'mess_setting', p_mess::text, app.opsb_mess_name(p_mess),
    jsonb_build_object('billing', p_billing, 'rates', p_rates, 'monthly', p_monthly));
end $$;

-- ------------------------------------------------------------------ menus
-- a week of menus (7 days from p_from); anyone at the campus may read a mess menu
create or replace function public.mess_week_menu(p_mess bigint, p_from date)
returns table (on_date date, meal text, items text[], veg boolean, note text)
language sql stable security definer set search_path = '' as $$
  select m.on_date, m.meal, m.items, m.veg, m.note from public.mess_menu m
   where m.mess_id = p_mess and m.school_id = public.current_school_id() and m.on_date between p_from and p_from + 6
   order by m.on_date, app.opsb_meal_bit(m.meal);
$$;

-- save one meal of one day; items are separated by commas or new lines; nothing given removes the entry
create or replace function public.ops_mess_menu_save(p_mess bigint, p_day date, p_meal text, p_items text, p_veg boolean default true, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_items text[];
begin
  if not app.opsb_is_mess(p_mess) or not app.ops_in_unit(p_mess, 'staff') then raise exception 'Only the mess staff can change the menu'; end if;
  if app.opsb_meal_bit(p_meal) is null then raise exception 'Unknown meal'; end if;
  if p_day < app.opsb_today() - 7 or p_day > app.opsb_today() + 120 then raise exception 'Menus are for the last week up to four months ahead'; end if;
  select coalesce(array_agg(left(x, 60) order by o), '{}') into v_items
    from (select trim(x) x, o from unnest(regexp_split_to_array(coalesce(p_items, ''), '\s*[,\n]\s*')) with ordinality t(x, o)) y where x <> '';
  if cardinality(v_items) = 0 then delete from public.mess_menu where mess_id = p_mess and on_date = p_day and meal = p_meal; return; end if;
  if cardinality(v_items) > 20 then raise exception 'Up to 20 items in a meal'; end if;
  insert into public.mess_menu (school_id, mess_id, on_date, meal, items, veg, note, updated_by)
  values (public.current_school_id(), p_mess, p_day, p_meal, v_items, coalesce(p_veg, true), left(nullif(trim(p_note), ''), 200), app.my_staff_id())
  on conflict (mess_id, on_date, meal) do update set items = excluded.items, veg = excluded.veg, note = excluded.note, updated_by = excluded.updated_by;
end $$;

-- copy one week's menu onto another (only empty slots unless p_overwrite)
create or replace function public.ops_mess_menu_copy_week(p_mess bigint, p_from_week date, p_to_week date, p_overwrite boolean default false) returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if not app.opsb_is_mess(p_mess) or not app.ops_in_unit(p_mess, 'staff') then raise exception 'Only the mess staff can change the menu'; end if;
  if p_to_week < app.opsb_today() - 7 or p_to_week > app.opsb_today() + 120 then raise exception 'Menus are for the last week up to four months ahead'; end if;
  if p_from_week = p_to_week then raise exception 'Choose another week'; end if;
  if p_overwrite then
    delete from public.mess_menu where mess_id = p_mess and on_date between p_to_week and p_to_week + 6;
  end if;
  insert into public.mess_menu (school_id, mess_id, on_date, meal, items, veg, note, updated_by)
  select m.school_id, m.mess_id, m.on_date + (p_to_week - p_from_week), m.meal, m.items, m.veg, m.note, app.my_staff_id()
    from public.mess_menu m where m.mess_id = p_mess and m.on_date between p_from_week and p_from_week + 6
  on conflict (mess_id, on_date, meal) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

-- ------------------------------------------------------------------ members (meal plans) and diet
create or replace function public.ops_mess_find_students(p_q text)
returns table (student_id bigint, name text, admission_no text, class_label text, hostel text, mess text)
language plpgsql stable security definer set search_path = '' as $$
declare v_q text := trim(coalesce(p_q, ''));
begin
  if char_length(v_q) < 2 then return; end if;
  if not exists (select 1 from public.ops_unit u where u.school_id = public.current_school_id() and u.kind = 'mess' and app.ops_in_unit(u.id, 'staff')) then
    raise exception 'Only mess staff can search students here';
  end if;
  return query
  select s.id, s.full_name, s.admission_no, app.opsb_class_label(s.id),
         (select h.name from public.hostel_room r join public.hostel h on h.id = r.hostel_id where r.id = app.opsb_student_room(s.id)),
         (select u.name from public.mess_plan p join public.ops_unit u on u.id = p.mess_id where p.student_id = s.id and p.to_date is null limit 1)
    from public.student s
   where s.school_id = public.current_school_id() and s.status = 'active'
     and (s.full_name ilike '%' || replace(replace(v_q, '%', ''), '_', '') || '%' or lower(s.admission_no) = lower(v_q) or lower(s.university_reg_no) = lower(v_q))
   order by s.full_name limit 25;
end $$;

create or replace function public.ops_mess_members(p_mess bigint, p_all boolean default false)
returns table (plan_id bigint, student_id bigint, name text, admission_no text, room text, from_date date, to_date date, meals smallint, diet text, avoid text[])
language sql stable security definer set search_path = '' as $$
  select p.id, s.id, s.full_name, s.admission_no,
         (select h.name || ' ' || r.name from public.hostel_room r join public.hostel h on h.id = r.hostel_id where r.id = app.opsb_student_room(s.id)),
         p.from_date, p.to_date, p.meals, coalesce(pr.diet, 'veg'), coalesce(pr.avoid, '{}')
  from public.mess_plan p join public.student s on s.id = p.student_id left join public.hostel_mess_preference pr on pr.student_id = s.id
  where p.mess_id = p_mess and p.school_id = public.current_school_id() and app.ops_in_unit(p_mess, 'viewer')
    and (p_all or p.to_date is null or p.to_date >= app.opsb_today())
  order by s.full_name limit 3000;
$$;

-- put students on this mess's plan from a day (set-based); students already on an open plan elsewhere are skipped
create or replace function public.ops_mess_enrol(p_mess bigint, p_students bigint[], p_from date, p_meals int default 15) returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if not app.opsb_is_mess(p_mess) or not app.ops_in_unit(p_mess, 'staff') then raise exception 'Only the mess staff can enrol students'; end if;
  if coalesce(p_meals, 0) not between 1 and 15 then raise exception 'Choose the meals'; end if;
  if p_from is null or p_from < app.opsb_today() - 31 or p_from > app.opsb_today() + 120 then raise exception 'The start date is within a month back and four months ahead'; end if;
  insert into public.mess_plan (school_id, mess_id, student_id, from_date, meals, created_by)
  select public.current_school_id(), p_mess, s.id, p_from, p_meals, app.my_staff_id()
    from public.student s where s.id = any(coalesce(p_students, '{}')) and s.school_id = public.current_school_id() and s.status = 'active'
     and not exists (select 1 from public.mess_plan p where p.student_id = s.id and (p.to_date is null or p.to_date >= p_from))
  on conflict do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

-- every resident of a hostel (today) who has no plan yet
create or replace function public.ops_mess_enrol_hostel(p_mess bigint, p_hostel bigint, p_from date, p_meals int default 15) returns int
language plpgsql security definer set search_path = '' as $$
declare v_ids bigint[];
begin
  if not exists (select 1 from public.hostel where id = p_hostel and school_id = public.current_school_id()) then raise exception 'Unknown hostel'; end if;
  select coalesce(array_agg(a.student_id), '{}') into v_ids from public.hostel_allocation a join public.hostel_room r on r.id = a.room_id
   where r.hostel_id = p_hostel and a.from_date <= app.opsb_today() and (a.to_date is null or a.to_date >= app.opsb_today());
  return public.ops_mess_enrol(p_mess, v_ids, p_from, p_meals);
end $$;

-- end a plan (last day p_to); a plan that has not started yet is removed
create or replace function public.ops_mess_end_plan(p_plan bigint, p_to date) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.mess_plan;
begin
  select * into p from public.mess_plan where id = p_plan and school_id = public.current_school_id() for update;
  if p.id is null then raise exception 'Unknown plan'; end if;
  if not app.ops_in_unit(p.mess_id, 'staff') then raise exception 'Only the mess staff can change plans'; end if;
  if p_to is null then raise exception 'Give the last day'; end if;
  if p_to < p.from_date then
    if exists (select 1 from public.mess_bill b where b.student_id = p.student_id and b.mess_id = p.mess_id and b.month >= date_trunc('month', p.from_date)::date and b.status = 'posted') then
      raise exception 'A posted bill covers this plan; end it on a later day';
    end if;
    delete from public.mess_plan where id = p.id; return;
  end if;
  if exists (select 1 from public.mess_bill b where b.student_id = p.student_id and b.mess_id = p.mess_id and b.status = 'posted' and b.month > p_to) then
    raise exception 'A later month is already billed';
  end if;
  update public.mess_plan set to_date = p_to where id = p.id;
end $$;

-- change the meals from a day: the old plan ends the day before, a new one starts
create or replace function public.ops_mess_change_plan(p_plan bigint, p_meals int, p_from date) returns bigint
language plpgsql security definer set search_path = '' as $$
declare p public.mess_plan; v_id bigint;
begin
  select * into p from public.mess_plan where id = p_plan and school_id = public.current_school_id() and to_date is null for update;
  if p.id is null then raise exception 'Unknown or ended plan'; end if;
  if not app.ops_in_unit(p.mess_id, 'staff') then raise exception 'Only the mess staff can change plans'; end if;
  if coalesce(p_meals, 0) not between 1 and 15 then raise exception 'Choose the meals'; end if;
  if p_from is null or p_from < app.opsb_today() - 7 or p_from > app.opsb_today() + 120 then raise exception 'The change starts within a week back and four months ahead'; end if;
  if p_from <= p.from_date then update public.mess_plan set meals = p_meals where id = p.id; return p.id; end if;
  update public.mess_plan set to_date = p_from - 1 where id = p.id;
  insert into public.mess_plan (school_id, mess_id, student_id, from_date, meals, created_by) values (p.school_id, p.mess_id, p.student_id, p_from, p_meals, app.my_staff_id()) returning id into v_id;
  return v_id;
end $$;

-- coarse diet: the student or family, hostel staff of the student, or mess staff of the student's mess
create or replace function public.set_mess_preference(p_student bigint, p_diet text, p_avoid text[] default '{}') returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.student where id = p_student and school_id = public.current_school_id()) then raise exception 'Unknown student'; end if;
  if not (app.owns_student(p_student) or app.opsb_sees_student(p_student, 'staff')
          or exists (select 1 from public.mess_plan p where p.student_id = p_student and (p.to_date is null or p.to_date >= app.opsb_today()) and app.ops_in_unit(p.mess_id, 'staff'))) then
    raise exception 'Not allowed';
  end if;
  if p_diet not in ('veg', 'non_veg', 'eggetarian', 'jain', 'vegan') then raise exception 'Choose the diet'; end if;
  if not (coalesce(p_avoid, '{}') <@ array['egg', 'dairy', 'nuts', 'gluten', 'onion_garlic', 'seafood', 'mushroom']::text[]) then raise exception 'Choose foods to avoid from the list'; end if;
  insert into public.hostel_mess_preference (student_id, school_id, diet, avoid, updated_by, updated_at)
  values (p_student, public.current_school_id(), p_diet, coalesce((select array_agg(distinct a) from unnest(p_avoid) a), '{}'), auth.uid(), now())
  on conflict (student_id) do update set diet = excluded.diet, avoid = excluded.avoid, updated_by = excluded.updated_by, updated_at = now();
end $$;

-- ------------------------------------------------------------------ meals: the sheet, ticking, scanning, guests, counts
-- who is expected at a meal: on the plan for it, not away on a pass, with diet and whether skipped / served / sick
create or replace function public.ops_mess_meal_sheet(p_mess bigint, p_day date, p_meal text)
returns table (student_id bigint, name text, admission_no text, room text, diet text, avoid text[], status text, away boolean, sick text)
language sql stable security definer set search_path = '' as $$
  select s.id, s.full_name, s.admission_no,
         (select h.name || ' ' || r.name from public.hostel_room r join public.hostel h on h.id = r.hostel_id where r.id = app.opsb_student_room(s.id)),
         coalesce(pr.diet, 'veg'), coalesce(pr.avoid, '{}'), l.status,
         app.opsb_away(s.id, app.opsb_meal_at(p_day, p_meal), true),
         (select sm.service from public.mess_sick_meal sm where sm.student_id = s.id and sm.mess_id = p_mess and sm.status = 'accepted'
             and p_day between sm.from_date and sm.to_date and sm.meals & app.opsb_meal_bit(p_meal) > 0 limit 1)
  from public.mess_plan p join public.student s on s.id = p.student_id
  left join public.hostel_mess_preference pr on pr.student_id = s.id
  left join public.mess_meal_log l on l.student_id = s.id and l.on_date = p_day and l.meal = p_meal
  where p.mess_id = p_mess and p.school_id = public.current_school_id() and p.from_date <= p_day and (p.to_date is null or p.to_date >= p_day)
    and p.meals & app.opsb_meal_bit(p_meal) > 0 and app.ops_in_unit(p_mess, 'viewer')
  order by s.full_name;
$$;

-- tick list: the ones in p_present are served; those on the sheet ticked earlier by hand and now unticked are cleared
create or replace function public.ops_mess_mark(p_mess bigint, p_day date, p_meal text, p_present bigint[]) returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if not app.opsb_is_mess(p_mess) or not app.ops_in_unit(p_mess, 'staff') then raise exception 'Only the mess staff can mark meals'; end if;
  if app.opsb_meal_bit(p_meal) is null then raise exception 'Unknown meal'; end if;
  if p_day > app.opsb_today() or p_day < app.opsb_today() - 3 then raise exception 'Meals are marked for today or the last three days'; end if;
  if exists (select 1 from public.mess_bill b where b.mess_id = p_mess and b.month = date_trunc('month', p_day)::date and b.status = 'posted') then raise exception 'This month is already billed'; end if;
  delete from public.mess_meal_log l where l.mess_id = p_mess and l.on_date = p_day and l.meal = p_meal and l.status = 'present' and l.source = 'manual'
     and not (l.student_id = any(coalesce(p_present, '{}')));
  insert into public.mess_meal_log (school_id, mess_id, student_id, on_date, meal, status, source, by_staff)
  select public.current_school_id(), p_mess, s.id, p_day, p_meal, 'present', 'manual', app.my_staff_id()
    from public.student s where s.id = any(coalesce(p_present, '{}')) and s.school_id = public.current_school_id()
  on conflict (student_id, on_date, meal) do update set status = 'present', mess_id = excluded.mess_id, by_staff = excluded.by_staff, at = now()
    where public.mess_meal_log.status <> 'present';
  get diagnostics n = row_count;
  return n;
end $$;

-- scan an ID card (or type the admission number) at the counter
create or replace function public.ops_mess_scan(p_mess bigint, p_meal text, p_code text)
returns table (ok boolean, message text, student_name text, diet text, avoid text[], sick text)
language plpgsql security definer set search_path = '' as $$
declare v_stu bigint; v_day date := app.opsb_today(); v_name text; v_diet text; v_avoid text[]; v_prev text; v_plan boolean; v_sick text;
begin
  if not app.opsb_is_mess(p_mess) or not app.ops_in_unit(p_mess, 'staff') then raise exception 'Only the mess staff can mark meals'; end if;
  if app.opsb_meal_bit(p_meal) is null then raise exception 'Unknown meal'; end if;
  v_stu := app.opsb_resolve_student(p_code);
  if v_stu is null then return query select false, 'No student found for that card or number', null::text, null::text, null::text[], null::text; return; end if;
  select s.full_name, coalesce(pr.diet, 'veg'), coalesce(pr.avoid, '{}') into v_name, v_diet, v_avoid
    from public.student s left join public.hostel_mess_preference pr on pr.student_id = s.id where s.id = v_stu;
  select exists (select 1 from public.mess_plan p where p.student_id = v_stu and p.mess_id = p_mess and p.from_date <= v_day and (p.to_date is null or p.to_date >= v_day)
                   and p.meals & app.opsb_meal_bit(p_meal) > 0) into v_plan;
  select sm.service into v_sick from public.mess_sick_meal sm where sm.student_id = v_stu and sm.mess_id = p_mess and sm.status = 'accepted'
     and v_day between sm.from_date and sm.to_date and sm.meals & app.opsb_meal_bit(p_meal) > 0 limit 1;
  select l.status into v_prev from public.mess_meal_log l where l.student_id = v_stu and l.on_date = v_day and l.meal = p_meal;
  if v_prev = 'present' then return query select false, 'Already served this meal', v_name, v_diet, v_avoid, v_sick; return; end if;
  insert into public.mess_meal_log (school_id, mess_id, student_id, on_date, meal, status, source, by_staff)
  values (public.current_school_id(), p_mess, v_stu, v_day, p_meal, 'present', 'scan', app.my_staff_id())
  on conflict (student_id, on_date, meal) do update set status = 'present', source = 'scan', mess_id = excluded.mess_id, by_staff = excluded.by_staff, at = now();
  return query select true, case when not v_plan then 'Served: not on this mess''s plan for this meal (charged as a casual meal)'
                                 when v_prev = 'skipped' then 'Served (had skipped this meal)' else 'Served' end, v_name, v_diet, v_avoid, v_sick;
end $$;

create or replace function public.ops_mess_guest_add(p_mess bigint, p_day date, p_meal text, p_name text, p_guests int default 1, p_bill_student bigint default null,
  p_paid_cash boolean default false, p_note text default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint; v_rate numeric;
begin
  if not app.opsb_is_mess(p_mess) or not app.ops_in_unit(p_mess, 'staff') then raise exception 'Only the mess staff can write guests'; end if;
  if app.opsb_meal_bit(p_meal) is null then raise exception 'Unknown meal'; end if;
  if p_day > app.opsb_today() + 7 or p_day < app.opsb_today() - 3 then raise exception 'Guests are written for the last three days up to a week ahead'; end if;
  if p_bill_student is not null and not exists (select 1 from public.student where id = p_bill_student and school_id = public.current_school_id()) then raise exception 'Unknown student'; end if;
  if coalesce(p_paid_cash, false) and p_bill_student is not null then raise exception 'Either paid in cash or billed to a student'; end if;
  select coalesce(guest_rate, 0) into v_rate from public.mess_setting where unit_id = p_mess;
  insert into public.mess_guest (school_id, mess_id, on_date, meal, guest_name, guests, rate, bill_student_id, paid_cash, note, by_staff)
  values (public.current_school_id(), p_mess, p_day, p_meal, left(trim(p_name), 80), greatest(least(coalesce(p_guests, 1), 50), 1), coalesce(v_rate, 0), p_bill_student,
          coalesce(p_paid_cash, false), left(nullif(trim(p_note), ''), 200), app.my_staff_id())
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.ops_mess_guest_remove(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare g public.mess_guest;
begin
  select * into g from public.mess_guest where id = p_id and school_id = public.current_school_id();
  if g.id is null or not app.ops_in_unit(g.mess_id, 'staff') then raise exception 'Unknown guest entry'; end if;
  if exists (select 1 from public.mess_bill b where b.mess_id = g.mess_id and b.month = date_trunc('month', g.on_date)::date and b.status = 'posted') then raise exception 'This month is already billed'; end if;
  delete from public.mess_guest where id = g.id;
end $$;

create or replace function public.ops_mess_guests(p_mess bigint, p_day date)
returns table (id bigint, meal text, guest_name text, guests smallint, rate numeric, bill_student text, paid_cash boolean, note text)
language sql stable security definer set search_path = '' as $$
  select g.id, g.meal, g.guest_name, g.guests, g.rate, s.full_name, g.paid_cash, g.note from public.mess_guest g left join public.student s on s.id = g.bill_student_id
   where g.mess_id = p_mess and g.on_date = p_day and g.school_id = public.current_school_id() and app.ops_in_unit(p_mess, 'viewer')
   order by app.opsb_meal_bit(g.meal), g.at;
$$;

-- head count for a day: by meal and diet (planned, away on a pass, skipped, expected, served, sick), plus guests
create or replace function public.mess_counts(p_mess bigint, p_day date)
returns table (meal text, diet text, planned int, away int, skipped int, expected int, served int, sick int, guests int)
language sql stable security definer set search_path = '' as $$
  with m(meal, bit) as (values ('breakfast', 1), ('lunch', 2), ('snacks', 4), ('dinner', 8)),
  ok as (select app.opsb_is_mess(p_mess) and app.ops_in_unit(p_mess, 'viewer') v),
  base as (
    select m.meal, coalesce(pr.diet, 'veg') diet, p.student_id,
           app.opsb_away(p.student_id, app.opsb_meal_at(p_day, m.meal), true) away,
           l.status, exists (select 1 from public.mess_sick_meal sm where sm.student_id = p.student_id and sm.mess_id = p_mess and sm.status = 'accepted'
                              and p_day between sm.from_date and sm.to_date and sm.meals & m.bit > 0) sick
    from public.mess_plan p cross join m left join public.hostel_mess_preference pr on pr.student_id = p.student_id
    left join public.mess_meal_log l on l.student_id = p.student_id and l.on_date = p_day and l.meal = m.meal
    where (select v from ok) and p.mess_id = p_mess and p.from_date <= p_day and (p.to_date is null or p.to_date >= p_day) and p.meals & m.bit > 0
      and coalesce((select s.meals from public.mess_setting s where s.unit_id = p_mess), 15) & m.bit > 0),
  casual as (
    select l.meal, coalesce(pr.diet, 'veg') diet, count(*)::int n from public.mess_meal_log l left join public.hostel_mess_preference pr on pr.student_id = l.student_id
     where (select v from ok) and l.mess_id = p_mess and l.on_date = p_day and l.status = 'present'
       and not exists (select 1 from public.mess_plan p where p.student_id = l.student_id and p.mess_id = p_mess and p.from_date <= p_day and (p.to_date is null or p.to_date >= p_day)
                         and p.meals & app.opsb_meal_bit(l.meal) > 0)
     group by 1, 2),
  agg as (
    select b.meal, b.diet, count(*)::int planned, count(*) filter (where b.away and coalesce(b.status, '') <> 'present')::int away,
           count(*) filter (where b.status = 'skipped')::int skipped,
           count(*) filter (where not b.away and coalesce(b.status, '') <> 'skipped')::int expected,
           count(*) filter (where b.status = 'present')::int served, count(*) filter (where b.sick)::int sick
    from base b group by 1, 2)
  select m.meal, d.diet, coalesce(a.planned, 0), coalesce(a.away, 0), coalesce(a.skipped, 0), coalesce(a.expected, 0),
         coalesce(a.served, 0) + coalesce(c.n, 0), coalesce(a.sick, 0),
         case when d.diet = 'all' then (select coalesce(sum(g.guests), 0)::int from public.mess_guest g where (select v from ok) and g.mess_id = p_mess and g.on_date = p_day and g.meal = m.meal) else 0 end
  from m cross join (select distinct diet from agg union select distinct diet from casual union select 'all') d
  left join agg a on a.meal = m.meal and a.diet = d.diet left join casual c on c.meal = m.meal and c.diet = d.diet
  where (select v from ok) and (d.diet = 'all' or a.meal is not null or c.meal is not null)
  order by m.bit, d.diet = 'all', d.diet;
$$;

-- ------------------------------------------------------------------ students and families (CampusTwin side)
-- skip (or un-skip) a planned meal before the cut-off
create or replace function public.mess_skip_meal(p_student bigint, p_day date, p_meal text, p_skip boolean default true) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.mess_plan; v_cut int;
begin
  if not app.owns_student(p_student) then raise exception 'Not allowed'; end if;
  if app.opsb_meal_bit(p_meal) is null then raise exception 'Unknown meal'; end if;
  select * into p from public.mess_plan x where x.student_id = p_student and x.from_date <= p_day and (x.to_date is null or x.to_date >= p_day)
     and x.meals & app.opsb_meal_bit(p_meal) > 0 and x.school_id = public.current_school_id() limit 1;
  if p.id is null then raise exception 'Not on a mess plan for this meal'; end if;
  select coalesce(skip_cutoff_hours, 6) into v_cut from public.mess_setting where unit_id = p.mess_id;
  if now() > app.opsb_meal_at(p_day, p_meal) - make_interval(hours => coalesce(v_cut, 6)) then raise exception 'Too late to change this meal (% hours before)', coalesce(v_cut, 6); end if;
  if p_day > app.opsb_today() + 60 then raise exception 'Up to 60 days ahead'; end if;
  if p_skip then
    insert into public.mess_meal_log (school_id, mess_id, student_id, on_date, meal, status, source)
    values (p.school_id, p.mess_id, p_student, p_day, p_meal, 'skipped', 'self')
    on conflict (student_id, on_date, meal) do update set status = 'skipped', source = 'self', at = now() where public.mess_meal_log.status = 'skipped';
  else
    delete from public.mess_meal_log where student_id = p_student and on_date = p_day and meal = p_meal and status = 'skipped';
  end if;
end $$;

-- the student's mess: plan, diet, this month's meals and the bills
create or replace function public.my_mess(p_student bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when app.owns_student(p_student) then jsonb_build_object(
    'plan', (select jsonb_build_object('mess_id', p.mess_id, 'mess', u.name, 'from', p.from_date, 'to', p.to_date, 'meals', p.meals)
               from public.mess_plan p join public.ops_unit u on u.id = p.mess_id
              where p.student_id = p_student and p.from_date <= app.opsb_today() + 31 and (p.to_date is null or p.to_date >= app.opsb_today()) order by p.from_date limit 1),
    'diet', (select jsonb_build_object('diet', diet, 'avoid', avoid) from public.hostel_mess_preference where student_id = p_student),
    'month', (select jsonb_build_object('served', count(*) filter (where status = 'present'), 'skipped', count(*) filter (where status = 'skipped'))
                from public.mess_meal_log where student_id = p_student and on_date >= date_trunc('month', app.opsb_today())::date),
    'skips', (select coalesce(jsonb_agg(jsonb_build_object('day', on_date, 'meal', meal) order by on_date, app.opsb_meal_bit(meal)), '[]')
                from public.mess_meal_log where student_id = p_student and status = 'skipped' and on_date >= app.opsb_today()),
    'bills', (select coalesce(jsonb_agg(jsonb_build_object('month', b.month, 'mess', u.name, 'meals', b.meals, 'amount', b.amount, 'status', b.status, 'invoice_id', b.fee_invoice_id) order by b.month desc), '[]')
                from public.mess_bill b join public.ops_unit u on u.id = b.mess_id where b.student_id = p_student and b.status = 'posted')) end;
$$;

-- ------------------------------------------------------------------ sick-meal requests (no reason text, no health link)
create or replace function public.ops_mess_sick_request(p_student bigint, p_from date, p_to date, p_meals int default 15, p_service text default 'room_delivery') returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_mess bigint; v_id bigint; v_staff boolean;
begin
  select p.mess_id into v_mess from public.mess_plan p where p.student_id = p_student and p.school_id = public.current_school_id()
     and p.from_date <= p_to and (p.to_date is null or p.to_date >= p_from) order by p.from_date desc limit 1;
  if v_mess is null then raise exception 'This student is not on a mess plan for those days'; end if;
  v_staff := app.opsb_sees_student(p_student, 'staff') or app.ops_in_unit(v_mess, 'staff');
  if not (v_staff or app.owns_student(p_student)) then raise exception 'Not allowed'; end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 14 then raise exception 'Up to 15 days'; end if;
  if p_from < app.opsb_today() - 1 or p_from > app.opsb_today() + 14 then raise exception 'From yesterday up to two weeks ahead'; end if;
  if coalesce(p_meals, 0) not between 1 and 15 then raise exception 'Choose the meals'; end if;
  if p_service not in ('room_delivery', 'light_diet', 'both') then raise exception 'Choose room delivery, light diet or both'; end if;
  if exists (select 1 from public.mess_sick_meal where student_id = p_student and status in ('requested', 'accepted') and daterange(from_date, to_date, '[]') && daterange(p_from, p_to, '[]')) then
    raise exception 'A sick-meal request for those days already exists';
  end if;
  insert into public.mess_sick_meal (school_id, mess_id, student_id, from_date, to_date, meals, service, by_staff)
  values (public.current_school_id(), v_mess, p_student, p_from, p_to, p_meals, p_service, case when v_staff then app.my_staff_id() end) returning id into v_id;
  return v_id;
end $$;

create or replace function public.ops_mess_sick_list(p_mess bigint, p_open boolean default true)
returns table (id bigint, student_id bigint, name text, room text, from_date date, to_date date, meals smallint, service text, status text, by_family boolean, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select m.id, s.id, s.full_name, (select h.name || ' ' || r.name from public.hostel_room r join public.hostel h on h.id = r.hostel_id where r.id = app.opsb_student_room(s.id)),
         m.from_date, m.to_date, m.meals, m.service, m.status, m.by_staff is null, m.created_at
  from public.mess_sick_meal m join public.student s on s.id = m.student_id
  where m.mess_id = p_mess and m.school_id = public.current_school_id() and app.ops_in_unit(p_mess, 'viewer')
    and (not p_open or (m.status in ('requested', 'accepted') and m.to_date >= app.opsb_today()))
  order by (m.status = 'requested') desc, m.from_date limit 300;
$$;

-- accept / decline / done by the mess; cancel by the mess, the hostel staff or the family
create or replace function public.ops_mess_sick_step(p_id bigint, p_step text) returns void
language plpgsql security definer set search_path = '' as $$
declare m public.mess_sick_meal;
begin
  select * into m from public.mess_sick_meal where id = p_id and school_id = public.current_school_id() for update;
  if m.id is null then raise exception 'Unknown request'; end if;
  if p_step = 'cancel' then
    if not (app.ops_in_unit(m.mess_id, 'staff') or app.opsb_sees_student(m.student_id, 'staff') or app.owns_student(m.student_id)) then raise exception 'Not allowed'; end if;
    if m.status not in ('requested', 'accepted') then raise exception 'That step is not possible now'; end if;
    update public.mess_sick_meal set status = 'cancelled' where id = m.id; return;
  end if;
  if not app.ops_in_unit(m.mess_id, 'staff') then raise exception 'Only the mess staff can do this'; end if;
  if p_step = 'accept' and m.status = 'requested' then update public.mess_sick_meal set status = 'accepted', decided_by = app.my_staff_id() where id = m.id;
  elsif p_step = 'decline' and m.status = 'requested' then update public.mess_sick_meal set status = 'declined', decided_by = app.my_staff_id() where id = m.id;
  elsif p_step = 'done' and m.status = 'accepted' then update public.mess_sick_meal set status = 'done' where id = m.id;
  else raise exception 'That step is not possible now';
  end if;
  if p_step in ('accept', 'decline') and m.by_staff is null then
    perform public.notify_family(m.school_id, 'announcement', 'msick:' || m.id || ':' || p_step, m.student_id, jsonb_build_object('from', to_char(m.from_date, 'DD Mon'), 'to', to_char(m.to_date, 'DD Mon')),
      case when p_step = 'accept' then 'Sick meals arranged' else 'Sick-meal request declined' end,
      case when p_step = 'accept' then 'The mess will serve sick meals from {from} to {to}.' else 'The mess could not take the sick-meal request for {from} to {to}. Please speak to the warden.' end, '/dashboard/hostel');
  end if;
end $$;

-- ------------------------------------------------------------------ stock issued to the mess (from inventory)
create or replace function public.ops_mess_items() returns table (item_id bigint, name text, unit text, stock numeric, category text)
language sql stable security definer set search_path = '' as $$
  select i.id, i.name, i.unit, i.stock, i.category from public.inventory_item i
   where i.school_id = public.current_school_id()
     and exists (select 1 from public.ops_unit u where u.school_id = i.school_id and u.kind = 'mess' and app.ops_in_unit(u.id, 'staff'))
   order by i.category nulls last, i.name limit 2000;
$$;

create or replace function public.ops_mess_stock_issue(p_mess bigint, p_item bigint, p_qty numeric, p_note text default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_move bigint; v_id bigint;
begin
  if not app.opsb_is_mess(p_mess) or not app.ops_in_unit(p_mess, 'staff') then raise exception 'Only the mess staff can take stock for the mess'; end if;
  if p_qty is null or p_qty <= 0 or p_qty > 100000 then raise exception 'Give how many'; end if;
  if not exists (select 1 from public.inventory_item where id = p_item and school_id = public.current_school_id()) then raise exception 'Unknown item'; end if;
  insert into public.inventory_move (school_id, item_id, kind, qty, person, note, by_staff)
  values (public.current_school_id(), p_item, 'issued', round(p_qty, 2), left('Mess: ' || app.opsb_mess_name(p_mess), 80), left(nullif(trim(p_note), ''), 200), app.my_staff_id())
  returning id into v_move;
  insert into public.mess_stock_issue (school_id, mess_id, item_id, qty, note, move_id, by_staff)
  values (public.current_school_id(), p_mess, p_item, round(p_qty, 2), left(nullif(trim(p_note), ''), 200), v_move, app.my_staff_id()) returning id into v_id;
  return v_id;
end $$;

create or replace function public.ops_mess_stock(p_mess bigint, p_month date)
returns table (id bigint, on_date date, item text, unit text, qty numeric, note text, by_name text)
language sql stable security definer set search_path = '' as $$
  select x.id, x.on_date, i.name, i.unit, x.qty, x.note, st.full_name from public.mess_stock_issue x join public.inventory_item i on i.id = x.item_id
  left join public.staff st on st.id = x.by_staff
  where x.mess_id = p_mess and x.school_id = public.current_school_id() and app.ops_in_unit(p_mess, 'viewer')
    and x.on_date >= date_trunc('month', p_month)::date and x.on_date < (date_trunc('month', p_month) + interval '1 month')::date
  order by x.on_date desc, x.id desc limit 1000;
$$;

-- ------------------------------------------------------------------ monthly bills
-- (re)make the draft bills of a month; posted bills stay as they are
create or replace function public.mess_close_month(p_mess bigint, p_month date) returns int
language plpgsql security definer set search_path = '' as $$
declare v_from date := date_trunc('month', p_month)::date; v_to date; v_days int; s public.mess_setting; v_n int;
begin
  if not app.opsb_is_mess(p_mess) then raise exception 'Unknown mess'; end if;
  if not (app.ops_in_unit(p_mess, 'head') or coalesce(app.is_finance(), false)) then raise exception 'Only the mess head, the office or finance can close a month'; end if;
  if v_from > app.opsb_today() then raise exception 'That month has not started'; end if;
  select * into s from public.mess_setting where unit_id = p_mess;
  if s.unit_id is null then raise exception 'Set the mess rates first'; end if;
  v_to := (v_from + interval '1 month - 1 day')::date; v_days := v_to - v_from + 1;
  perform set_config('audit.quiet', 'on', true);
  delete from public.mess_bill where mess_id = p_mess and month = v_from and status in ('draft', 'cancelled');
  with m(meal, bit) as (values ('breakfast', 1), ('lunch', 2), ('snacks', 4), ('dinner', 8)),
  slots as (
    select p.student_id, d::date as day, m.meal, m.bit
      from public.mess_plan p cross join lateral generate_series(greatest(p.from_date, v_from), least(coalesce(p.to_date, v_to), v_to), interval '1 day') d cross join m
     where p.mess_id = p_mess and p.from_date <= v_to and coalesce(p.to_date, v_to) >= v_from and p.meals & m.bit > 0 and s.meals & m.bit > 0),
  marked as (
    select sl.*, l.status, app.opsb_away(sl.student_id, app.opsb_meal_at(sl.day, sl.meal), false) away from slots sl
      left join public.mess_meal_log l on l.student_id = sl.student_id and l.on_date = sl.day and l.meal = sl.meal),
  casual as (
    select l.student_id, l.meal, count(*) n from public.mess_meal_log l
     where l.mess_id = p_mess and l.status = 'present' and l.on_date between v_from and v_to
       and not exists (select 1 from slots sl where sl.student_id = l.student_id and sl.day = l.on_date and sl.meal = l.meal)
     group by 1, 2),
  per_meal as (
    select x.student_id, x.meal, count(*) filter (where x.status = 'present' or (coalesce(x.status, '') <> 'skipped' and not x.away)) n
      from marked x group by 1, 2
    union all select c.student_id, c.meal, c.n from casual c),
  meals as (
    select student_id, sum(n)::int total,
           sum(n * case meal when 'breakfast' then s.rate_breakfast when 'lunch' then s.rate_lunch when 'snacks' then s.rate_snacks else s.rate_dinner end) amt,
           jsonb_object_agg(meal, n) by_meal
      from (select student_id, meal, sum(n) n from per_meal group by 1, 2) q group by 1),
  days as (
    select x.student_id, count(distinct x.day)::int plan_days,
           count(distinct x.day) filter (where not exists (select 1 from marked y where y.student_id = x.student_id and y.day = x.day and not y.away))::int away_days
      from marked x group by 1),
  guests as (
    select g.bill_student_id student_id, sum(g.guests * g.rate) amt, sum(g.guests)::int n from public.mess_guest g
     where g.mess_id = p_mess and g.on_date between v_from and v_to and g.bill_student_id is not null group by 1),
  who as (select student_id from days union select student_id from meals union select student_id from guests)
  insert into public.mess_bill (school_id, mess_id, student_id, month, meals, rebate_days, guest_amount, amount, detail)
  select public.current_school_id(), p_mess, w.student_id, v_from, coalesce(ml.total, 0),
         case when s.billing = 'flat' and coalesce(d.away_days, 0) >= s.rebate_min_days then d.away_days else 0 end,
         round(coalesce(g.amt, 0), 2),
         round(greatest(0,
           case when s.billing = 'flat'
                then s.monthly_rate * coalesce(d.plan_days, 0) / v_days
                     - case when coalesce(d.away_days, 0) >= s.rebate_min_days then s.monthly_rate * d.away_days / v_days else 0 end
                     + coalesce((select sum(c.n * case c.meal when 'breakfast' then s.rate_breakfast when 'lunch' then s.rate_lunch when 'snacks' then s.rate_snacks else s.rate_dinner end)
                                   from casual c where c.student_id = w.student_id), 0)
                else coalesce(ml.amt, 0) end) + coalesce(g.amt, 0), 2),
         jsonb_build_object('billing', s.billing, 'meals', coalesce(ml.by_meal, '{}'), 'plan_days', coalesce(d.plan_days, 0), 'away_days', coalesce(d.away_days, 0),
                            'guests', coalesce(g.n, 0), 'days_in_month', v_days)
    from who w left join meals ml on ml.student_id = w.student_id left join days d on d.student_id = w.student_id left join guests g on g.student_id = w.student_id
   where not exists (select 1 from public.mess_bill b where b.mess_id = p_mess and b.student_id = w.student_id and b.month = v_from);
  get diagnostics v_n = row_count;
  perform set_config('audit.quiet', 'off', true);
  perform app.ops_audit_write('mess', p_mess, 'mess_close_month', 'mess_bill', to_char(v_from, 'YYYY-MM'), null, jsonb_build_object('drafts', v_n));
  return v_n;
end $$;

create or replace function public.mess_bills(p_mess bigint, p_month date)
returns table (id bigint, student_id bigint, name text, admission_no text, meals int, rebate_days int, guest_amount numeric, amount numeric, detail jsonb,
               status text, fee_invoice_id bigint, invoice_status text, paid numeric, cancel_reason text)
language sql stable security definer set search_path = '' as $$
  select b.id, s.id, s.full_name, s.admission_no, b.meals, b.rebate_days, b.guest_amount, b.amount, b.detail, b.status, b.fee_invoice_id, i.status, i.paid_amount, b.cancel_reason
  from public.mess_bill b join public.student s on s.id = b.student_id left join public.fee_invoice i on i.id = b.fee_invoice_id
  where b.mess_id = p_mess and b.month = date_trunc('month', p_month)::date and b.school_id = public.current_school_id()
    and (app.ops_in_unit(p_mess, 'viewer') or coalesce(app.is_finance(), false))
  order by s.full_name limit 5000;
$$;

-- post the draft bills of a month into the fee records: one invoice per student ("Mess bill Mon YYYY") with one line of
-- kind 'other'. Idempotent: only drafts are posted, a bill is posted once (unique mess + student + month).
create or replace function public.mess_post_bills(p_month date, p_mess bigint) returns int
language plpgsql security definer set search_path = '' as $$
declare v_from date := date_trunc('month', p_month)::date; s public.mess_setting; b record; v_year bigint; v_inv bigint; n int := 0; v_title text; v_label text; v_staff bigint := app.my_staff_id();
begin
  if not app.opsb_is_mess(p_mess) then raise exception 'Unknown mess'; end if;
  if not (app.ops_in_unit(p_mess, 'head') or coalesce(app.is_finance(), false)) then raise exception 'Only the mess head, the office or finance can post mess bills'; end if;
  select * into s from public.mess_setting where unit_id = p_mess;
  select id into v_year from public.academic_year where school_id = public.current_school_id() and is_current limit 1;
  if v_year is null then raise exception 'Set the current academic year first (Fees need it)'; end if;
  v_title := left('Mess bill ' || to_char(v_from, 'Mon YYYY'), 80);
  v_label := left('Mess (' || app.opsb_mess_name(p_mess) || ', ' || to_char(v_from, 'Mon YYYY') || ')', 80);
  for b in select * from public.mess_bill where mess_id = p_mess and month = v_from and status = 'draft' order by id for update loop
    v_inv := null;
    if b.amount > 0 then
      insert into public.fee_invoice (school_id, student_id, section_id, academic_year_id, title, amount, paid_amount, due_date, status, created_by)
      values (b.school_id, b.student_id, app.student_section(b.student_id, v_year), v_year, v_title, b.amount, 0,
              app.opsb_today() + coalesce(s.fee_due_days, 15), 'due', v_staff)
      returning id into v_inv;
      insert into public.fee_invoice_line (invoice_id, fee_head_id, amount, kind, label, school_id) values (v_inv, null, b.amount, 'other', v_label, b.school_id);
      perform public.notify_family(b.school_id, 'announcement', 'mbill:' || b.id, b.student_id,
        jsonb_build_object('month', to_char(v_from, 'Mon YYYY'), 'amount', to_char(b.amount, 'FM99,99,99,990.00')),
        'Mess bill', 'The mess bill for {month} is Rs {amount}. See Fees.', '/dashboard/fees');
    end if;
    update public.mess_bill set status = 'posted', fee_invoice_id = v_inv, posted_at = now(), posted_by = v_staff where id = b.id;
    n := n + 1;
  end loop;
  perform app.ops_audit_write('mess', p_mess, 'mess_post_bills', 'mess_bill', to_char(v_from, 'YYYY-MM'), null, jsonb_build_object('posted', n));
  return n;
end $$;

-- cancel a bill: a draft simply; a posted bill only while nothing is paid on its invoice (the invoice is cancelled too)
create or replace function public.mess_bill_cancel(p_id bigint, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare b public.mess_bill; v_paid numeric;
begin
  select * into b from public.mess_bill where id = p_id and school_id = public.current_school_id() for update;
  if b.id is null then raise exception 'Unknown bill'; end if;
  if not (app.ops_in_unit(b.mess_id, 'head') or coalesce(app.is_finance(), false)) then raise exception 'Only the mess head, the office or finance can cancel a bill'; end if;
  if nullif(trim(p_reason), '') is null then raise exception 'Say why'; end if;
  if b.status = 'cancelled' then raise exception 'Already cancelled'; end if;
  if b.fee_invoice_id is not null then
    select paid_amount into v_paid from public.fee_invoice where id = b.fee_invoice_id for update;
    if coalesce(v_paid, 0) > 0 then raise exception 'Something is already paid on this bill; adjust it in Fees'; end if;
    update public.fee_invoice set status = 'cancelled' where id = b.fee_invoice_id and status <> 'cancelled';
  end if;
  update public.mess_bill set status = 'cancelled', cancel_reason = left(trim(p_reason), 200) where id = b.id;
  perform app.ops_audit_write('mess', b.mess_id, 'mess_bill_cancel', 'mess_bill', b.id::text, null, jsonb_build_object('reason', left(trim(p_reason), 200), 'invoice', b.fee_invoice_id));
end $$;

-- grants
do $$ declare f text; begin
  foreach f in array array['public.ops_mess_list()', 'public.ops_mess_settings(bigint)',
    'public.ops_mess_save_settings(bigint, bigint, int, text, numeric[], numeric, int, numeric, int, int, int)',
    'public.mess_week_menu(bigint, date)', 'public.ops_mess_menu_save(bigint, date, text, text, boolean, text)', 'public.ops_mess_menu_copy_week(bigint, date, date, boolean)',
    'public.ops_mess_find_students(text)', 'public.ops_mess_members(bigint, boolean)', 'public.ops_mess_enrol(bigint, bigint[], date, int)',
    'public.ops_mess_enrol_hostel(bigint, bigint, date, int)', 'public.ops_mess_end_plan(bigint, date)', 'public.ops_mess_change_plan(bigint, int, date)',
    'public.set_mess_preference(bigint, text, text[])', 'public.ops_mess_meal_sheet(bigint, date, text)', 'public.ops_mess_mark(bigint, date, text, bigint[])',
    'public.ops_mess_scan(bigint, text, text)', 'public.ops_mess_guest_add(bigint, date, text, text, int, bigint, boolean, text)', 'public.ops_mess_guest_remove(bigint)',
    'public.ops_mess_guests(bigint, date)', 'public.mess_counts(bigint, date)', 'public.mess_skip_meal(bigint, date, text, boolean)', 'public.my_mess(bigint)',
    'public.ops_mess_sick_request(bigint, date, date, int, text)', 'public.ops_mess_sick_list(bigint, boolean)', 'public.ops_mess_sick_step(bigint, text)',
    'public.ops_mess_items()', 'public.ops_mess_stock_issue(bigint, bigint, numeric, text)', 'public.ops_mess_stock(bigint, date)',
    'public.mess_close_month(bigint, date)', 'public.mess_bills(bigint, date)', 'public.mess_post_bills(date, bigint)', 'public.mess_bill_cancel(bigint, text)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
commit;
notify pgrst, 'reload schema';
