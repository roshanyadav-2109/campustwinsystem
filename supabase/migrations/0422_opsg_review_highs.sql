-- 0422 Eternity Operations, gap filler G (3): the High findings of ops-review1.md, and the mess month close (M1, M2, M5).
-- Every function below is replaced from its LIVE definition (1 Dec 2026) with the fix; nothing else in it changes.
--   H1   ops_hostel_checkin: the caller must be staff of that hostel (or a block of it) BEFORE any student is looked up,
--        and a non-resident gets the same answer as a resident of another block (no name).
--   H2   mess_post_bills: refuses drafts that are stale (made before the month ended, or before the latest meal, guest
--        or plan change of the month): close the month again, then post.
--   M1   mess_close_month keeps cancelled bills (only drafts are remade; a cancelled bill is never re-billed silently).
--   M2   a meal eaten at another mess is not charged by the plan's mess (it is the other mess's casual meal).
--   M5   the hostel-pass "away" test is one join over the month's passes instead of a function call per meal slot.
--   D-H1 gate passes: whoever raised a pass cannot approve it unless they are a head (office, principal, gate head);
--        decided_by is the signed-in staff member and left_at the time of the change, whatever the client sends.
--   D-H2 gate scan: only an ID card QR marks attendance or uses a gate pass. A typed admission number is a hand entry:
--        it needs a reason, is flagged, and changes neither attendance nor a pass. A code that is both an open visitor
--        badge and an admission number is refused (D-M6: scan the card). New optional argument p_reason.
--   D-H3 every library function that takes p_branch checks that it is a library unit of this campus (app.opsg_lib_unit).
--   D-H4 a library fine marked paid needs the amount received (the full fine), cannot be settled by the borrower, and is
--        audited. New optional argument p_amount.
--   E-H1 assets: write-off / disposal / loss and changes to the purchase value need the head of the unit (or of assets),
--        and are audited; assets and their history are never deleted by a session (archive by status instead).
--   E-H2 a finished work order is locked: the assignee cannot change it; costs change only by a head, with a reason,
--        audited; the request's done time is not reset; the asset's repair cost is one entry per work order (E-M2).
begin;

-- ============================================================ H1 hostel desk
create or replace function public.ops_hostel_checkin(p_hostel bigint, p_kind text, p_code text default null::text, p_student bigint default null::bigint, p_note text default null::text, p_visitor_name text default null::text, p_visitor_relation text default null::text, p_visitor_phone text default null::text)
 returns table(ok boolean, message text, student_name text, room text, pass_id bigint)
 language plpgsql security definer set search_path to ''
as $function$
declare v_stu bigint := p_student; v_room bigint; v_unit bigint; p public.hostel_pass; v_msg text; v_name text; v_room_name text;
begin
  if p_kind not in ('in', 'out', 'visitor_in', 'visitor_out') then raise exception 'Choose in, out, visitor in or visitor out'; end if;
  -- 0422 (H1): the caller first, before anyone is looked up
  if not app.opsb_sees_hostel(p_hostel, 'staff') then raise exception 'Only the hostel staff can use the hostel desk'; end if;
  if v_stu is null and nullif(trim(p_code), '') is not null then v_stu := app.opsb_resolve_student(p_code); end if;
  if p_kind in ('in', 'out') and v_stu is null then return query select false, 'No student found for that card or number', null::text, null::text, null::bigint; return; end if;
  if v_stu is not null then
    v_room := app.opsb_student_room(v_stu);
    if v_room is null or (select hostel_id from public.hostel_room where id = v_room) <> p_hostel or not app.opsb_sees_room(v_room, 'staff') then
      return query select false, 'This student does not live in your hostel or block', null::text, null::text, null::bigint; return;
    end if;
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
end $function$;

-- ============================================================ M1 / M2 / M5 mess month close
create or replace function public.mess_close_month(p_mess bigint, p_month date)
 returns integer language plpgsql security definer set search_path to ''
