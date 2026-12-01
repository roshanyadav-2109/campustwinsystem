-- 0424 Eternity Operations, gap filler G (5): the remaining gap items in the database.
--   6. Maintenance "respond within": maintenance_request.respond_due_at (sla_policy.respond_hours, else urgent 1 h, high 4 h,
--      normal 24 h, low 72 h) and first_response_at (the first status change away from "new", or the first log entry by
--      someone other than the person who reported it). public.opsg_response_late() lists requests still waiting past it;
--      public.opsg_response_stats(days) gives the average first response and the share on time. Monthly repeat bookings:
--      public.opsg_book_facility_monthly (book_facility's rules, one series, up to 12 months; dates clip to month ends).
--   7. Library: public.library_book_link (e-book / journal / video links per title, http(s) only, written through
--      opsg_lib_link_save / opsg_lib_link_delete by the title's branch staff, audited). One copy moves between branches
--      through public.opsg_lib_copy_move (library head, or head of the copy's branch who works at the other branch; not
--      on loan; a reason; audited): it goes to the same title at the other branch (made if missing) and both titles'
--      copy counts follow. D's copy trigger is replaced from LIVE to allow that one move.
--   8. Nightly demo rebuild: public.ops_demo_script holds the Operations demo scripts' remove / build SQL (written by
--      scripts/demo-ops-*.mjs); app.opsg_demo_rebuild() runs them for Westbridge North (a sample campus only) every night.
--   9. Operations areas switched on / off per institution: public.ops_area_switch + public.opsg_set_area (office,
--      principal, ERP coordinator, Operations Head; audited; demo logins refused). Mess, front desk, gate, stores,
--      facilities and assets can be switched off and on; hostel, transport and library are CampusTwin modules of the
--      plan, so they can only be switched off here (back on = what the plan gives). The switch also writes
--      school.modules (so CampusTwin's own menus, e.g. modules.facilities, follow) and survives plan changes (trigger).
begin;

-- ============================================================ 6. respond within
alter table public.maintenance_request add column if not exists respond_due_at timestamptz;
alter table public.maintenance_request add column if not exists first_response_at timestamptz;
create index if not exists maintenance_request_respond on public.maintenance_request (school_id, respond_due_at) where first_response_at is null;

create or replace function app._opsg_respond_hours(p_school bigint, p_category text, p_priority text) returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select s.respond_hours from public.sla_policy s where s.school_id = p_school and s.priority = p_priority and s.category in (p_category, 'any')
       and s.respond_hours is not null order by (s.category = p_category) desc limit 1),
    case p_priority when 'urgent' then 1 when 'high' then 4 when 'normal' then 24 else 72 end);
$$;
revoke all on function app._opsg_respond_hours(bigint, text, text) from public, anon, authenticated;

create or replace function app._opsg_mr_respond() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.respond_due_at := coalesce(new.created_at, now()) + make_interval(secs => (app._opsg_respond_hours(new.school_id, new.category, new.priority) * 3600)::double precision);
    return new;
  end if;
  if new.first_response_at is null and old.status = 'new' and new.status <> 'new' then new.first_response_at := now(); end if;
  if old.first_response_at is null and (new.priority is distinct from old.priority or new.category is distinct from old.category) then
    new.respond_due_at := old.created_at + make_interval(secs => (app._opsg_respond_hours(new.school_id, new.category, new.priority) * 3600)::double precision);
  end if;
  return new;
end $$;
revoke all on function app._opsg_mr_respond() from public, anon, authenticated;
drop trigger if exists opsg_mr_respond on public.maintenance_request;
create trigger opsg_mr_respond before insert or update on public.maintenance_request for each row execute function app._opsg_mr_respond();

create or replace function app._opsg_log_respond() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.request_id is not null and new.by_user is not null then
    update public.maintenance_request r set first_response_at = new.at
     where r.id = new.request_id and r.first_response_at is null and r.raised_by is distinct from new.by_user;
  end if;
  return null;
end $$;
revoke all on function app._opsg_log_respond() from public, anon, authenticated;
drop trigger if exists opsg_log_respond on public.maintenance_log;
create trigger opsg_log_respond after insert on public.maintenance_log for each row execute function app._opsg_log_respond();

