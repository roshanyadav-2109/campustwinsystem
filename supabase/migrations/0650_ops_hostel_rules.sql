-- 0650 (conditions check, Operations): hostel rules and audit trails.
-- 1. A bed in a boys' or girls' hostel only for a student of that gender; a new stay only for an active student
--    (checked in a trigger, so the CampusTwin hostel page's direct writes obey it too).
-- 2. Audit trail (log_change) on hostel allocations, rooms, passes, the night roll and the discipline register;
--    the discipline register is never deleted (close it with the action taken).
-- 3. A home pass a school student asks for needs a parent's OK before the warden can approve it
--    (hostel_pass_step gains the step 'parent_ok'; colleges and universities are unchanged).
-- 4. A student still out after the back-by time (2 hours late) is reported once to the family and the warden.
-- 5. Mess: an approved pass the warden never stepped "left" counts as away from its leaving time once it is over.

-- 1 ---------------------------------------------------------------------------------------------------------------
create or replace function app.ops_hostel_alloc_rules() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_kind text; v_gender text; v_status text;
begin
  if tg_op = 'UPDATE' and new.room_id = old.room_id and new.student_id = old.student_id then return new; end if;
  select h.kind into v_kind from ops.hostel_room r join ops.hostel h on h.id = r.hostel_id where r.id = new.room_id;
  select s.gender, s.status into v_gender, v_status from public.student s where s.id = new.student_id;
  if tg_op = 'INSERT' and v_status is distinct from 'active' then raise exception 'This student is not active here'; end if;
  if (v_kind = 'boys' and v_gender = 'female') or (v_kind = 'girls' and v_gender = 'male') then
    raise exception 'This is a % hostel; choose a room in a % or mixed hostel', v_kind, case v_gender when 'female' then 'girls''' else 'boys''' end;
  end if;
  return new;
end $$;
revoke all on function app.ops_hostel_alloc_rules() from public, anon;
drop trigger if exists trg_ops_hostel_alloc_rules on ops.hostel_allocation;
create trigger trg_ops_hostel_alloc_rules before insert or update on ops.hostel_allocation for each row execute function app.ops_hostel_alloc_rules();

-- 2 ---------------------------------------------------------------------------------------------------------------
drop trigger if exists trg_log_change on ops.hostel_allocation;
create trigger trg_log_change after insert or delete or update on ops.hostel_allocation for each row execute function public.log_change('hostel_allocation');
drop trigger if exists trg_log_change on ops.hostel_room;
create trigger trg_log_change after insert or delete or update on ops.hostel_room for each row execute function public.log_change('hostel_room');
drop trigger if exists trg_log_change on ops.hostel_pass;
create trigger trg_log_change after insert or delete or update on ops.hostel_pass for each row execute function public.log_change('hostel_pass');
drop trigger if exists trg_log_change on ops.hostel_roll;
create trigger trg_log_change after insert or delete or update on ops.hostel_roll for each row execute function public.log_change('hostel_roll');
drop trigger if exists trg_log_change on public.discipline_incident;
create trigger trg_log_change after insert or delete or update on public.discipline_incident for each row execute function public.log_change('discipline_incident');

create or replace function app.discipline_no_delete() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- the campus or student being removed (cascade) or the database owner may still delete
  if pg_trigger_depth() > 1 or auth.uid() is null then return old; end if;
  raise exception 'A discipline record is never deleted. Close it and write the action taken (or that it was withdrawn and why).';
end $$;
revoke all on function app.discipline_no_delete() from public, anon;
drop trigger if exists trg_discipline_no_delete on public.discipline_incident;
create trigger trg_discipline_no_delete before delete on public.discipline_incident for each row execute function app.discipline_no_delete();

-- 3 ---------------------------------------------------------------------------------------------------------------
alter table ops.hostel_pass add column if not exists needs_parent boolean not null default false;
alter table ops.hostel_pass add column if not exists parent_ok_at timestamptz;
alter table ops.hostel_pass add column if not exists parent_ok_by uuid;
alter table ops.hostel_pass add column if not exists overdue_told_at timestamptz;

create or replace function app.ops_hostel_pass_rules() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.parent_ok_at := null; new.parent_ok_by := null; new.overdue_told_at := null;
    -- a school student asking for a night away from the hostel: a parent says OK first (a parent asking is the OK)
    new.needs_parent := new.kind = 'home' and not public.is_higher_ed(new.school_id) and app.my_guardian_id() is null;
    if new.needs_parent then
      perform public.notify_family(new.school_id, 'announcement', 'hpass:' || new.id || ':ask_parent', new.student_id,
        jsonb_build_object('out', to_char(new.out_at at time zone 'Asia/Kolkata', 'DD Mon HH24:MI'), 'back', to_char(new.back_by at time zone 'Asia/Kolkata', 'DD Mon HH24:MI')),
        'Home pass needs your OK', 'A home pass from {out} to {back} was asked for. Give your OK, or cancel it, in Hostel.', '/dashboard/hostel?tab=passes');
    end if;
    return new;
  end if;
  new.needs_parent := old.needs_parent;
  if old.status = 'pending' and new.status = 'approved' and old.needs_parent and new.parent_ok_at is null then
    raise exception 'Waiting for a parent''s OK. The parent is asked in CampusTwin; or the parent can ask for the pass themselves.';
  end if;
  return new;
end $$;
revoke all on function app.ops_hostel_pass_rules() from public, anon;
drop trigger if exists trg_ops_hostel_pass_rules on ops.hostel_pass;
create trigger trg_ops_hostel_pass_rules before insert or update on ops.hostel_pass for each row execute function app.ops_hostel_pass_rules();

CREATE OR REPLACE FUNCTION public.hostel_pass_step(p_id bigint, p_step text, p_note text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare p ops.hostel_pass; v_title text; v_body text;
begin
  select * into p from ops.hostel_pass where id = p_id and school_id = public.current_school_id() for update;
  if p.id is null then raise exception 'Unknown pass'; end if;
  if p_step = 'cancel' then
    if not app.owns_student(p.student_id) or p.status not in ('pending', 'approved') then raise exception 'This pass cannot be cancelled now'; end if;
    update ops.hostel_pass set status = 'cancelled' where id = p.id; return;
  end if;
  -- 0650: a parent gives the OK for a home pass a school student asked for
  if p_step = 'parent_ok' then
    if app.my_guardian_id() is null or not app.owns_student(p.student_id) then raise exception 'Only a parent of this student can give the OK'; end if;
    if p.status <> 'pending' or not coalesce(p.needs_parent, false) or p.parent_ok_at is not null then raise exception 'This pass does not need your OK now'; end if;
    update ops.hostel_pass set parent_ok_at = now(), parent_ok_by = auth.uid() where id = p.id;
    perform public.notify_safe(p.school_id, 'announcement', 'hpass:' || p.id || ':parent_ok', null, h.warden_staff_id, null,
      jsonb_build_object('who', (select full_name from public.student where id = p.student_id)), 'Parent gave the OK', 'A parent gave the OK for the home pass of {who}. See Hostel.', '/dashboard/hostel?view=passes')
    from ops.hostel h where h.id = p.hostel_id and h.warden_staff_id is not null;
    return;
  end if;
  if not app.runs_hostel(p.hostel_id) then raise exception 'Only the warden or the office can do this'; end if;
  if p_step = 'approve' and p.status = 'pending' then update ops.hostel_pass set status = 'approved', decided_by = app.my_staff_id(), decision_note = left(nullif(trim(p_note), ''), 300) where id = p.id;
    v_title := 'Hostel pass approved'; v_body := 'The hostel pass from {out} to {back} is approved.';
  elsif p_step = 'decline' and p.status = 'pending' then
    if nullif(trim(p_note), '') is null then raise exception 'Say why it is declined'; end if;
    update ops.hostel_pass set status = 'declined', decided_by = app.my_staff_id(), decision_note = left(trim(p_note), 300) where id = p.id;
    v_title := 'Hostel pass declined'; v_body := 'The hostel pass was declined: ' || trim(p_note);
  elsif p_step = 'left' and p.status = 'approved' then update ops.hostel_pass set status = 'out', left_at = now() where id = p.id;
    v_title := 'Left the hostel'; v_body := 'Left the hostel at {now}; due back by {back}.';
  elsif p_step = 'back' and p.status = 'out' then update ops.hostel_pass set status = 'back', returned_at = now() where id = p.id;
    v_title := case when now() > p.back_by then 'Back at the hostel (late)' else 'Back at the hostel' end; v_body := 'Back at the hostel at {now}.';
  else raise exception 'That step is not possible now';
  end if;
  perform public.notify_family(p.school_id, 'announcement', 'hpass:' || p.id || ':' || p_step, p.student_id,
    jsonb_build_object('out', to_char(p.out_at at time zone 'Asia/Kolkata', 'DD Mon HH24:MI'), 'back', to_char(p.back_by at time zone 'Asia/Kolkata', 'DD Mon HH24:MI'), 'now', to_char(now() at time zone 'Asia/Kolkata', 'DD Mon HH24:MI')),
    v_title, v_body, '/dashboard/hostel');
end $function$;


-- 4 ---------------------------------------------------------------------------------------------------------------
create or replace function public.ops_hostel_overdue_alerts() returns integer
language plpgsql security definer set search_path = '' as $$
declare r record; n int := 0;
begin
  for r in
    update ops.hostel_pass p set overdue_told_at = now()
     where p.status = 'out' and p.overdue_told_at is null and p.back_by < now() - interval '2 hours' and p.back_by > now() - interval '7 days'
    returning p.id, p.school_id, p.student_id, p.hostel_id, p.back_by
  loop
    perform public.notify_family(r.school_id, 'announcement', 'hpass:' || r.id || ':overdue', r.student_id,
      jsonb_build_object('back', to_char(r.back_by at time zone 'Asia/Kolkata', 'DD Mon HH24:MI')),
      'Not back at the hostel', 'Was due back at the hostel by {back} and is not back yet. Please call the warden.', '/dashboard/hostel?tab=passes');
    perform public.notify_safe(r.school_id, 'announcement', 'hpass:' || r.id || ':overdue:w', null, h.warden_staff_id, null,
      jsonb_build_object('who', (select full_name from public.student where id = r.student_id), 'back', to_char(r.back_by at time zone 'Asia/Kolkata', 'DD Mon HH24:MI')),
      'Not back: {who}', '{who} was due back by {back}. The family is told.', '/dashboard/hostel?view=passes')
    from ops.hostel h where h.id = r.hostel_id and h.warden_staff_id is not null;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.ops_hostel_overdue_alerts() from public, anon, authenticated;
select cron.unschedule('ops-hostel-overdue') where exists (select 1 from cron.job where jobname = 'ops-hostel-overdue');
select cron.schedule('ops-hostel-overdue', '*/30 * * * *', 'select public.ops_hostel_overdue_alerts()');

-- 5 ---------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.mess_close_month(p_mess bigint, p_month date)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_from date := date_trunc('month', p_month)::date; v_to date; v_days int; s ops.mess_setting; v_n int; v_school bigint := public.current_school_id();
begin
  if not app.opsb_is_mess(p_mess) then raise exception 'Unknown mess'; end if;
  if not (app.ops_in_unit(p_mess, 'head') or coalesce(app.is_finance(), false)) then raise exception 'Only the mess head, the office or finance can close a month'; end if;
  if v_from > app.opsb_today() then raise exception 'That month has not started'; end if;
  select * into s from ops.mess_setting where unit_id = p_mess;
  if s.unit_id is null then raise exception 'Set the mess rates first'; end if;
  v_to := (v_from + interval '1 month - 1 day')::date; v_days := v_to - v_from + 1;
  -- a month still running is a preview up to today (it cannot be posted until it ends)
  v_to := least(v_to, app.opsb_today());
  perform set_config('audit.quiet', 'on', true);
  -- 0422 (M1): only drafts are remade; a cancelled bill stays cancelled (and keeps the student from being billed again)
  delete from ops.mess_bill where mess_id = p_mess and month = v_from and status = 'draft';
  -- 0423: meal times inline (a function with its own search_path is called once per slot, not inlined)
  with m(meal, bit, t) as (values ('breakfast', 1, time '08:00'), ('lunch', 2, time '13:00'), ('snacks', 4, time '17:00'), ('dinner', 8, time '20:30')),
  slots as (
    select p.student_id, d::date as day, m.meal, m.bit, (d::date + m.t) at time zone 'Asia/Kolkata' at
      from ops.mess_plan p cross join lateral generate_series(greatest(p.from_date, v_from), least(coalesce(p.to_date, v_to), v_to), interval '1 day') d cross join m
     where p.mess_id = p_mess and p.from_date <= v_to and coalesce(p.to_date, v_to) >= v_from and p.meals & m.bit > 0 and s.meals & m.bit > 0),
  -- 0650: an approved pass the warden never stepped "left" counts from its leaving time once it is over
  -- 0422 (M5): the month's passes of these students once, joined by range (no function call per slot)
  away_r as materialized (
    select hp.student_id, coalesce(hp.left_at, hp.out_at) a, coalesce(hp.returned_at, case when hp.status = 'out' then greatest(hp.back_by, now()) else hp.back_by end) b
      from ops.hostel_pass hp
     where (hp.left_at is not null or (hp.status = 'approved' and hp.back_by < now())) and hp.student_id in (select p.student_id from ops.mess_plan p where p.mess_id = p_mess)
       and coalesce(hp.left_at, hp.out_at) <= (v_to + 1)::timestamp at time zone 'Asia/Kolkata'
       and coalesce(hp.returned_at, case when hp.status = 'out' then greatest(hp.back_by, now()) else hp.back_by end) >= v_from::timestamp at time zone 'Asia/Kolkata'),
  -- 0423 (M5): one pass over the slots (no materialised slot list, no per-row lookups for students with no pass)
  marked as (
    select sl.student_id, sl.day, sl.meal,
           (l.mess_id is null or l.mess_id = p_mess) and (l.status = 'present' or (coalesce(l.status, '') <> 'skipped'
             and not (sl.student_id = any(aw.ids) and exists (select 1 from away_r r where r.student_id = sl.student_id and r.a <= sl.at and r.b >= sl.at)))) eaten,
           sl.student_id = any(aw.ids) and exists (select 1 from away_r r where r.student_id = sl.student_id and r.a <= sl.at and r.b >= sl.at) away
      from slots sl
      cross join (select coalesce(array_agg(distinct student_id), '{}') ids from away_r) aw
      left join ops.mess_meal_log l on l.student_id = sl.student_id and l.on_date = sl.day and l.meal = sl.meal),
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
    select l.student_id, l.meal, count(*) n from ops.mess_meal_log l
     where l.mess_id = p_mess and l.status = 'present' and l.on_date between v_from and v_to
       and not exists (select 1 from ops.mess_plan p where p.mess_id = p_mess and p.student_id = l.student_id and p.from_date <= l.on_date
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
    select g.bill_student_id student_id, sum(g.guests * g.rate) amt, sum(g.guests)::int n from ops.mess_guest g
     where g.mess_id = p_mess and g.on_date between v_from and v_to and g.bill_student_id is not null group by 1),
  who as (select student_id from days union select student_id from meals union select student_id from guests)
  insert into ops.mess_bill (school_id, mess_id, student_id, month, meals, rebate_days, guest_amount, amount, detail)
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
   where not exists (select 1 from ops.mess_bill b where b.mess_id = p_mess and b.student_id = w.student_id and b.month = v_from);
  get diagnostics v_n = row_count;
  perform set_config('audit.quiet', 'off', true);
  perform app.ops_audit_write('mess', p_mess, 'mess_close_month', 'mess_bill', to_char(v_from, 'YYYY-MM'), null, jsonb_build_object('drafts', v_n, 'up_to', v_to));
  return v_n;
end $function$;


notify pgrst, 'reload schema';