as $function$
declare v_from date := date_trunc('month', p_month)::date; v_to date; v_days int; s public.mess_setting; v_n int;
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
  with m(meal, bit) as (values ('breakfast', 1), ('lunch', 2), ('snacks', 4), ('dinner', 8)),
  slots as (
    select p.student_id, d::date as day, m.meal, m.bit, app.opsb_meal_at(d::date, m.meal) at
      from public.mess_plan p cross join lateral generate_series(greatest(p.from_date, v_from), least(coalesce(p.to_date, v_to), v_to), interval '1 day') d cross join m
     where p.mess_id = p_mess and p.from_date <= v_to and coalesce(p.to_date, v_to) >= v_from and p.meals & m.bit > 0 and s.meals & m.bit > 0),
  -- 0422 (M5): the month's passes of these students once, joined by range (no function call per slot)
  away_r as materialized (
    select hp.student_id, hp.left_at a, coalesce(hp.returned_at, case when hp.status = 'out' then greatest(hp.back_by, now()) else hp.back_by end) b
      from public.hostel_pass hp
     where hp.left_at is not null and hp.student_id in (select distinct student_id from slots)
       and hp.left_at <= (v_to + 1)::timestamp at time zone 'Asia/Kolkata'
       and coalesce(hp.returned_at, case when hp.status = 'out' then greatest(hp.back_by, now()) else hp.back_by end) >= v_from::timestamp at time zone 'Asia/Kolkata'),
  marked as (
    select sl.*, l.status, l.mess_id log_mess,
           exists (select 1 from away_r r where r.student_id = sl.student_id and r.a <= sl.at and r.b >= sl.at) away
      from slots sl
      left join public.mess_meal_log l on l.student_id = sl.student_id and l.on_date = sl.day and l.meal = sl.meal),
  casual as (
    select l.student_id, l.meal, count(*) n from public.mess_meal_log l
     where l.mess_id = p_mess and l.status = 'present' and l.on_date between v_from and v_to
       and not exists (select 1 from slots sl where sl.student_id = l.student_id and sl.day = l.on_date and sl.meal = l.meal)
     group by 1, 2),
  per_meal as (
    -- 0422 (M2): a meal marked at another mess is that mess's (casual) meal, not eaten here
    select x.student_id, x.meal,
           count(*) filter (where (x.log_mess is null or x.log_mess = p_mess) and (x.status = 'present' or (coalesce(x.status, '') <> 'skipped' and not x.away))) n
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
                            'guests', coalesce(g.n, 0), 'days_in_month', v_days, 'up_to', v_to)
    from who w left join meals ml on ml.student_id = w.student_id left join days d on d.student_id = w.student_id left join guests g on g.student_id = w.student_id
   where not exists (select 1 from public.mess_bill b where b.mess_id = p_mess and b.student_id = w.student_id and b.month = v_from);
  get diagnostics v_n = row_count;
  perform set_config('audit.quiet', 'off', true);
  perform app.ops_audit_write('mess', p_mess, 'mess_close_month', 'mess_bill', to_char(v_from, 'YYYY-MM'), null, jsonb_build_object('drafts', v_n, 'up_to', v_to));
  return v_n;
end $function$;

-- ============================================================ H2 posting refuses stale drafts
create or replace function public.mess_post_bills(p_month date, p_mess bigint)
 returns integer language plpgsql security definer set search_path to ''
as $function$
declare v_from date := date_trunc('month', p_month)::date; s public.mess_setting; b record; v_year bigint; v_inv bigint; n int := 0; v_title text; v_label text; v_staff bigint := app.my_staff_id();
  v_end timestamptz; v_oldest timestamptz; v_changed timestamptz;
begin
  if not app.opsb_is_mess(p_mess) then raise exception 'Unknown mess'; end if;
  if not (app.ops_in_unit(p_mess, 'head') or coalesce(app.is_finance(), false)) then raise exception 'Only the mess head, the office or finance can post mess bills'; end if;
  if (v_from + interval '1 month')::date > app.opsb_today() then raise exception 'Bills are posted after the month ends (from %)', to_char((v_from + interval '1 month')::date, 'DD Mon YYYY'); end if;
  -- 0422 (H2): only bills made after the month ended and after the last change to its meals, guests and plans
  v_end := ((v_from + interval '1 month')::date)::timestamp at time zone 'Asia/Kolkata';
  select min(created_at) into v_oldest from public.mess_bill where mess_id = p_mess and month = v_from and status = 'draft';
  if v_oldest is null then return 0; end if;
  select greatest(
           (select max(l.at) from public.mess_meal_log l where l.mess_id = p_mess and l.on_date >= v_from and l.on_date < (v_from + interval '1 month')::date),
           (select max(g.at) from public.mess_guest g where g.mess_id = p_mess and g.on_date >= v_from and g.on_date < (v_from + interval '1 month')::date),
           (select max(p.created_at) from public.mess_plan p where p.mess_id = p_mess and p.from_date < (v_from + interval '1 month')::date and coalesce(p.to_date, v_from) >= v_from))
    into v_changed;
  if v_oldest < v_end or (v_changed is not null and v_oldest < v_changed) then
    raise exception 'The draft bills are out of date (made before the month ended or before a later change). Close the month again, check, then post.';
  end if;
  select * into s from public.mess_setting where unit_id = p_mess;
  select id into v_year from public.academic_year where school_id = public.current_school_id() and is_current limit 1;
  if v_year is null then raise exception 'Set the current academic year first (Fees need it)'; end if;
  v_title := left('Mess bill ' || to_char(v_from, 'Mon YYYY'), 80);
  v_label := left('Mess (' || app.opsb_mess_name(p_mess) || ', ' || to_char(v_from, 'Mon YYYY') || ')', 80);
  -- at most 400 bills per call (about 3 s), so a big mess stays inside the 8 s statement limit; post again for the rest
  for b in select * from public.mess_bill where mess_id = p_mess and month = v_from and status = 'draft' order by id limit 400 for update loop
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
end $function$;

