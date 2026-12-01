-- 0425 Eternity Operations, gap filler G (6): the remaining Medium and Low findings of ops-review1.md, and library member
-- cards. Functions owned by B-E and CampusTwin are changed from their LIVE text by exact, asserted substitutions
-- (app._opsg_patch: the migration stops if a pattern is not found), so nothing else in them moves.
--   D-M1 copy status only through public.opsg_lib_copy_status (lost / withdrawn by the branch head; never a copy out).
--   D-M2 a title's copy count is recounted from its copies when a copy's status changes (no drift).
--   D-M3 purchase requests: nobody approves their own; only the requester edits a pending request; received <= approved.
--   D-M4 inventory_move: sessions insert only item, kind, quantity, person, note, department, unit (who / when / request
--        are set by the database).
--   D-M5 stock check: any difference needs the store head; an item listed twice is refused.
--   D-M7 / D-M8 retention jobs run quietly (no old phone numbers copied into the change log); the visitor change log is
--        back; visitor rows are editable only in out time, badge, host, meeting and purpose.
--   D-M9 bulk imports and stock-check closes run without per-row change-log rows (one summary audit row); a close
--        marking copies lost is refused when nothing was scanned or more than 500 would go.
--   D-M10 summaries filter by campus and use time ranges.
--   E-M3 a work order or preventive schedule can name only an asset of a unit the person works in.
--   E-M4 zone staff's own bookings of rooms that need approval wait for someone else (the facilities head excepted).
--   E-M5 asset history, parts and the maintenance log follow their parent's row rules once per statement.
--   E-M6 facilities_summary: unit lists once, time ranges, India dates (E-L7); index for the booking flood check.
--   E-M7 a student's report is at most "high", and the notice uses the shortened location.
--   L1 office / Operations Head read and delete pings and live positions, never write them.  L2 a substitute edits only
--   today's trips.  L4 bus pass check: fee status only to the desk, no stops for a wrong route.  L6 hostel / mess search
--   shows room and bed only for students in rooms the person sees.  L7 a discipline note is assigned only to that
--   hostel's staff.  L10 a demo login cannot change a hostel's warden.  L11 a mess bill with a payment under way cannot
--   be cancelled.  D-L2 a gate pass works from an hour before its time.  D-L3 only the library head moves a title.
--   D-L4 one open loan per copy.  D-L5 one member's loans are counted under a lock.  D-L6 a transfer needs a role at the
--   receiving store.  D-L7 a title of a deleted branch is not lent by any branch.  D-L8 indexes.  E-L3 a room's
--   bookings follow it to its new zone.  E-L4 no photo on a closed request; one request per photo.  E-L5 halls,
--   auditoriums and sports grounds need approval by default.  E-L6 a room with bookings is deactivated, not deleted.
--   E-L8 the assignee moves a work order only to in progress, on hold or done.  E-L9 demo logins cannot delete rooms,
--   assets, schedules or time rules.
--   Library member cards: public.opsg_lib_member_cards (the code printed is what the desk and door already read).
begin;

-- the patch helper: replace exact text in a function's LIVE definition; stop when it is missing
create or replace function app._opsg_patch(p_fn regprocedure, p_pairs text[]) returns void
language plpgsql set search_path = '' as $$
declare d text := replace(pg_get_functiondef(p_fn), chr(13) || chr(10), chr(10)); i int;
begin
  for i in 1 .. array_length(p_pairs, 1) / 2 loop
    if position(replace(p_pairs[2 * i - 1], chr(13) || chr(10), chr(10)) in d) = 0 then raise exception '0425: pattern % not found in %', i, p_fn; end if;
    d := replace(d, replace(p_pairs[2 * i - 1], chr(13) || chr(10), chr(10)), replace(p_pairs[2 * i], chr(13) || chr(10), chr(10)));
  end loop;
  execute d;
end $$;
revoke all on function app._opsg_patch(regprocedure, text[]) from public, anon, authenticated, service_role;