select set_config('audit.quiet', 'on', true);
update public.maintenance_request r
   set respond_due_at = r.created_at + make_interval(secs => (app._opsg_respond_hours(r.school_id, r.category, r.priority) * 3600)::double precision),
       first_response_at = coalesce(
         (select min(l.at) from public.maintenance_log l where l.request_id = r.id and l.by_user is not null and l.by_user is distinct from r.raised_by),
         case when r.status <> 'new' then (select min(w.created_at) from public.work_order w where w.request_id = r.id) end,
         case when r.status <> 'new' then r.created_at end)
 where r.respond_due_at is null;
select set_config('audit.quiet', 'off', true);

-- waiting for a first response past the time (row rules apply: the zone's people)
create or replace function public.opsg_response_late()
returns table (id bigint, title text, category text, priority text, status text, location text, unit_id bigint, created_at timestamptz, respond_due_at timestamptz, hours_late numeric)
language sql stable security invoker set search_path = '' as $$
  select r.id, r.title, r.category, r.priority, r.status, r.location, r.unit_id, r.created_at, r.respond_due_at,
         round((extract(epoch from now() - r.respond_due_at) / 3600)::numeric, 1)
    from public.maintenance_request r
   where r.school_id = public.current_school_id() and r.first_response_at is null and r.status in ('new', 'assigned', 'in_progress', 'on_hold')
     and r.respond_due_at < now()
   order by r.respond_due_at limit 200
$$;
create or replace function public.opsg_response_stats(p_days int default 30) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'answered', count(*) filter (where r.first_response_at is not null),
    'on_time', count(*) filter (where r.first_response_at is not null and r.first_response_at <= r.respond_due_at),
    'avg_hours', round((avg(extract(epoch from r.first_response_at - r.created_at)) filter (where r.first_response_at is not null) / 3600)::numeric, 1),
    'waiting', count(*) filter (where r.first_response_at is null and r.status in ('new', 'assigned', 'in_progress', 'on_hold')),
    'waiting_late', count(*) filter (where r.first_response_at is null and r.status in ('new', 'assigned', 'in_progress', 'on_hold') and r.respond_due_at < now()))
    from public.maintenance_request r
   where r.school_id = public.current_school_id() and r.created_at > now() - make_interval(days => least(greatest(coalesce(p_days, 30), 1), 366))
$$;