-- ============================================================ D-H1 gate pass rules
create or replace function public.opsd_gate_pass_rules()
 returns trigger language plpgsql security definer set search_path to ''
as $function$
declare v_admin boolean := coalesce(app.is_admin_scope(), false);
        v_gate boolean := false; v_head boolean;
begin
  if tg_op = 'INSERT' then
    new.ops_unit_id := app._opsd_unit_of(new.school_id, new.ops_unit_id, 'gate');
    new.status := 'requested'; new.decided_by := null; new.decision_note := null; new.left_at := null; new.created_at := now();
    if new.leave_at < now() - interval '1 hour' then raise exception 'The pick-up time is in the past'; end if;
    return new;
  end if;
  if new.student_id <> old.student_id or new.requested_by <> old.requested_by or new.created_at <> old.created_at then
    raise exception 'A gate pass cannot move to another student';
  end if;
  v_head := v_admin or coalesce(app.ops_in_unit(old.ops_unit_id, 'head'), false);
  v_admin := v_admin or coalesce(app.ops_in_unit(old.ops_unit_id, 'staff'), false);
  if new.ops_unit_id is distinct from old.ops_unit_id then
    if not v_admin then raise exception 'Only the desk that holds the pass can hand it to another gate'; end if;
    new.ops_unit_id := app._opsd_unit_of(new.school_id, new.ops_unit_id, 'gate');
  end if;
  if not v_admin then
    v_gate := old.status = 'approved' and new.status = 'left'
              and exists (select 1 from public.ops_unit u where u.kind = 'gate' and u.school_id = old.school_id and u.id = any(app.my_ops_unit_ids('staff')));
    if v_gate then
      new.reason := old.reason; new.pickup_name := old.pickup_name; new.pickup_relation := old.pickup_relation; new.pickup_phone := old.pickup_phone;
      new.leave_at := old.leave_at; new.decided_by := old.decided_by; new.decision_note := old.decision_note; new.left_at := now();
      return new;
    end if;
    if not (old.status = 'requested' and new.status = 'cancelled') then raise exception 'You can only cancel your request'; end if;
    new.reason := old.reason; new.pickup_name := old.pickup_name; new.pickup_relation := old.pickup_relation; new.pickup_phone := old.pickup_phone;
    new.leave_at := old.leave_at; new.decided_by := old.decided_by; new.decision_note := old.decision_note; new.left_at := old.left_at;
    return new;
  end if;
  if new.status <> old.status and not (
       (old.status = 'requested' and new.status in ('approved', 'rejected', 'cancelled'))
    or (old.status = 'approved' and new.status in ('left', 'cancelled'))) then
    raise exception 'A gate pass cannot go from % to %', old.status, new.status;
  end if;
  if old.status <> 'requested' and (new.pickup_name <> old.pickup_name or new.leave_at <> old.leave_at
       or new.pickup_phone is distinct from old.pickup_phone or new.pickup_relation is distinct from old.pickup_relation) then
    raise exception 'Who picks up and when cannot change after the decision. Cancel and raise a new one.';
  end if;
  -- 0422 (D-H1): raise and approve are different people unless a head decides; who and when come from the session
  if old.status = 'requested' and new.status in ('approved', 'rejected') then
    if not v_head and old.requested_by is not distinct from auth.uid() then
      raise exception 'Someone else must decide a pass you raised (or the gate head, the office or the principal).';
    end if;
    new.decided_by := coalesce(app.my_staff_id(), new.decided_by);
  elsif new.status = old.status then
    new.decided_by := old.decided_by;
  end if;
  if new.status = 'left' and old.status <> 'left' then new.left_at := now();
  elsif new.status = old.status then new.left_at := old.left_at;
  end if;
  return new;
end $function$;

-- ============================================================ D-H2 gate scan
drop function if exists public.ops_gate_scan(bigint, text, text, boolean);
create or replace function public.ops_gate_scan(p_unit bigint, p_code text, p_direction text, p_mark_attendance boolean default true, p_reason text default null)
 returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare v_school bigint := public.current_school_id(); v_me bigint; c text := trim(coalesce(p_code, '')); v_tok text; k record; s record; vis record;
  gp record; v_today date := (now() at time zone 'Asia/Kolkata')::date; v_msg text; v_result text := 'ok'; v_rec record; v_new text; v_late time;
  v_holiday text; v_higher boolean; v_label text; v_card_stu bigint; v_typed_stu bigint; v_reason text := left(nullif(trim(coalesce(p_reason, '')), ''), 150);
