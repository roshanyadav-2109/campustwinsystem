-- 0423 Eternity Operations, gap filler G (4): ops-review1.md M4, L12, M7, M8, and the owner's decision on L8 / D-L9.
--   M4 / L12 ops_file_note / ops_file_used: a session may queue a delete, or clear an upload mark, only for a key of a
--        unit it works in (key ops/<campus>/<area>/<unit>/...; unit 0 = area-wide, needs write on the area).
--   M7   the GPS endpoint's per-address limit is kept in the database (public.opsg_gps_ingest, service role only):
--        240 calls a minute per address, and an address that sent 20 unknown secrets in a minute is refused.
--   M8   hostel row rules are set-based: arrays of my hostels / rooms / students computed once per statement
--        (app.opsg_my_hostel_ids, opsg_runs_hostel_ids, opsg_my_room_ids, opsg_my_student_ids, opsg_mess_student_ids).
--   L8   (owner, 1 Dec 2026) management reads hostel records but not discipline notes and not the hostel visitor book;
--   D-L9 nor visitor phone / ID details at the gate: visitor rows are read at staff level (management and other read-only
--        heads get public.opsg_visitors_brief: names, purpose and times only).
begin;

-- ============================================================ M4 / L12 file queue scoping
create or replace function app.opsg_key_mine(p_key text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare m text[]; v_unit bigint;
begin
  m := regexp_match(coalesce(p_key, ''), '^ops/([0-9]+)/([a-z_]+)/([0-9]+)/[A-Za-z0-9._-]+$');
  if m is null or m[1]::bigint <> public.current_school_id() then return false; end if;
  v_unit := m[3]::bigint;
  if v_unit = 0 then return app.ops_admin() or app.ops_manages(m[2]); end if;
  return app.ops_in_unit(v_unit, 'staff') or app.ops_admin();
end $$;
revoke all on function app.opsg_key_mine(text) from public, anon, authenticated;

create or replace function public.ops_file_note(p_key text, p_kind text default 'delete', p_error text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id();
begin
  if v_school is null or cardinality(app.ops_roles()) = 0 then return; end if;
  if p_key is null or p_key !~ ('^ops/' || v_school || '/[a-z_]+/[0-9]+/[A-Za-z0-9._-]+$') then raise exception 'Unsafe storage key'; end if;
  -- 0423 (M4): a delete only for a key of a unit I work in
  if coalesce(p_kind, 'delete') <> 'upload' and not app.opsg_key_mine(p_key) then raise exception 'That file is not in a unit you work in'; end if;
  insert into public.ops_file_purge (school_id, key, kind, last_error, next_at)
  values (v_school, p_key, case when p_kind = 'upload' then 'upload' else 'delete' end, left(p_error, 300),
          case when p_kind = 'upload' then now() + interval '24 hours' else now() end)
  on conflict (school_id, key) do update set kind = case when excluded.kind = 'delete' then 'delete' else public.ops_file_purge.kind end,
     last_error = coalesce(excluded.last_error, public.ops_file_purge.last_error), next_at = least(public.ops_file_purge.next_at, excluded.next_at);
end $$;

create or replace function public.ops_file_used(p_key text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id();
begin
  if v_school is null or cardinality(app.ops_roles()) = 0 then return; end if;
  if not app.opsg_key_mine(p_key) then return; end if;  -- 0423 (L12)
  delete from public.ops_file_purge where school_id = v_school and key = p_key and kind = 'upload';
end $$;

-- ============================================================ M7 GPS address limit in the database
create unlogged table if not exists public.ops_gps_ip (
  ip        text primary key,
  win_start timestamptz not null default now(),
  n         int not null default 0,
  misses    int not null default 0
);
alter table public.ops_gps_ip enable row level security;
revoke all on public.ops_gps_ip from public, anon, authenticated;
grant all on public.ops_gps_ip to service_role;

create or replace function public.opsg_gps_ingest(p_token text, p_rows jsonb, p_ip text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_ip text := left(coalesce(nullif(btrim(p_ip), ''), '?'), 64); r record; j jsonb;
begin
  insert into public.ops_gps_ip as g (ip, win_start, n, misses) values (v_ip, now(), 1, 0)
  on conflict (ip) do update set
    n = case when g.win_start < now() - interval '1 minute' then 1 else g.n + 1 end,
    misses = case when g.win_start < now() - interval '1 minute' then 0 else g.misses end,
    win_start = case when g.win_start < now() - interval '1 minute' then now() else g.win_start end
  returning g.n, g.misses into r;
  if r.n > 240 or r.misses >= 20 then return jsonb_build_object('status', 'rate'); end if;
  j := public.ingest_bus_ping(p_token, p_rows, p_ip);
  if j ->> 'status' = 'unknown' then update public.ops_gps_ip set misses = misses + 1 where ip = v_ip; end if;
  if random() < 0.002 then delete from public.ops_gps_ip where win_start < now() - interval '1 hour'; end if;
  return j;
end $$;
revoke all on function public.opsg_gps_ingest(text, jsonb, text) from public, anon, authenticated;
grant execute on function public.opsg_gps_ingest(text, jsonb, text) to service_role;

-- ============================================================ M8 set-based hostel scope
-- hostels I run (office/principal, the CampusTwin warden, staff of the hostel unit): app.runs_hostel as an array
create or replace function app.opsg_runs_hostel_ids() returns bigint[]
language sql stable security definer set search_path = '' as $$
  with me as (select app.my_staff_id() s, public.current_school_id() sc, coalesce(app.is_admin_scope(), false) adm, app.my_ops_unit_ids('staff') u)
  select coalesce(array_agg(h.id), '{}') from public.hostel h, me
   where h.school_id = me.sc and (me.adm or (me.s is not null and h.warden_staff_id = me.s)
         or exists (select 1 from public.ops_unit x where x.kind = 'hostel' and x.legacy_ref = h.id and x.school_id = h.school_id and x.id = any(me.u)))
$$;
-- hostels I see at a level (app.opsb_sees_hostel as an array: the hostel unit or one of its blocks)
create or replace function app.opsg_my_hostel_ids(p_min text default 'viewer') returns bigint[]
language sql stable security definer set search_path = '' as $$
  with u as (select app.my_ops_unit_ids(p_min) ids, app.opsg_runs_hostel_ids() runs)
  select coalesce(array_agg(distinct h.id), '{}') from public.hostel h, u
   where h.school_id = public.current_school_id()
     and (h.id = any(u.runs)
          or exists (select 1 from public.ops_unit x where x.kind = 'hostel' and x.legacy_ref = h.id and x.school_id = h.school_id
                      and (x.id = any(u.ids) or exists (select 1 from public.ops_unit b where b.kind = 'block' and b.parent_id = x.id and b.active and b.id = any(u.ids)))))
$$;
-- rooms I see (app.opsb_sees_room as an array)
create or replace function app.opsg_my_room_ids(p_min text default 'viewer') returns bigint[]
language sql stable security definer set search_path = '' as $$
  with u as (select app.my_ops_unit_ids(p_min) ids, app.opsg_runs_hostel_ids() runs)
  select coalesce(array_agg(r.id), '{}') from public.hostel_room r, u
   where r.school_id = public.current_school_id()
     and (r.hostel_id = any(u.runs)
          or coalesce(r.block_unit_id, (select x.id from public.ops_unit x where x.kind = 'hostel' and x.legacy_ref = r.hostel_id and x.school_id = r.school_id order by x.id limit 1)) = any(u.ids))
$$;
-- students living today in rooms I see
create or replace function app.opsg_my_student_ids(p_min text default 'viewer') returns bigint[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct a.student_id), '{}') from public.hostel_allocation a
   cross join (select app.opsg_my_room_ids(p_min) ids) r
   where a.school_id = public.current_school_id() and a.room_id = any(r.ids)
     and a.from_date <= app.opsb_today() and (a.to_date is null or a.to_date >= app.opsb_today())
$$;
-- students on (recent) plans of messes I see
create or replace function app.opsg_mess_student_ids() returns bigint[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct p.student_id), '{}') from public.mess_plan p
   cross join (select app.my_ops_unit_ids('viewer') ids) u
   where p.school_id = public.current_school_id() and (p.to_date is null or p.to_date >= app.opsb_today() - 31)
     and p.mess_id = any(u.ids)
$$;
revoke all on function app.opsg_runs_hostel_ids(), app.opsg_my_hostel_ids(text), app.opsg_my_room_ids(text), app.opsg_my_student_ids(text), app.opsg_mess_student_ids() from public, anon;
grant execute on function app.opsg_runs_hostel_ids(), app.opsg_my_hostel_ids(text), app.opsg_my_room_ids(text), app.opsg_my_student_ids(text), app.opsg_mess_student_ids() to authenticated, service_role;

drop policy if exists opsb_read on public.hostel;
create policy opsb_read on public.hostel for select to authenticated using (id = any ((select app.opsg_my_hostel_ids('viewer'))::bigint[]));
drop policy if exists opsb_read on public.hostel_room;
create policy opsb_read on public.hostel_room for select to authenticated using (id = any ((select app.opsg_my_room_ids('viewer'))::bigint[]));
drop policy if exists opsb_read on public.hostel_allocation;
create policy opsb_read on public.hostel_allocation for select to authenticated using (room_id = any ((select app.opsg_my_room_ids('viewer'))::bigint[]));
-- L8: discipline notes and the hostel visitor book need staff level (management and other read-only heads do not see them)
drop policy if exists hc_read on public.hostel_complaint;
create policy hc_read on public.hostel_complaint for select to authenticated using (
  (unit_id = any ((select app.my_ops_unit_ids('viewer'))::bigint[]) and (kind <> 'discipline' or unit_id = any ((select app.my_ops_unit_ids('staff'))::bigint[])))
  or hostel_id = any ((select app.opsg_runs_hostel_ids())::bigint[])
  or (kind <> 'discipline' and student_id is not null and student_id in (select app.my_owned_students())));
drop policy if exists hcl_read on public.hostel_checkin_log;
create policy hcl_read on public.hostel_checkin_log for select to authenticated using (
  (unit_id = any ((select app.my_ops_unit_ids('viewer'))::bigint[]) and (kind in ('in', 'out') or unit_id = any ((select app.my_ops_unit_ids('staff'))::bigint[])))
  or hostel_id = any ((select app.opsg_runs_hostel_ids())::bigint[])
  or (kind in ('in', 'out') and student_id in (select app.my_owned_students())));
drop policy if exists hmp_read on public.hostel_mess_preference;
create policy hmp_read on public.hostel_mess_preference for select to authenticated using (
  student_id in (select app.my_owned_students()) or student_id = any ((select app.opsg_my_student_ids('viewer'))::bigint[]));
drop policy if exists hmp_mess_read on public.hostel_mess_preference;
create policy hmp_mess_read on public.hostel_mess_preference for select to authenticated using (student_id = any ((select app.opsg_mess_student_ids())::bigint[]));
drop policy if exists msm_read on public.mess_sick_meal;
create policy msm_read on public.mess_sick_meal for select to authenticated using (
  mess_id = any ((select app.my_ops_unit_ids('viewer'))::bigint[]) or student_id in (select app.my_owned_students())
  or student_id = any ((select app.opsg_my_student_ids('viewer'))::bigint[]));
-- CampusTwin's own pass and roll rules, same meaning, evaluated once per statement
drop policy if exists hp_read on public.hostel_pass;
create policy hp_read on public.hostel_pass for select to authenticated using (
  student_id in (select app.my_owned_students()) or hostel_id = any ((select app.opsg_runs_hostel_ids())::bigint[]));
drop policy if exists hr_read on public.hostel_roll;
create policy hr_read on public.hostel_roll for select to authenticated using (
  student_id in (select app.my_owned_students()) or hostel_id = any ((select app.opsg_runs_hostel_ids())::bigint[]));

-- ============================================================ D-L9 visitor details at staff level only
-- CampusTwin's own management_read (0249) went too: management now gets the brief list below (owner, 1 Dec 2026)
drop policy if exists management_read on public.visitor;
drop policy if exists opsd_unit_read on public.visitor;
create policy opsd_unit_read on public.visitor for select to authenticated using (ops_unit_id = any ((select app.my_ops_unit_ids('staff'))::bigint[]));

-- read-only heads (management...): the visitor list without phone, ID proof or vehicle
create or replace function public.opsg_visitors_brief(p_unit bigint, p_from timestamptz default null)
returns table (id bigint, name text, purpose text, meeting text, badge_no text, in_at timestamptz, out_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select v.id, v.name, v.purpose, v.meeting, v.badge_no, v.in_at, v.out_at from public.visitor v
   where v.school_id = public.current_school_id() and v.ops_unit_id = p_unit and app.ops_in_unit(p_unit, 'viewer')
     and (v.in_at >= coalesce(p_from, now() - interval '1 day') or (v.out_at is null and v.in_at > now() - interval '7 days'))
   order by v.in_at desc limit 500
$$;
revoke all on function public.opsg_visitors_brief(bigint, timestamptz) from public, anon;
grant execute on function public.opsg_visitors_brief(bigint, timestamptz) to authenticated, service_role;

-- ============================================================ M5 month close at 3,000 students (measured 9.6 s before, see report)
create or replace function public.mess_close_month(p_mess bigint, p_month date)
 returns integer language plpgsql security definer set search_path to ''
as $function$
declare v_from date := date_trunc('month', p_month)::date; v_to date; v_days int; s public.mess_setting; v_n int; v_school bigint := public.current_school_id();
begin
  if not app.opsb_is_mess(p_mess) then raise exception 'Unknown mess'; end if;
  if not (app.ops_in_unit(p_mess, 'head') or coalesce(app.is_finance(), false)) then raise exception 'Only the mess head, the office or finance can close a month'; end if;
  if v_from > app.opsb_today() then raise exception 'That month has not started'; end if;
  select * into s from public.mess_setting where unit_id = p_mess;
  if s.unit_id is null then raise exception 'Set the mess rates first'; end if;
  v_to := (v_from + interval '1 month - 1 day')::date; v_days := v_to - v_from + 1;
  -- a month still running is a preview up to today (it cannot be posted until it ends)
  v_to := least(v_to, app.opsb_today());
  perform set_config('audit.quiet', 'on', true);
  -- 0422 (M1): only drafts are remade; a cancelled bill stays cancelled (and keeps the student from being billed again)
  delete from public.mess_bill where mess_id = p_mess and month = v_from and status = 'draft';
  -- 0423: meal times inline (a function with its own search_path is called once per slot, not inlined)
  with m(meal, bit, t) as (values ('breakfast', 1, time '08:00'), ('lunch', 2, time '13:00'), ('snacks', 4, time '17:00'), ('dinner', 8, time '20:30')),
  slots as (
    select p.student_id, d::date as day, m.meal, m.bit, (d::date + m.t) at time zone 'Asia/Kolkata' at
      from public.mess_plan p cross join lateral generate_series(greatest(p.from_date, v_from), least(coalesce(p.to_date, v_to), v_to), interval '1 day') d cross join m
     where p.mess_id = p_mess and p.from_date <= v_to and coalesce(p.to_date, v_to) >= v_from and p.meals & m.bit > 0 and s.meals & m.bit > 0),
  -- 0422 (M5): the month's passes of these students once, joined by range (no function call per slot)
  away_r as materialized (
    select hp.student_id, hp.left_at a, coalesce(hp.returned_at, case when hp.status = 'out' then greatest(hp.back_by, now()) else hp.back_by end) b
      from public.hostel_pass hp
     where hp.left_at is not null and hp.student_id in (select p.student_id from public.mess_plan p where p.mess_id = p_mess)
       and hp.left_at <= (v_to + 1)::timestamp at time zone 'Asia/Kolkata'
       and coalesce(hp.returned_at, case when hp.status = 'out' then greatest(hp.back_by, now()) else hp.back_by end) >= v_from::timestamp at time zone 'Asia/Kolkata'),
  -- 0423 (M5): one pass over the slots (no materialised slot list, no per-row lookups for students with no pass)
  marked as (
    select sl.student_id, sl.day, sl.meal,
           (l.mess_id is null or l.mess_id = p_mess) and (l.status = 'present' or (coalesce(l.status, '') <> 'skipped'
             and not (sl.student_id = any(aw.ids) and exists (select 1 from away_r r where r.student_id = sl.student_id and r.a <= sl.at and r.b >= sl.at)))) eaten,
           sl.student_id = any(aw.ids) and exists (select 1 from away_r r where r.student_id = sl.student_id and r.a <= sl.at and r.b >= sl.at) away
      from slots sl
      cross join (select coalesce(array_agg(distinct student_id), '{}') ids from away_r) aw
      left join public.mess_meal_log l on l.student_id = sl.student_id and l.on_date = sl.day and l.meal = sl.meal),
  per_day as (
    select x.student_id, x.day, bool_and(x.away) all_away,
           count(*) filter (where x.eaten and x.meal = 'breakfast') nb, count(*) filter (where x.eaten and x.meal = 'lunch') nl,
           count(*) filter (where x.eaten and x.meal = 'snacks') ns, count(*) filter (where x.eaten and x.meal = 'dinner') nd
      from marked x group by 1, 2),
  days as (
    select pd.student_id, count(*)::int plan_days, count(*) filter (where pd.all_away)::int away_days,
           sum(pd.nb) nb, sum(pd.nl) nl, sum(pd.ns) ns, sum(pd.nd) nd
      from per_day pd group by 1),
  casual as (
    select l.student_id, l.meal, count(*) n from public.mess_meal_log l
     where l.mess_id = p_mess and l.status = 'present' and l.on_date between v_from and v_to
       and not exists (select 1 from public.mess_plan p where p.mess_id = p_mess and p.student_id = l.student_id and p.from_date <= l.on_date
                         and coalesce(p.to_date, l.on_date) >= l.on_date and p.meals & (case l.meal when 'breakfast' then 1 when 'lunch' then 2 when 'snacks' then 4 else 8 end) > 0
                         and s.meals & (case l.meal when 'breakfast' then 1 when 'lunch' then 2 when 'snacks' then 4 else 8 end) > 0)
     group by 1, 2),
  -- 0422 (M2): a meal marked at another mess is that mess's (casual) meal, not eaten here (eaten above)
  per_meal as (
    select d.student_id, q.meal, q.n from days d
      cross join lateral (values ('breakfast', d.nb), ('lunch', d.nl), ('snacks', d.ns), ('dinner', d.nd)) q(meal, n)
    union all select c.student_id, c.meal, c.n from casual c),
  meals as (
    select student_id, sum(n)::int total,
           sum(n * case meal when 'breakfast' then s.rate_breakfast when 'lunch' then s.rate_lunch when 'snacks' then s.rate_snacks else s.rate_dinner end) amt,
           jsonb_object_agg(meal, n) filter (where n > 0) by_meal
      from (select student_id, meal, sum(n) n from per_meal group by 1, 2) q group by 1),
  guests as (
    select g.bill_student_id student_id, sum(g.guests * g.rate) amt, sum(g.guests)::int n from public.mess_guest g
     where g.mess_id = p_mess and g.on_date between v_from and v_to and g.bill_student_id is not null group by 1),
  who as (select student_id from days union select student_id from meals union select student_id from guests)
  insert into public.mess_bill (school_id, mess_id, student_id, month, meals, rebate_days, guest_amount, amount, detail)
  select v_school, p_mess, w.student_id, v_from, coalesce(ml.total, 0),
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
                            'guests', coalesce(g.n, 0), 'days_in_month', v_days, 'up_to', v_to)
    from who w left join meals ml on ml.student_id = w.student_id left join days d on d.student_id = w.student_id left join guests g on g.student_id = w.student_id
   where not exists (select 1 from public.mess_bill b where b.mess_id = p_mess and b.student_id = w.student_id and b.month = v_from);
  get diagnostics v_n = row_count;
  perform set_config('audit.quiet', 'off', true);
  perform app.ops_audit_write('mess', p_mess, 'mess_close_month', 'mess_bill', to_char(v_from, 'YYYY-MM'), null, jsonb_build_object('drafts', v_n, 'up_to', v_to));
  return v_n;
end $function$;


notify pgrst, 'reload schema';
commit;