-- monthly repeats (book_facility's rules, LIVE 1 Dec 2026, with a month step)
create or replace function public.opsg_book_facility_monthly(p_facility bigint, p_starts timestamptz, p_ends timestamptz, p_purpose text,
  p_repeat_months integer default 0, p_attendees integer default null, p_for_staff bigint default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare f record; v_me bigint := app.my_staff_id(); v_for bigint; v_desk boolean; v_status text; v_series uuid := gen_random_uuid();
  i integer; v_s timestamptz; v_e timestamptz; v_clash timestamptz; n integer := 0;
begin
  if v_me is null then raise exception 'Only staff can book rooms'; end if;
  select * into f from public.facility where id = p_facility and school_id = public.current_school_id();
  if not found or not f.active then raise exception 'That facility is not available'; end if;
  if not f.bookable then raise exception '% cannot be booked', f.name; end if;
  v_desk := app.ops_in_unit(f.zone_unit_id, 'staff');
  v_for := coalesce(p_for_staff, v_me);
  if v_for <> v_me then
    if not v_desk then raise exception 'You can only book for yourself'; end if;
    if not exists (select 1 from public.staff s where s.id = v_for and s.school_id = f.school_id and s.left_on is null) then raise exception 'That person is not on the staff here'; end if;
  end if;
  if p_purpose is null or char_length(btrim(p_purpose)) < 2 then raise exception 'Say what the booking is for'; end if;
  if p_starts is null or p_ends is null or p_ends <= p_starts then raise exception 'The end must be after the start'; end if;
  if p_ends - p_starts > interval '14 hours' then raise exception 'A booking can be at most 14 hours'; end if;
  if p_starts < now() - interval '10 minutes' then raise exception 'That time has already passed'; end if;
  if p_starts > now() + interval '366 days' then raise exception 'Bookings open up to a year ahead'; end if;
  if coalesce(p_repeat_months, 0) not between 0 and 12 then raise exception 'Repeat for at most 12 months'; end if;
  if p_attendees is not null and f.capacity is not null and p_attendees > f.capacity then raise exception '% holds % people', f.name, f.capacity; end if;
  if (select count(*) from public.facility_booking b where b.booked_by = auth.uid() and b.created_at > now() - interval '1 day') + coalesce(p_repeat_months, 0) >= 60 then
    raise exception 'Too many bookings today. Try again tomorrow or ask the facilities desk.';
  end if;
  v_status := case when f.needs_approval and not v_desk then 'requested' else 'approved' end;
  for i in 0 .. coalesce(p_repeat_months, 0) loop
    -- the same wall-clock time in India, i months later (the 31st becomes the month's last day)
    v_s := ((p_starts at time zone 'Asia/Kolkata') + make_interval(months => i)) at time zone 'Asia/Kolkata';
    v_e := v_s + (p_ends - p_starts);
    select b.starts_at into v_clash from public.facility_booking b
      where b.facility_id = f.id and b.status = 'approved' and tstzrange(b.starts_at, b.ends_at, '[)') && tstzrange(v_s, v_e, '[)') limit 1;
    if found then
      raise exception '% is already booked on % (from %)', f.name, to_char(v_s at time zone 'Asia/Kolkata', 'DD Mon YYYY'), to_char(v_clash at time zone 'Asia/Kolkata', 'HH24:MI');
    end if;
    begin
      insert into public.facility_booking (school_id, unit_id, facility_id, series_id, by_staff_id, purpose, attendees, starts_at, ends_at, status, decided_by, decided_at)
      values (f.school_id, f.zone_unit_id, f.id, v_series, v_for, btrim(p_purpose), p_attendees, v_s, v_e, v_status,
              case when v_status = 'approved' then v_me end, case when v_status = 'approved' then now() end);
    exception when exclusion_violation then
      raise exception '% was just booked by someone else on %', f.name, to_char(v_s at time zone 'Asia/Kolkata', 'DD Mon YYYY HH24:MI');
    end;
    n := n + 1;
  end loop;
  if v_status = 'requested' then
    perform app._fac_tell_unit(f.zone_unit_id, true, 'facility_booking', 'fb-ask:' || v_series,
      'Booking request: ' || f.name, app._fac_name() || ' asks for ' || f.name || ' on ' || to_char(p_starts at time zone 'Asia/Kolkata', 'DD Mon YYYY HH24:MI')
        || case when n > 1 then ' (' || n || ' months)' else '' end || ': ' || left(btrim(p_purpose), 120), '/ops/facilities/approvals');
  end if;
  if v_for <> v_me then
    perform public.notify_safe(f.school_id, 'facility_booking', 'fb-for:' || v_series, null, v_for, null, '{}'::jsonb,
      f.name || ' booked for you', f.name || ' on ' || to_char(p_starts at time zone 'Asia/Kolkata', 'DD Mon YYYY HH24:MI') || ': ' || left(btrim(p_purpose), 120), '/dashboard/facilities');
  end if;
  return jsonb_build_object('series', v_series, 'count', n, 'status', v_status);
end $$;

-- ============================================================ 7. library links and single-copy moves
create table if not exists public.library_book_link (
  id         bigint generated always as identity primary key,
  school_id  bigint not null references public.school(id) on delete cascade,
  book_id    bigint not null references public.library_book(id) on delete cascade,
  kind       text not null default 'ebook' check (kind in ('ebook', 'journal', 'video', 'audio', 'other')),
  label      text not null check (char_length(btrim(label)) between 1 and 120),
  url        text not null check (url ~* '^https?://[^\s<>"]+$' and char_length(url) <= 1000),
  created_by bigint references public.staff(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists library_book_link_book on public.library_book_link (book_id);
alter table public.library_book_link enable row level security;
drop policy if exists tenant_isolation on public.library_book_link;
create policy tenant_isolation on public.library_book_link as restrictive for all to authenticated
  using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()));
-- the catalogue is open to the campus (as library_book), so its links are too
drop policy if exists lbl_read on public.library_book_link;
create policy lbl_read on public.library_book_link for select to authenticated using (true);
revoke all on public.library_book_link from anon, authenticated;
grant select on public.library_book_link to authenticated;
grant all on public.library_book_link to service_role;
select app.ops_audit_attach('public.library_book_link');

create or replace function public.opsg_lib_link_save(p_book bigint, p_label text, p_url text, p_kind text default 'ebook') returns bigint
language plpgsql security definer set search_path = '' as $$
declare b record; v bigint;
begin
  select * into b from public.library_book where id = p_book and school_id = public.current_school_id();
  if b.id is null then raise exception 'Unknown book'; end if;
  if not app.opsg_lib_unit(b.library_branch_id, 'staff') then raise exception 'Only this branch''s staff add links to its titles'; end if;
  if coalesce(btrim(p_url), '') !~* '^https?://[^\s<>"]+$' then raise exception 'Give a web address starting with https://'; end if;
  if (select count(*) from public.library_book_link where book_id = p_book) >= 20 then raise exception 'Up to 20 links per title'; end if;
  insert into public.library_book_link (school_id, book_id, kind, label, url, created_by)
  values (b.school_id, b.id, case when p_kind in ('ebook', 'journal', 'video', 'audio', 'other') then p_kind else 'other' end,
          left(coalesce(nullif(btrim(p_label), ''), 'Online copy'), 120), btrim(p_url), app.my_staff_id())
  returning id into v;
  return v;
end $$;

create or replace function public.opsg_lib_link_delete(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare l record;
begin
  select k.id, b.library_branch_id into l from public.library_book_link k join public.library_book b on b.id = k.book_id
   where k.id = p_id and k.school_id = public.current_school_id();
  if l.id is null then raise exception 'Unknown link'; end if;
  if not app.opsg_lib_unit(l.library_branch_id, 'staff') then raise exception 'Only this branch''s staff remove its links'; end if;
  delete from public.library_book_link where id = p_id;
end $$;

-- D's copy trigger (LIVE 1 Dec 2026): a copy follows its title's branch, except during opsg_lib_copy_move
create or replace function public.opsd_library_copy_fill()
 returns trigger language plpgsql security definer set search_path to ''
as $function$
declare b record;
begin
  select id, school_id, library_branch_id into b from public.library_book where id = new.book_id;
  if b.id is null then raise exception 'Unknown book'; end if;
  if tg_op = 'UPDATE' and new.book_id <> old.book_id and current_setting('opsg.copy_move', true) is distinct from 'on' then
    raise exception 'A copy cannot move to another title';
  end if;
  new.school_id := b.school_id;
  new.branch_unit_id := b.library_branch_id;
  new.rfid_tag := nullif(upper(regexp_replace(coalesce(new.rfid_tag, ''), '\s', '', 'g')), '');
  new.barcode := nullif(trim(coalesce(new.barcode, '')), '');
  new.updated_at := now();
  return new;
end $function$;

create or replace function public.opsg_lib_copy_move(p_copy bigint, p_to bigint, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c record; b record; v_dest bigint; v_acc text; v_no int; v_counts boolean;
begin
  select * into c from public.library_copy where id = p_copy and school_id = public.current_school_id() for update;
  if c.id is null then raise exception 'Unknown copy'; end if;
  select * into b from public.library_book where id = c.book_id for update;
  if not exists (select 1 from public.ops_unit u where u.id = p_to and u.kind = 'library' and u.school_id = b.school_id and u.active) then raise exception 'Choose a library branch'; end if;
  if p_to = c.branch_unit_id then raise exception 'The copy is already at that branch'; end if;
  if not (app.ops_manages('library') or (app.opsg_lib_unit(c.branch_unit_id, 'head') and app.opsg_lib_unit(p_to, 'staff'))) then
    raise exception 'Only the library head (or the head of this branch who also works at the other one) moves copies between branches';
  end if;
  if coalesce(btrim(p_reason), '') = '' then raise exception 'Write why the copy moves'; end if;
  if c.status = 'issued' or exists (select 1 from public.library_issue i where i.copy_id = c.id and i.returned_on is null) then raise exception 'This copy is out on loan: take it back first'; end if;
  -- the same title at the other branch (ISBN, else title and author), made if missing
  select x.id into v_dest from public.library_book x
   where x.school_id = b.school_id and x.library_branch_id = p_to and x.id <> b.id
     and ((b.isbn is not null and x.isbn = b.isbn) or (lower(x.title) = lower(b.title) and lower(x.author) = lower(b.author)))
   order by x.is_active desc, x.id limit 1;
  if v_dest is null then
    v_acc := left(b.accession_no || '-' || coalesce((select u.code from public.ops_unit u where u.id = p_to), 'B' || p_to), 60);
    while exists (select 1 from public.library_book x where x.school_id = b.school_id and x.accession_no = v_acc) loop v_acc := v_acc || '+'; end loop;
    insert into public.library_book (school_id, accession_no, title, author, publisher, isbn, category, language, shelf, copies_total, is_active, library_branch_id)
    values (b.school_id, v_acc, b.title, b.author, b.publisher, b.isbn, b.category, b.language, null, 0, true, p_to) returning id into v_dest;
  end if;
  select coalesce(max(copy_no), 0) + 1 into v_no from public.library_copy where book_id = v_dest;
  v_counts := c.status not in ('lost', 'withdrawn');
  perform set_config('opsg.copy_move', 'on', true);
  update public.library_copy set book_id = v_dest, copy_no = v_no where id = c.id;
  perform set_config('opsg.copy_move', 'off', true);
  if v_counts then
    update public.library_book set copies_total = greatest(copies_total - 1, 0) where id = b.id;
    update public.library_book set copies_total = least(copies_total + 1, 9999) where id = v_dest;
  end if;
  perform app.ops_audit_write('library', p_to, 'copy_moved', 'library_copy', c.id::text, left(b.title, 160),
    jsonb_build_object('from_branch', c.branch_unit_id, 'to_branch', p_to, 'from_book', b.id, 'to_book', v_dest, 'reason', left(btrim(p_reason), 200)));
  return jsonb_build_object('book', v_dest, 'copy_no', v_no);
end $$;

-- ============================================================ 8. nightly demo rebuild
create table if not exists public.ops_demo_script (
  name       text primary key,
  remove_sql text not null,
  build_sql  text not null,
  updated_at timestamptz not null default now()
);
alter table public.ops_demo_script enable row level security;
revoke all on public.ops_demo_script from public, anon, authenticated, service_role;

create or replace function app.opsg_demo_rebuild() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r record; v_done jsonb := '[]'::jsonb; v_failed jsonb := '[]'::jsonb;
begin
  if coalesce(nullif(current_setting('request.jwt.claims', true), ''), '') <> '' then raise exception 'Only the database owner rebuilds the demo'; end if;
  -- only ever the sample campus the scripts are written for
  if not exists (select 1 from public.school s where s.slug = 'westbridge-north' and s.is_sample) then return jsonb_build_object('skipped', 'no sample campus'); end if;
  for r in select * from public.ops_demo_script order by name loop
    begin
      execute r.remove_sql;
      execute r.build_sql;
      v_done := v_done || to_jsonb(r.name);
    exception when others then
      v_failed := v_failed || jsonb_build_object('script', r.name, 'error', left(sqlerrm, 300));
    end;
  end loop;
  return jsonb_build_object('done', v_done, 'failed', v_failed);
end $$;
revoke all on function app.opsg_demo_rebuild() from public, anon, authenticated, service_role;
do $c$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'ops-demo-rebuild';
    perform cron.schedule('ops-demo-rebuild', '55 18 * * *', 'select app.opsg_demo_rebuild();');
  end if;
end $c$;

-- ============================================================ 9. areas on / off per institution
create table if not exists public.ops_area_switch (
  school_id  bigint not null references public.school(id) on delete cascade,
  area       text not null check (area in ('hostel', 'mess', 'transport', 'library', 'front_desk', 'gate', 'inventory', 'facilities', 'assets')),
  is_on      boolean not null,
  changed_by bigint references public.staff(id) on delete set null,
  changed_at timestamptz not null default now(),
  primary key (school_id, area),
  check (is_on or true)
);
alter table public.ops_area_switch enable row level security;
drop policy if exists tenant_isolation on public.ops_area_switch;
create policy tenant_isolation on public.ops_area_switch as restrictive for all to authenticated
  using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()));
drop policy if exists oas_read on public.ops_area_switch;
create policy oas_read on public.ops_area_switch for select to authenticated using ((select app.ops_admin()) or cardinality((select app.ops_head_areas(false))) > 0);
revoke all on public.ops_area_switch from anon, authenticated;
grant select on public.ops_area_switch to authenticated;
grant all on public.ops_area_switch to service_role;
select app.ops_audit_attach('public.ops_area_switch');
drop trigger if exists ops_demo_guard on public.ops_area_switch;
create trigger ops_demo_guard before insert or update or delete on public.ops_area_switch for each row execute function app._ops_demo_guard();

-- applied after the plan has set school.modules (runs after trg_school_apply_plan: trigger names sort)
create or replace function app._opsg_school_switches() returns trigger
language plpgsql security definer set search_path = '' as $$
declare j jsonb;
begin
  select jsonb_object_agg(w.area, w.is_on) into j from public.ops_area_switch w where w.school_id = new.id;
  if j is not null then new.modules := coalesce(new.modules, '{}'::jsonb) || j; end if;
  return new;
end $$;
revoke all on function app._opsg_school_switches() from public, anon, authenticated;
drop trigger if exists trg_school_zz_ops_switch on public.school;
create trigger trg_school_zz_ops_switch before insert or update on public.school for each row execute function app._opsg_school_switches();

create or replace function public.opsg_set_area(p_area text, p_on boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); s record; v_plan boolean;
begin
  if not app.ops_admin() then raise exception 'Only the office, the principal, the ERP coordinator or the Operations Head switches areas' using errcode = 'P0001'; end if;
  if app.is_demo() then raise exception 'This is a demo account, so this change is switched off.' using errcode = 'P0001'; end if;
  if p_area is null or not (p_area = any(app.ops_areas())) then raise exception 'Unknown area' using errcode = 'P0001'; end if;
  select id, plan, modules, module_overrides into s from public.school where id = v_school for update;
  v_plan := coalesce((public.effective_modules(s.plan, s.module_overrides) ->> p_area)::boolean,
                     case when p_area in ('hostel', 'transport', 'library') then false else true end);
  if p_area in ('hostel', 'transport', 'library') and p_on and not v_plan then
    raise exception 'This area is not in the institution''s plan. Ask Eternity to add it.' using errcode = 'P0001';
  end if;
  if p_on = v_plan then
    delete from public.ops_area_switch where school_id = v_school and area = p_area;
  else
    insert into public.ops_area_switch (school_id, area, is_on, changed_by) values (v_school, p_area, p_on, app.my_staff_id())
    on conflict (school_id, area) do update set is_on = excluded.is_on, changed_by = excluded.changed_by, changed_at = now();
  end if;
  update public.school set modules = coalesce(public.effective_modules(plan, module_overrides), modules) || jsonb_build_object(p_area, v_plan) where id = v_school;
  perform app.ops_audit_write(p_area, null, case when p_on then 'area_switched_on' else 'area_switched_off' end, 'school', v_school::text, p_area, jsonb_build_object('on', p_on, 'plan', v_plan));
  return app.ops_modules(v_school);
end $$;

-- ============================================================ grants
revoke all on function public.opsg_response_late(), public.opsg_response_stats(int), public.opsg_book_facility_monthly(bigint, timestamptz, timestamptz, text, integer, integer, bigint),
  public.opsg_lib_link_save(bigint, text, text, text), public.opsg_lib_link_delete(bigint), public.opsg_lib_copy_move(bigint, bigint, text), public.opsg_set_area(text, boolean) from public, anon;
grant execute on function public.opsg_response_late(), public.opsg_response_stats(int), public.opsg_book_facility_monthly(bigint, timestamptz, timestamptz, text, integer, integer, bigint),
  public.opsg_lib_link_save(bigint, text, text, text), public.opsg_lib_link_delete(bigint), public.opsg_lib_copy_move(bigint, bigint, text), public.opsg_set_area(text, boolean) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