begin
  if p_direction not in ('in', 'out') then raise exception 'Choose in or out'; end if;
  if not exists (select 1 from public.ops_unit u where u.id = p_unit and u.kind = 'gate' and u.school_id = v_school) then raise exception 'Choose a gate'; end if;
  if not app.ops_in_unit(p_unit, 'staff') then raise exception 'You do not work at this gate'; end if;
  v_me := app.my_staff_id();
  if c = '' or char_length(c) > 300 then return jsonb_build_object('ok', false, 'message', 'Nothing scanned'); end if;
  select coalesce(sc.institution_type, 'school') in ('college', 'university') or sc.university_id is not null, sc.late_after into v_higher, v_late from public.school sc where sc.id = v_school;
  v_tok := lower(regexp_replace(c, '^.*/verify/', ''));

  -- 0422 (D-H2): an ID card QR is the only proof that the student is here; a typed admission number is a hand entry
  if v_tok ~ '^[a-f0-9]{32,64}$' then
    select x.student_id into v_card_stu from public.id_card x where x.verify_token = v_tok and x.school_id = v_school;
  end if;
  if v_card_stu is null then
    select st.id into v_typed_stu from public.student st where st.school_id = v_school and st.admission_no = c limit 1;
    if v_typed_stu is not null and exists (select 1 from public.visitor v where v.school_id = v_school and v.badge_no = c and v.out_at is null and v.in_at > now() - interval '20 hours') then
      return jsonb_build_object('ok', false, 'message', 'This code is both a visitor badge and an admission number. Scan the student''s card, or ask the visitor for the badge.');
    end if;
  end if;

  select st.id sid, st.full_name, st.status sstatus, st.photo_path, cd.status cstatus, e.section_id, e.academic_year_id, cl.name || '-' || sec.name cls
    into k
    from public.student st
    left join public.id_card cd on cd.student_id = st.id and cd.verify_token = v_tok
    left join public.student_enrollment e on e.student_id = st.id and e.status = 'active'
      and e.academic_year_id = (select y.id from public.academic_year y where y.school_id = st.school_id and y.is_current limit 1)
    left join public.section sec on sec.id = e.section_id left join public.class cl on cl.id = sec.class_id
   where st.school_id = v_school and st.id = coalesce(v_card_stu, v_typed_stu)
   limit 1;
  if k.sid is not null then
    v_label := left(k.full_name || coalesce(' (' || k.cls || ')', ''), 120);
    if v_card_stu is not null and k.cstatus is not null and k.cstatus <> 'active' then
      return jsonb_build_object('ok', false, 'message', 'This card was cancelled (lost or replaced)', 'name', k.full_name, 'detail', k.cls);
    end if;
    if k.sstatus <> 'active' then
      insert into public.gate_log (school_id, ops_unit_id, direction, subject, student_id, label, result, note, source, by_staff)
      values (v_school, p_unit, p_direction, 'student', k.sid, v_label, 'flagged', 'Not an active student', case when v_card_stu is null then 'manual' else 'scan' end, v_me);
      return jsonb_build_object('ok', false, 'flagged', true, 'message', 'This student is no longer enrolled', 'name', k.full_name, 'detail', k.cls);
    end if;
    if v_card_stu is null then
      if v_reason is null then
        return jsonb_build_object('ok', false, 'need_reason', true, 'name', k.full_name, 'detail', k.cls,
          'message', 'Typed admission number: write why the card was not scanned. It is written down by hand; attendance is not marked and no gate pass is used.');
      end if;
      insert into public.gate_log (school_id, ops_unit_id, direction, subject, student_id, label, result, note, source, by_staff)
      values (v_school, p_unit, p_direction, 'student', k.sid, v_label, 'flagged', left('Typed, no card: ' || v_reason, 200), 'manual', v_me);
      return jsonb_build_object('ok', true, 'flagged', true, 'name', k.full_name, 'detail', k.cls,
        'message', case when p_direction = 'out' and not v_higher then 'Written down by hand. No gate pass was used: scan the card to let the student leave on a pass.'
                        else 'Written down by hand (attendance not marked).' end);
    end if;
    if p_direction = 'in' then
      v_msg := 'In';
      if p_mark_attendance and not v_higher and k.section_id is not null then
        if extract(isodow from v_today) = 7 then v_msg := 'In (Sunday: attendance not marked)';
        else
          select e.title into v_holiday from public.event e where e.school_id = v_school and e.event_type = 'holiday'
             and v_today between e.start_date and coalesce(e.end_date, e.start_date) and e.class_id is null limit 1;
          if v_holiday is not null then v_msg := 'In (holiday: attendance not marked)';
          else
            select a.id, a.status::text st into v_rec from public.attendance_record a where a.student_id = k.sid and a.on_date = v_today and a.period is null order by a.id limit 1;
            if v_rec.id is null then
              v_new := case when v_late is not null and (now() at time zone 'Asia/Kolkata')::time > v_late then 'late' else 'present' end;
              insert into public.attendance_record (student_id, section_id, academic_year_id, on_date, status, marked_by, school_id, source)
              values (k.sid, k.section_id, k.academic_year_id, v_today, v_new::public.attendance_status, v_me, v_school, 'gate');
              v_msg := 'Marked ' || v_new;
            elsif v_rec.st = 'absent' then
              update public.attendance_record set status = 'late', marked_by = v_me where id = v_rec.id;
              v_msg := 'Was absent: now marked late';
            else
              v_msg := 'Already marked ' || v_rec.st;
            end if;
          end if;
        end if;
        insert into public.gate_scan_log (school_id, student_id, scanned_by, result, ops_unit_id) values (v_school, k.sid, v_me, v_msg, p_unit);
      end if;
      insert into public.gate_log (school_id, ops_unit_id, direction, subject, student_id, label, result, note, source, by_staff)
      values (v_school, p_unit, 'in', 'student', k.sid, v_label, 'ok', left(v_msg, 200), 'scan', v_me);
      return jsonb_build_object('ok', true, 'message', v_msg, 'name', k.full_name, 'detail', k.cls);
    end if;
    -- going out
    if v_higher then
      insert into public.gate_log (school_id, ops_unit_id, direction, subject, student_id, label, source, by_staff)
      values (v_school, p_unit, 'out', 'student', k.sid, v_label, 'scan', v_me);
      return jsonb_build_object('ok', true, 'message', 'Out', 'name', k.full_name, 'detail', k.cls);
    end if;
    select g.* into gp from public.gate_pass g
     where g.student_id = k.sid and g.school_id = v_school and g.status = 'approved'
       and (g.leave_at at time zone 'Asia/Kolkata')::date = v_today
     order by g.leave_at limit 1 for update;
    if gp.id is null then
      insert into public.gate_log (school_id, ops_unit_id, direction, subject, student_id, label, result, note, source, by_staff)
      values (v_school, p_unit, 'out', 'student', k.sid, v_label, 'flagged', 'No approved gate pass today', 'scan', v_me);
      return jsonb_build_object('ok', false, 'flagged', true, 'message', 'No approved gate pass today: stop the student and call the front desk', 'name', k.full_name, 'detail', k.cls);
    end if;
    update public.gate_pass set status = 'left', left_at = now() where id = gp.id;
    insert into public.gate_log (school_id, ops_unit_id, direction, subject, student_id, gate_pass_id, label, note, source, by_staff)
    values (v_school, p_unit, 'out', 'student', k.sid, gp.id, v_label, left('With ' || gp.pickup_name || coalesce(' (' || gp.pickup_relation || ')', ''), 200), 'scan', v_me);
    return jsonb_build_object('ok', true, 'message', 'Gate pass: leaves with ' || gp.pickup_name || coalesce(' (' || gp.pickup_relation || ')', '') || '. Parents are told.',
      'name', k.full_name, 'detail', k.cls);
  end if;

  -- a staff member
  select st.id, st.full_name, st.role::text role, st.left_on into s from public.staff st where st.school_id = v_school and st.employee_code = c limit 1;
  if s.id is not null then
    if s.left_on is not null and s.left_on <= v_today then
      insert into public.gate_log (school_id, ops_unit_id, direction, subject, staff_id, label, result, note, source, by_staff)
      values (v_school, p_unit, p_direction, 'staff', s.id, left(s.full_name, 120), 'flagged', 'Has left the institution', 'scan', v_me);
      return jsonb_build_object('ok', false, 'flagged', true, 'message', 'This person has left the institution', 'name', s.full_name);
    end if;
    insert into public.gate_log (school_id, ops_unit_id, direction, subject, staff_id, label, source, by_staff)
    values (v_school, p_unit, p_direction, 'staff', s.id, left(s.full_name, 120), 'scan', v_me);
    return jsonb_build_object('ok', true, 'message', case p_direction when 'in' then 'Staff in' else 'Staff out' end, 'name', s.full_name, 'detail', 'Staff ' || c);
  end if;

  -- a visitor badge (signed in today, not yet out)
  select v.* into vis from public.visitor v where v.school_id = v_school and v.badge_no = c and v.out_at is null
     and v.in_at > now() - interval '20 hours' order by v.in_at desc limit 1 for update;
  if vis.id is not null then
    if p_direction = 'out' then update public.visitor set out_at = now() where id = vis.id; end if;
    insert into public.gate_log (school_id, ops_unit_id, direction, subject, visitor_id, label, vehicle_no, source, by_staff)
    values (v_school, p_unit, p_direction, 'visitor', vis.id, left('Visitor ' || vis.name, 120), vis.vehicle, 'scan', v_me);
    return jsonb_build_object('ok', true, 'message', case p_direction when 'out' then 'Visitor signed out' else 'Visitor in' end, 'name', vis.name,
      'detail', coalesce('To meet ' || vis.meeting, vis.purpose));
  end if;
  return jsonb_build_object('ok', false, 'message', 'Not a student card, staff code or visitor badge of this campus');