-- ============================================================ D-M1 / D-M2 library copies
revoke update (status) on public.library_copy from authenticated;
revoke insert (status) on public.library_copy from authenticated;
create or replace function public.opsg_lib_copy_status(p_copy bigint, p_status text, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare c record;
begin
  select * into c from public.library_copy where id = p_copy and school_id = public.current_school_id() for update;
  if c.id is null then raise exception 'Unknown copy'; end if;
  if p_status not in ('available', 'repair', 'lost', 'withdrawn') then raise exception 'Choose a status'; end if;
  if not app.opsg_lib_unit(c.branch_unit_id, case when p_status in ('lost', 'withdrawn') or c.status in ('lost', 'withdrawn') then 'head' else 'staff' end) then
    raise exception 'Only the branch head marks a copy lost or withdrawn, or brings one back';
  end if;
  if c.status = 'issued' or exists (select 1 from public.library_issue i where i.copy_id = c.id and i.returned_on is null) then raise exception 'This copy is out on loan: take it back at the desk first'; end if;
  update public.library_copy set status = p_status, note = left(nullif(btrim(coalesce(p_note, '')), ''), 200) where id = c.id;
  if p_status in ('lost', 'withdrawn') and c.status not in ('lost', 'withdrawn') then
    perform app.ops_audit_write('library', c.branch_unit_id, 'copy_' || p_status, 'library_copy', c.id::text, null, jsonb_build_object('note', p_note));
  end if;
end $$;
revoke all on function public.opsg_lib_copy_status(bigint, text, text) from public, anon;
grant execute on function public.opsg_lib_copy_status(bigint, text, text) to authenticated, service_role;

create or replace function public.opsd_library_copy_status()
 returns trigger language plpgsql security definer set search_path to ''
as $function$
begin
  -- 0425 (D-M2): recount from the copies on file (never below the copies out on loan)
  update public.library_book b
     set copies_total = greatest((select count(*) from public.library_copy c where c.book_id = b.id and c.status not in ('lost', 'withdrawn')),
                                 (select count(*) from public.library_issue i where i.book_id = b.id and i.returned_on is null))
   where b.id = new.book_id;
  if old.status in ('lost', 'withdrawn') and new.status not in ('lost', 'withdrawn') then perform app.promote_hold(new.book_id); end if;
  return null;
end $function$;

-- D-L4 one open loan per copy; D-L7 / D-L5 in the lending function
create unique index if not exists uq_library_issue_open_copy on public.library_issue (copy_id) where returned_on is null and copy_id is not null;
select app._opsg_patch('public.ops_lib_issue(bigint,text,bigint,text,text)'::regprocedure, array[
  'if coalesce(k.branch_unit_id, bk.library_branch_id) <> p_branch then', 'if coalesce(k.branch_unit_id, bk.library_branch_id) is distinct from p_branch then',
  '  v_me := app._opsd_me();', '  v_me := app._opsd_me();
  perform pg_advisory_xact_lock(hashtext(''opsg-lib-member:'' || coalesce(p_member_kind, '''') || '':'' || coalesce(p_member_id, 0)));']);

-- D-L3 only the library head moves a whole title (a copy moves through opsg_lib_copy_move)
create or replace function app._opsg_book_branch_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and pg_trigger_depth() <= 1 and new.library_branch_id is distinct from old.library_branch_id
     and not app.ops_manages('library') and not coalesce(app.is_office(), false) then
    raise exception 'Only the library head moves a title to another branch';
  end if;
  return new;
end $$;
revoke all on function app._opsg_book_branch_guard() from public, anon, authenticated;
drop trigger if exists opsg_book_branch_guard on public.library_book;
create trigger opsg_book_branch_guard before update of library_branch_id on public.library_book for each row execute function app._opsg_book_branch_guard();

-- D-M9 stock-check close: quiet, capped
select app._opsg_patch('public.ops_lib_check_close(bigint,boolean)'::regprocedure, array[
  '  if p_mark_lost then
    update public.library_copy', '  if p_mark_lost and (v_seen = 0 or v_missing > 500) then
    raise exception ''Nothing was scanned, or more than 500 copies would be marked lost. Scan the shelves first (or close without marking).'';
  end if;
  if p_mark_lost then
    perform set_config(''audit.quiet'', ''on'', true);
    update public.library_copy']);
select app._opsg_patch('public.ops_lib_rfid_import(bigint,text,jsonb)'::regprocedure, array[
  E'begin\n', E'begin\n  perform set_config(''audit.quiet'', ''on'', true);  -- 0425 (D-M9): one import row, no change-log row per tag\n']);

-- D-M10 summaries
select app._opsg_patch('public.ops_lib_summary(bigint)'::regprocedure, array[
  '(v.in_at at time zone ''Asia/Kolkata'')::date = today.d', 'v.in_at >= (today.d::timestamp at time zone ''Asia/Kolkata'')',
  'from public.library_issue i, today where i.library_branch_id in (select u from br) and i.returned_on is null and i.due_on < today.d',
  'from public.library_issue i, today where i.school_id = public.current_school_id() and i.library_branch_id in (select u from br) and i.returned_on is null and i.due_on < today.d']);
select app._opsg_patch('public.ops_fd_summary(bigint)'::regprocedure, array[
  'from public.visitor v, d where v.ops_unit_id', 'from public.visitor v, d where v.school_id = public.current_school_id() and v.ops_unit_id',
  'from public.gate_log l, d where l.ops_unit_id in (select u from g) and l.at >= d.t0)', 'from public.gate_log l, d where l.school_id = public.current_school_id() and l.ops_unit_id in (select u from g) and l.at >= d.t0)',
  'from public.gate_log l, d where l.ops_unit_id in (select u from g) and l.at >= d.t0 and', 'from public.gate_log l, d where l.school_id = public.current_school_id() and l.ops_unit_id in (select u from g) and l.at >= d.t0 and']);

-- ============================================================ D-M3 .. D-M5, D-L6 stores
select app._opsg_patch('public.ops_inv_pr_decide(bigint,text,text,text)'::regprocedure, array[
  'if r.requested_by = app.my_staff_id() and not app.ops_manages(''inventory'') then', 'if r.requested_by = app.my_staff_id() then']);
select app._opsg_patch('public.ops_inv_pr_receive(bigint,numeric,text)'::regprocedure, array[
  'if p_qty is null or p_qty <= 0 then raise exception ''Enter the quantity received''; end if;',
  'if p_qty is null or p_qty <= 0 then raise exception ''Enter the quantity received''; end if;
  if p_qty > r.qty then raise exception ''More than the % approved: raise a new request for the rest'', r.qty; end if;']);
select app._opsg_patch('public.opsd_pr_guard()'::regprocedure, array[
  '    if old.status <> ''requested'' then raise exception ''This request is decided; it cannot be edited''; end if;',
  '    if old.status <> ''requested'' then raise exception ''This request is decided; it cannot be edited''; end if;
    if old.requested_by is distinct from app.my_staff_id() then raise exception ''Only the person who asked can change or cancel a pending request (the head decides it)''; end if;']);
select app._opsg_patch('public.ops_inv_count(bigint,jsonb)'::regprocedure, array[
  '  v_head := app.ops_in_unit(p_store, ''head''); v_me := app.my_staff_id();',
  '  v_head := app.ops_in_unit(p_store, ''head''); v_me := app.my_staff_id();
  if (select count(*) - count(distinct x ->> ''item_id'') from jsonb_array_elements(p_rows) x) > 0 then raise exception ''An item is listed twice: count each item once''; end if;
  perform set_config(''audit.quiet'', ''on'', true);',
  'if r.counted < r.stock and not v_head then raise exception ''A shortfall on % needs the store head to post it'', r.name; end if;',
  'if r.counted <> r.stock and not v_head then raise exception ''A difference on % needs the store head to post it'', r.name; end if;']);
select app._opsg_patch('public.ops_inv_import(bigint,jsonb)'::regprocedure, array[
  E'begin\n', E'begin\n  perform set_config(''audit.quiet'', ''on'', true);  -- 0425 (D-M9)\n',
  '  return jsonb_build_object(''added'', v_added', '  perform app.ops_audit_write(''inventory'', p_store, ''items_imported'', ''ops_unit'', p_store::text, null, jsonb_build_object(''added'', v_added, ''updated'', v_updated, ''failed'', v_bad));
  return jsonb_build_object(''added'', v_added']);
select app._opsg_patch('public.ops_inv_transfer(bigint,bigint,numeric,text)'::regprocedure, array[
  'if p_to_store = i.store_unit_id then raise exception ''Choose another store''; end if;',
  'if p_to_store = i.store_unit_id then raise exception ''Choose another store''; end if;
  if not (app.ops_in_unit(p_to_store, ''staff'') or app.ops_manages(''inventory'')) then raise exception ''Only someone who also works at the receiving store, or the stores head, transfers stock there''; end if;']);
revoke insert on public.inventory_move from authenticated;
grant insert (school_id, item_id, kind, qty, person, note, dept, to_unit_id) on public.inventory_move to authenticated;

-- ============================================================ D-M7 / D-M8 visitors and retention
select app.ops_audit_attach('public.visitor');
revoke update on public.visitor from authenticated;
grant update (out_at, badge_no, host_staff_id, meeting, purpose) on public.visitor to authenticated;
do $c$
declare v text;
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    select command into v from cron.job where jobname = 'opsd-retention';
    if v is not null and position('audit.quiet' in v) = 0 then
      perform cron.unschedule(jobid) from cron.job where jobname = 'opsd-retention';
      perform cron.schedule('opsd-retention', '25 22 * * *', 'select set_config(''audit.quiet'', ''on'', true); ' || v);
    end if;
    select command into v from cron.job where jobname = 'visitor-retention';
    if v is not null and position('audit.quiet' in v) = 0 then
      perform cron.unschedule(jobid) from cron.job where jobname = 'visitor-retention';
      perform cron.schedule('visitor-retention', '15 22 * * *', 'select set_config(''audit.quiet'', ''on'', true); ' || v);
    end if;
  end if;
end $c$;

-- D-L2 a pass from an hour before its time
select app._opsg_patch('public.ops_gate_scan(bigint,text,text,boolean,text)'::regprocedure, array[
  'and (g.leave_at at time zone ''Asia/Kolkata'')::date = v_today', 'and (g.leave_at at time zone ''Asia/Kolkata'')::date = v_today and now() >= g.leave_at - interval ''1 hour''']);

-- D-L8 indexes
create index if not exists idx_gate_scan_log_unit on public.gate_scan_log (ops_unit_id) where ops_unit_id is not null;
create index if not exists idx_library_visit_student on public.library_visit (student_id) where student_id is not null;
create index if not exists idx_library_visit_staff on public.library_visit (staff_id) where staff_id is not null;
create index if not exists idx_gate_log_student on public.gate_log (student_id) where student_id is not null;
create index if not exists idx_gate_log_visitor on public.gate_log (visitor_id) where visitor_id is not null;
create index if not exists idx_gate_log_pass on public.gate_log (gate_pass_id) where gate_pass_id is not null;

-- ============================================================ E mediums and lows
select app._opsg_patch('public.create_work_order(bigint,text,text,text,bigint,text,timestamp with time zone,bigint,bigint,text)'::regprocedure, array[
  'if p_asset is not null and not exists (select 1 from public.asset a where a.id = p_asset and a.school_id = v_school) then',
  'if p_asset is not null and not exists (select 1 from public.asset a where a.id = p_asset and a.school_id = v_school and app.ops_in_unit(a.unit_id, ''staff'')) then']);
create or replace function app._opsg_pm_asset_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and new.asset_id is not null and (tg_op = 'INSERT' or new.asset_id is distinct from old.asset_id)
     and not exists (select 1 from public.asset a where a.id = new.asset_id and app.ops_in_unit(a.unit_id, 'staff')) then
    raise exception 'That asset is not in a unit you work in';
  end if;
  return new;
end $$;
revoke all on function app._opsg_pm_asset_guard() from public, anon, authenticated;
drop trigger if exists opsg_pm_asset_guard on public.pm_schedule;
create trigger opsg_pm_asset_guard before insert or update on public.pm_schedule for each row execute function app._opsg_pm_asset_guard();

-- E-M4 (book_facility and 0424's monthly one)
select app._opsg_patch('public.book_facility(bigint,timestamp with time zone,timestamp with time zone,text,integer,integer,bigint)'::regprocedure, array[
  'v_status := case when f.needs_approval and not v_desk then ''requested'' else ''approved'' end;',
  'v_status := case when not f.needs_approval then ''approved'' when v_desk and (v_for <> v_me or app.ops_manages(''facilities'')) then ''approved'' else ''requested'' end;']);
select app._opsg_patch('public.opsg_book_facility_monthly(bigint,timestamp with time zone,timestamp with time zone,text,integer,integer,bigint)'::regprocedure, array[
  'v_status := case when f.needs_approval and not v_desk then ''requested'' else ''approved'' end;',
  'v_status := case when not f.needs_approval then ''approved'' when v_desk and (v_for <> v_me or app.ops_manages(''facilities'')) then ''approved'' else ''requested'' end;']);

-- E-M5 parents' row rules, once per statement
drop policy if exists wop_read on public.work_order_part;
create policy wop_read on public.work_order_part for select to authenticated using (work_order_id in (select w.id from public.work_order w));
drop policy if exists ae_read on public.asset_event;
create policy ae_read on public.asset_event for select to authenticated using (asset_id in (select a.id from public.asset a));
drop policy if exists ml_read on public.maintenance_log;
create policy ml_read on public.maintenance_log for select to authenticated
  using ((request_id is not null and request_id in (select r.id from public.maintenance_request r)) or (work_order_id is not null and work_order_id in (select w.id from public.work_order w)));

-- E-M6 / E-L7
create index if not exists facility_booking_by_recent on public.facility_booking (booked_by, created_at desc);
create or replace function public.facilities_summary()
 returns jsonb language sql stable set search_path to ''
as $function$
  with u as (select app.my_ops_unit_ids('staff') st, app.my_ops_unit_ids('viewer') vw, app.my_staff_id() me),
       d as (select (now() at time zone 'Asia/Kolkata')::date t, ((now() at time zone 'Asia/Kolkata')::date)::timestamp at time zone 'Asia/Kolkata' t0)
  select jsonb_build_object(
    'open', (select count(*) from public.maintenance_request r where r.status in ('new', 'assigned', 'in_progress', 'on_hold')),
    'new', (select count(*) from public.maintenance_request r where r.status = 'new'),
    'overdue', (select count(*) from public.maintenance_request r where r.status in ('new', 'assigned', 'in_progress', 'on_hold') and r.sla_due_at < now()),
    'respond_late', (select count(*) from public.maintenance_request r where r.first_response_at is null and r.status in ('new', 'assigned', 'in_progress', 'on_hold') and r.respond_due_at < now()),
    'done_7d', (select count(*) from public.maintenance_request r where r.done_at > now() - interval '7 days'),
    'my_work', (select count(*) from public.work_order w, u where w.assignee_staff_id = u.me and w.status in ('open', 'assigned', 'in_progress', 'on_hold')),
    'pm_due', (select count(*) from public.work_order w where w.pm_schedule_id is not null and w.status in ('open', 'assigned', 'in_progress', 'on_hold')),
    'pending_bookings', (select count(*) from public.facility_booking b, u where b.status = 'requested' and b.ends_at > now() and b.unit_id = any (u.st)),
    'bookings_today', (select count(*) from public.facility_booking b, u, d where b.status = 'approved' and b.unit_id = any (u.vw)
                         and b.starts_at >= d.t0 and b.starts_at < d.t0 + interval '1 day'),
    'warranty_30d', (select count(*) from public.asset a, d where a.warranty_to between d.t and d.t + 30 and a.status not in ('written_off', 'disposed', 'lost')),
    'amc_30d', (select count(*) from public.asset a, d where a.amc_to between d.t and d.t + 30 and a.status not in ('written_off', 'disposed', 'lost')),
    'amc_lapsed', (select count(*) from public.asset a, d where a.amc_to < d.t and a.amc_to > d.t - 90 and a.status not in ('written_off', 'disposed', 'lost')),
    'assets', (select count(*) from public.asset a where a.status not in ('written_off', 'disposed', 'lost')));
$function$;

-- E-M7
select app._opsg_patch('public.raise_maintenance(text,text,text,text,bigint,bigint,text,bigint)'::regprocedure, array[
  '    p_facility := null; p_asset := null;', '    p_facility := null; p_asset := null;
    if v_prio = ''urgent'' then v_prio := ''high''; end if;  -- 0425 (E-M7): urgent is for staff to set',
  'app._fac_name() || '' reported '' || p_category || '' at '' || coalesce(nullif(btrim(coalesce(p_location, '''')), ''''), v_room, v_fac_name, ''the campus'') || ''.''',
  'app._fac_name() || '' reported '' || p_category || '' at '' || coalesce(left(nullif(btrim(coalesce(p_location, '''')), ''''), 200), v_room, v_fac_name, ''the campus'') || ''.''']);

-- E-L8 the assignee's moves
select app._opsg_patch('public.work_order_update(bigint,text,text,numeric,numeric)'::regprocedure, array[
  '  v_status := coalesce(p_status, w.status);', '  v_status := coalesce(p_status, w.status);
  if not v_desk and p_status is not null and p_status <> w.status and p_status not in (''in_progress'', ''on_hold'', ''done'') then
    raise exception ''The technician moves work to in progress, on hold or done; the facilities team does the rest'';
  end if;']);

-- E-L3 bookings follow a room to its new zone
create or replace function app._opsg_facility_zone_moved() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.facility_booking set unit_id = new.zone_unit_id where facility_id = new.id and ends_at > now() and unit_id is distinct from new.zone_unit_id;
  return null;
end $$;
revoke all on function app._opsg_facility_zone_moved() from public, anon, authenticated;
drop trigger if exists opsg_facility_zone_moved on public.facility;
create trigger opsg_facility_zone_moved after update of zone_unit_id on public.facility for each row when (old.zone_unit_id is distinct from new.zone_unit_id)
  execute function app._opsg_facility_zone_moved();
-- E-L5 halls need approval by default
create or replace function app._opsg_facility_defaults() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.kind in ('hall', 'auditorium', 'sports') and not new.needs_approval then new.needs_approval := true; end if;
  return new;
end $$;
revoke all on function app._opsg_facility_defaults() from public, anon, authenticated;
drop trigger if exists opsg_facility_defaults on public.facility;
create trigger opsg_facility_defaults before insert on public.facility for each row execute function app._opsg_facility_defaults();
-- E-L6 bookings keep their room
alter table public.facility_booking drop constraint if exists facility_booking_facility_id_fkey;
alter table public.facility_booking add constraint facility_booking_facility_id_fkey foreign key (facility_id) references public.facility(id) on delete restrict;
-- E-L4 photos
create unique index if not exists uq_maintenance_request_photo on public.maintenance_request (photo_path) where photo_path is not null;
select app._opsg_patch('public.maintenance_set_photo(bigint,text)'::regprocedure, array[
  '  if not (r.raised_by = auth.uid() or app.ops_in_unit(r.unit_id, ''staff'')) then raise exception ''You cannot add a photo here''; end if;',
  '  if not (r.raised_by = auth.uid() or app.ops_in_unit(r.unit_id, ''staff'')) then raise exception ''You cannot add a photo here''; end if;
  if r.status in (''closed'', ''cancelled'') then raise exception ''This request is closed''; end if;']);
-- E-L9 demo logins do not delete rooms, assets, schedules or time rules
do $$ declare t text;
begin
  foreach t in array array['facility', 'asset', 'pm_schedule', 'sla_policy'] loop
    execute format('drop trigger if exists opsg_demo_no_delete on public.%I', t);
    execute format('create trigger opsg_demo_no_delete before delete on public.%I for each row execute function app._ops_demo_guard()', t);
  end loop;
end $$;

-- ============================================================ hostel, mess, transport lows
-- L1
drop policy if exists ops_head_all on public.trip_ping;
create policy ops_head_all on public.trip_ping for select to authenticated using ((select app.ops_transport_admin()));
drop policy if exists ops_head_del on public.trip_ping;
create policy ops_head_del on public.trip_ping for delete to authenticated using ((select app.ops_transport_admin()));
drop policy if exists ops_head_all on public.bus_live;
create policy ops_head_all on public.bus_live for select to authenticated using ((select app.ops_transport_admin()));
drop policy if exists ops_head_del on public.bus_live;
create policy ops_head_del on public.bus_live for delete to authenticated using ((select app.ops_transport_admin()));
-- L2
drop policy if exists ops_group_update on public.trip;
create policy ops_group_update on public.trip for update to authenticated
  using (bus_assignment_id in (select app.ops_my_assignments('staff')) or (bus_assignment_id in (select app.ops_my_duty_assignments()) and service_date = app.school_today()))
  with check (bus_assignment_id in (select app.ops_my_assignments('staff')) or (bus_assignment_id in (select app.ops_my_duty_assignments()) and service_date = app.school_today()));
-- L4
select app._opsg_patch('public.ops_verify_bus_pass(text,bigint)'::regprocedure, array[
  '    ''pickup'', (select s.name from public.route_stop s where s.id = v_st.pickup_stop_id),', '    ''pickup'', (select s.name from public.route_stop s where s.id = v_st.pickup_stop_id and (v_desk or v_result <> ''wrong_route'')),',
  '    ''drop'', (select s.name from public.route_stop s where s.id = v_st.drop_stop_id),', '    ''drop'', (select s.name from public.route_stop s where s.id = v_st.drop_stop_id and (v_desk or v_result <> ''wrong_route'')),',
  '    ''fee_overdue'', exists (', '    ''fee_overdue'', v_desk and exists (']);
-- L6
select app._opsg_patch('public.ops_hostel_find_students(text)'::regprocedure, array[
  'select s.id, s.full_name, s.admission_no, app.opsb_class_label(s.id), h.name, r.name, a.bed_no',
  'select s.id, s.full_name, s.admission_no, app.opsb_class_label(s.id),
         case when r.id = any(v_rooms) then h.name when r.id is not null then ''Has a bed'' end, case when r.id = any(v_rooms) then r.name end, case when r.id = any(v_rooms) then a.bed_no end',
  E'declare v_q text := trim(coalesce(p_q, \'\'));', E'declare v_q text := trim(coalesce(p_q, \'\')); v_rooms bigint[] := app.opsg_my_room_ids(\'viewer\');']);
select app._opsg_patch('public.ops_mess_find_students(text)'::regprocedure, array[
  '(select h.name from public.hostel_room r join public.hostel h on h.id = r.hostel_id where r.id = app.opsb_student_room(s.id)),',
  '(select case when r.id = any(app.opsg_my_room_ids(''viewer'')) then h.name else ''Has a bed'' end from public.hostel_room r join public.hostel h on h.id = r.hostel_id where r.id = app.opsb_student_room(s.id)),']);
-- L7
select app._opsg_patch('public.ops_hostel_complaint_step(bigint,text,text,bigint)'::regprocedure, array[
  '    if p_staff is null or not exists (select 1 from public.staff where id = p_staff and school_id = c.school_id and left_on is null) then raise exception ''Choose a staff member''; end if;',
  '    if p_staff is null or not exists (select 1 from public.staff where id = p_staff and school_id = c.school_id and left_on is null) then raise exception ''Choose a staff member''; end if;
    if c.kind = ''discipline'' and not exists (select 1 from public.ops_unit_staff us join public.ops_unit u on u.id = us.unit_id
         where us.staff_id = p_staff and us.unit_role in (''head'', ''staff'') and (us.ends_on is null or us.ends_on >= app.opsb_today())
           and (u.id = app.opsb_hostel_unit(c.hostel_id) or u.parent_id = app.opsb_hostel_unit(c.hostel_id)))
       and not exists (select 1 from public.hostel h where h.id = c.hostel_id and h.warden_staff_id = p_staff) then
      raise exception ''A discipline note goes only to this hostel''''s staff'';
    end if;']);
-- L10
create or replace function app._opsg_hostel_warden_demo() returns trigger
language plpgsql set search_path = '' as $$
begin
  if app.is_demo() and new.warden_staff_id is distinct from old.warden_staff_id then raise exception 'This is a demo account, so this change is switched off.' using errcode = 'P0001'; end if;
  return new;
end $$;
revoke all on function app._opsg_hostel_warden_demo() from public, anon, authenticated;
drop trigger if exists opsg_hostel_warden_demo on public.hostel;
create trigger opsg_hostel_warden_demo before update of warden_staff_id on public.hostel for each row execute function app._opsg_hostel_warden_demo();
-- L11
select app._opsg_patch('public.mess_bill_cancel(bigint,text)'::regprocedure, array[
  '    if coalesce(v_paid, 0) > 0 then raise exception ''Something is already paid on this bill; adjust it in Fees''; end if;',
  '    if coalesce(v_paid, 0) > 0 then raise exception ''Something is already paid on this bill; adjust it in Fees''; end if;
    if exists (select 1 from public.payment_order o where o.invoice_id = b.fee_invoice_id and o.status = ''created'' and o.expires_at > now() - interval ''90 minutes'') then
      raise exception ''A family is paying this bill right now. Try again after an hour''; end if;']);

-- ============================================================ library member cards
create or replace function public.opsg_lib_member_cards(p_branch bigint, p_q text)
returns table (kind text, id bigint, name text, code text, detail text)
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); t text := left(btrim(translate(coalesce(p_q, ''), '%_\', '')), 60);
begin
  if not app.opsg_lib_unit(p_branch, 'staff') then raise exception 'Only library staff print member cards'; end if;
  if char_length(t) < 1 then return; end if;
  return query
  (select 'student'::text, s.id, s.full_name, s.admission_no, cs.label
     from public.student s
     left join lateral (select cl.name || '-' || sec.name label from public.student_enrollment e join public.section sec on sec.id = e.section_id
                         join public.class cl on cl.id = sec.class_id where e.student_id = s.id and e.status = 'active' order by e.id desc limit 1) cs on true
    where s.school_id = v_school and s.status = 'active' and s.admission_no is not null
      and (s.full_name ilike '%' || t || '%' or s.admission_no ilike t || '%' or cs.label ilike t || '%')
    order by cs.label nulls last, s.full_name limit 200)
  union all
  (select 'staff'::text, s.id, s.full_name, s.employee_code, 'Staff'
     from public.staff s
    where s.school_id = v_school and s.left_on is null and s.employee_code is not null and (s.full_name ilike '%' || t || '%' or s.employee_code ilike t || '%')
    order by s.full_name limit 60);
end $$;
revoke all on function public.opsg_lib_member_cards(bigint, text) from public, anon;
grant execute on function public.opsg_lib_member_cards(bigint, text) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