end $function$;
revoke all on function public.ops_gate_scan(bigint, text, text, boolean, text) from public, anon;
grant execute on function public.ops_gate_scan(bigint, text, text, boolean, text) to authenticated, service_role;

-- ============================================================ D-H3 library branch functions
create or replace function app.opsg_lib_unit(p_branch bigint, p_min text default 'viewer') returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.ops_unit u where u.id = p_branch and u.kind = 'library' and u.school_id = public.current_school_id())
     and coalesce(app.ops_in_unit(p_branch, p_min), false)
$$;
revoke all on function app.opsg_lib_unit(bigint, text) from public, anon;
grant execute on function app.opsg_lib_unit(bigint, text) to authenticated, service_role;

do $do$
declare r record; d text; n int := 0;
begin
  for r in select p.oid, p.proname from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
            where ns.nspname = 'public' and p.proname in ('ops_lib_member', 'ops_lib_issue', 'ops_lib_door', 'ops_lib_rfid_import', 'ops_lib_check_start',
                                                         'ops_lib_save_rule', 'ops_lib_clear_rule', 'ops_lib_rule_of') loop
    d := pg_get_functiondef(r.oid);
    if position('app.ops_in_unit(p_branch,' in d) = 0 then raise exception 'D-H3: % has no p_branch check to replace', r.proname; end if;
    execute replace(d, 'app.ops_in_unit(p_branch,', 'app.opsg_lib_unit(p_branch,');
    n := n + 1;
  end loop;
  if n <> 8 then raise exception 'D-H3: expected 8 library functions, found %', n; end if;
end $do$;

-- ============================================================ D-H4 library fines
drop function if exists public.ops_lib_fine(bigint, text, text);
create or replace function public.ops_lib_fine(p_issue bigint, p_action text, p_note text default null::text, p_amount numeric default null)
 returns void language plpgsql security definer set search_path to ''
as $function$
declare i record; v_me bigint;
begin
  v_me := app._opsd_me();
  if p_action not in ('paid', 'waived') then raise exception 'Unknown action'; end if;
  select * into i from public.library_issue where id = p_issue and school_id = public.current_school_id() for update;
  if i.id is null then raise exception 'Unknown loan'; end if;
  if i.returned_on is null or i.fine_amount <= 0 or i.fine_paid then raise exception 'There is no fine due on this loan'; end if;
  if not app.ops_in_unit(i.library_branch_id, case p_action when 'waived' then 'head' else 'staff' end) then
    raise exception '%', case p_action when 'waived' then 'Only the branch head or the library head can waive a fine' else 'This loan belongs to another branch' end;
  end if;
  -- 0422 (D-H4): never one's own fine; paid = the full amount received, audited
  if i.staff_id is not null and i.staff_id = v_me then raise exception 'Someone else must settle a fine on your own loan'; end if;
  if p_action = 'waived' and coalesce(trim(p_note), '') = '' then raise exception 'Write why the fine is waived'; end if;
  if p_action = 'paid' and (p_amount is null or p_amount <> i.fine_amount) then
    raise exception 'Enter the amount received: the full fine of Rs %. To let part of it go, ask the branch head to waive it.', i.fine_amount;
  end if;
  update public.library_issue set fine_paid = true, fine_waived = (p_action = 'waived'), fine_settled_at = now(), fine_settled_by = v_me,
         note = left(concat_ws(' | ', nullif(note, ''), case p_action when 'waived' then 'Fine waived: ' else 'Fine paid Rs ' || i.fine_amount || case when coalesce(trim(p_note), '') <> '' then ': ' else '' end end || coalesce(trim(p_note), '')), 300)
   where id = i.id;
  perform app.ops_audit_write('library', i.library_branch_id, case p_action when 'waived' then 'fine_waived' else 'fine_paid' end, 'library_issue', i.id::text,
    case p_action when 'waived' then 'Fine waived' else 'Fine paid' end, jsonb_build_object('amount', i.fine_amount, 'received', p_amount, 'note', left(trim(p_note), 200)));
end $function$;
revoke all on function public.ops_lib_fine(bigint, text, text, numeric) from public, anon;
grant execute on function public.ops_lib_fine(bigint, text, text, numeric) to authenticated, service_role;

-- ============================================================ E-H1 assets
create or replace function app._opsg_asset_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if pg_trigger_depth() > 1 or auth.uid() is null then return old; end if;  -- the campus being removed, or the database owner
    raise exception 'Assets are never deleted: write it off or mark it disposed or lost (its history stays).';
  end if;
  if auth.uid() is null then return new; end if;
  if new.status in ('written_off', 'disposed', 'lost') and new.status is distinct from old.status then
    if not (app.ops_in_unit(old.unit_id, 'head') or app.ops_manages('assets')) then
      raise exception 'Only the head of this unit or of assets can write off, dispose of or mark an asset lost.';
    end if;
    perform app.ops_audit_write('assets', old.unit_id, 'asset_' || new.status, 'asset', old.id::text, left(old.code || ' ' || old.name, 160),
      jsonb_build_object('from', old.status, 'value', old.purchase_value));
  end if;
  if old.status in ('written_off', 'disposed', 'lost') and new.status is distinct from old.status
     and not (app.ops_in_unit(old.unit_id, 'head') or app.ops_manages('assets')) then
    raise exception 'Only the head of this unit or of assets can bring back a written-off asset.';
  end if;
  if new.purchase_value is distinct from old.purchase_value and old.purchase_value is not null then
    if not (app.ops_in_unit(old.unit_id, 'head') or app.ops_manages('assets')) then
      raise exception 'Only the head of this unit or of assets can change the purchase value.';
    end if;
    perform app.ops_audit_write('assets', old.unit_id, 'asset_revalued', 'asset', old.id::text, left(old.code || ' ' || old.name, 160),
      jsonb_build_object('from', old.purchase_value, 'to', new.purchase_value));
  end if;
  return new;
end $$;
revoke all on function app._opsg_asset_guard() from public, anon, authenticated;
drop trigger if exists opsg_asset_guard on public.asset;
create trigger opsg_asset_guard before update or delete on public.asset for each row execute function app._opsg_asset_guard();
revoke delete on public.asset from authenticated;
revoke delete, update on public.asset_event from authenticated;
-- a new asset cannot start out written off
drop policy if exists asset_write on public.asset;
drop policy if exists opsg_asset_insert on public.asset;
create policy opsg_asset_insert on public.asset for insert to authenticated
  with check (unit_id = any ((select app.my_ops_unit_ids('staff'))::bigint[]) and status not in ('written_off', 'disposed', 'lost'));
drop policy if exists opsg_asset_update on public.asset;
create policy opsg_asset_update on public.asset for update to authenticated
  using (unit_id = any ((select app.my_ops_unit_ids('staff'))::bigint[])) with check (unit_id = any ((select app.my_ops_unit_ids('staff'))::bigint[]));

-- ============================================================ E-H2 / E-M2 work orders
create or replace function public.work_order_update(p_wo bigint, p_status text default null::text, p_note text default null::text, p_labour_cost numeric default null::numeric, p_vendor_cost numeric default null::numeric)
 returns void language plpgsql security definer set search_path to ''
as $function$
declare w record; r record; v_desk boolean; v_tech boolean; v_status text; v_head boolean; v_cost numeric;
begin
  select * into w from public.work_order where id = p_wo and school_id = public.current_school_id() for update;
  if not found then raise exception 'Work order not found'; end if;
  v_desk := app.ops_in_unit(w.unit_id, 'staff');
  v_head := app.ops_in_unit(w.unit_id, 'head');
  v_tech := w.assignee_staff_id is not null and w.assignee_staff_id = app.my_staff_id();
  if not (v_desk or v_tech) then raise exception 'This work order is not yours'; end if;
  -- 0422 (E-H2): a finished order is locked for the assignee; its costs change only by a head, with a reason
  if w.status in ('done', 'cancelled') and not v_desk then raise exception 'This work order is finished'; end if;
  if w.status = 'done' and ((p_labour_cost is not null and p_labour_cost is distinct from w.labour_cost) or (p_vendor_cost is not null and p_vendor_cost is distinct from w.vendor_cost)) then
    if not v_head then raise exception 'The costs of a finished work order are locked. The head of the zone can correct them, with a reason.'; end if;
    if coalesce(btrim(p_note), '') = '' then raise exception 'Write why the costs are corrected'; end if;
    perform app.ops_audit_write('facilities', w.unit_id, 'work_cost_corrected', 'work_order', w.id::text, left(w.title, 160),
      jsonb_build_object('labour', jsonb_build_array(w.labour_cost, coalesce(p_labour_cost, w.labour_cost)), 'vendor', jsonb_build_array(w.vendor_cost, coalesce(p_vendor_cost, w.vendor_cost)), 'note', left(p_note, 200)));
  end if;
  v_status := coalesce(p_status, w.status);
  if v_status not in ('open', 'assigned', 'in_progress', 'on_hold', 'done', 'cancelled') then raise exception 'Unknown status'; end if;
  if v_status = 'cancelled' and not v_desk then raise exception 'Only the facilities team cancels work'; end if;
  if (p_labour_cost is not null and p_labour_cost < 0) or (p_vendor_cost is not null and p_vendor_cost < 0) then raise exception 'Costs cannot be negative'; end if;
  update public.work_order set status = v_status,
         started_at = case when v_status in ('in_progress', 'done') then coalesce(started_at, now()) else started_at end,
         finished_at = case when v_status = 'done' then coalesce(finished_at, now()) when v_status <> 'done' then null end,
         labour_cost = coalesce(p_labour_cost, labour_cost), vendor_cost = coalesce(p_vendor_cost, vendor_cost),
         notes = case when nullif(btrim(coalesce(p_note, '')), '') is null then notes else left(coalesce(notes || E'\n', '') || btrim(p_note), 2000) end
   where id = w.id;
  if w.request_id is not null and v_status is distinct from w.status then
    select * into r from public.maintenance_request where id = w.request_id for update;
    update public.maintenance_request set
      status = case v_status when 'in_progress' then 'in_progress' when 'on_hold' then 'on_hold' when 'done' then 'done'
                             when 'cancelled' then 'new' when 'assigned' then 'assigned' else status end,
      done_at = case when v_status = 'done' then coalesce(done_at, now()) else null end
     where id = r.id and status not in ('closed', 'cancelled');
    if v_status = 'done' and w.status <> 'done' then
      if r.raised_staff_id is not null then
        perform public.notify_safe(r.school_id, 'maintenance', 'mr-done:' || r.id || ':' || w.id, null, r.raised_staff_id, null, '{}'::jsonb,
          'Fixed: ' || left(r.title, 80), 'The problem you reported (' || left(r.title, 100) || ') is marked done. If it is not fixed, reopen it in Facilities.', '/dashboard/facilities');
      elsif r.raised_student_id is not null then
        perform public.notify_safe(r.school_id, 'maintenance', 'mr-done:' || r.id || ':' || w.id, null, null, r.raised_student_id, '{}'::jsonb,
          'Fixed: ' || left(r.title, 80), 'The problem you reported (' || left(r.title, 100) || ') is marked done. If it is not fixed, reopen it in Facilities.', '/dashboard/facilities');
      end if;
    end if;
  end if;
  -- the asset's history records the repair or service: one entry per work order, its cost kept current (E-M2)
  if w.asset_id is not null and (v_status = 'done' and (w.status <> 'done' or p_labour_cost is not null or p_vendor_cost is not null)) then
    v_cost := nullif(coalesce(coalesce(p_labour_cost, w.labour_cost), 0) + coalesce(coalesce(p_vendor_cost, w.vendor_cost), 0), 0);
    update public.asset_event set cost = v_cost where work_order_id = w.id and kind in ('service', 'repair');
    if not found then
      insert into public.asset_event (school_id, asset_id, kind, cost, work_order_id, note, by_staff_id)
      values (w.school_id, w.asset_id, case when w.pm_schedule_id is not null then 'service' else 'repair' end, v_cost, w.id, left(w.title, 1000), app.my_staff_id());
    end if;
    if w.status <> 'done' then update public.asset set status = 'in_use' where id = w.asset_id and status = 'under_repair'; end if;
  end if;
  if v_status = 'cancelled' and w.status <> 'cancelled' then perform app.ops_audit_write('facilities', w.unit_id, 'work_cancelled', 'work_order', w.id::text, left(w.title, 160), jsonb_build_object('note', p_note)); end if;
  perform app._fac_log(w.school_id, w.request_id, w.id,
    case v_status when 'in_progress' then 'Work started' when 'on_hold' then 'On hold' when 'done' then case when w.status = 'done' then 'Costs corrected' else 'Done' end
                  when 'cancelled' then 'Work order cancelled' when 'assigned' then 'Reopened' else 'Updated' end, p_note);
end $function$;

notify pgrst, 'reload schema';
commit;
