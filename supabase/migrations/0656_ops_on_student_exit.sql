-- 0656 (conditions check, Operations): Operations reacts when a student leaves (student-status contract, 0620).
-- On a public.student_exit row of kind 'left' or 'graduated' (TC, campus transfer, dropout, expulsion, death,
-- convocation, passing out), on the leaving date:
--   hostel: the open stay ends, a stay starting later is removed; pending or approved hostel passes are cancelled;
--   mess: the open plan ends, a plan starting later is removed; pending sick-meal requests are cancelled;
--   transport: the rider row is switched off and the bus pass revoked;
--   library: reservations are cancelled (the next person in line is promoted); open loans and fines stay as dues;
--   gate: early pick-up passes not yet used are cancelled.
-- Each step is guarded on its own so a problem never blocks the status change (warning only).
-- The gate tells a suspended student apart from one who left.

create or replace function ops.ops_on_student_exit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  create temp table if not exists _ops_exit (student_id bigint primary key, on_date date) on commit drop;
  truncate pg_temp._ops_exit;
  insert into pg_temp._ops_exit (student_id, on_date)
  select n.student_id, max(coalesce(n.on_date, (now() at time zone 'Asia/Kolkata')::date)) from new_rows n where n.kind in ('left', 'graduated') group by n.student_id;
  if not exists (select 1 from pg_temp._ops_exit) then return null; end if;

  begin
    delete from ops.hostel_allocation a using pg_temp._ops_exit x where a.student_id = x.student_id and a.from_date > x.on_date;
    update ops.hostel_allocation a set to_date = x.on_date from pg_temp._ops_exit x
     where a.student_id = x.student_id and a.from_date <= x.on_date and (a.to_date is null or a.to_date > x.on_date);
    update ops.hostel_pass p set status = 'cancelled', decision_note = left(coalesce(p.decision_note || ' | ', '') || 'Cancelled: the student left', 300)
      from pg_temp._ops_exit x where p.student_id = x.student_id and p.status in ('pending', 'approved');
  exception when others then raise warning 'ops_on_student_exit hostel: %', sqlerrm;
  end;
  begin
    delete from ops.mess_plan p using pg_temp._ops_exit x where p.student_id = x.student_id and p.from_date > x.on_date;
    update ops.mess_plan p set to_date = x.on_date from pg_temp._ops_exit x
     where p.student_id = x.student_id and p.from_date <= x.on_date and (p.to_date is null or p.to_date > x.on_date);
    update ops.mess_sick_meal m set status = 'cancelled' from pg_temp._ops_exit x where m.student_id = x.student_id and m.status in ('requested', 'accepted');
  exception when others then raise warning 'ops_on_student_exit mess: %', sqlerrm;
  end;
  begin
    update ops.student_transport t set is_active = false from pg_temp._ops_exit x where t.student_id = x.student_id and t.is_active;
    update ops.bus_pass b set status = 'revoked', revoked_at = now() from pg_temp._ops_exit x where b.student_id = x.student_id and b.status = 'active';
  exception when others then raise warning 'ops_on_student_exit transport: %', sqlerrm;
  end;
  begin
    for r in update ops.library_hold h set status = 'cancelled' from pg_temp._ops_exit x
              where h.student_id = x.student_id and h.status in ('waiting', 'ready') returning h.book_id loop
      perform app.promote_hold(r.book_id);
    end loop;
  exception when others then raise warning 'ops_on_student_exit library: %', sqlerrm;
  end;
  begin
    update ops.gate_pass g set status = 'cancelled', decision_note = left(coalesce(g.decision_note || ' | ', '') || 'Cancelled: the student left', 300)
      from pg_temp._ops_exit x where g.student_id = x.student_id and g.status = 'requested';
  exception when others then raise warning 'ops_on_student_exit gate: %', sqlerrm;
  end;
  return null;
exception when others then
  raise warning 'ops_on_student_exit: %', sqlerrm;
  return null;
end $$;
revoke all on function ops.ops_on_student_exit() from public, anon, authenticated;
drop trigger if exists ops_on_student_exit on public.student_exit;
create trigger ops_on_student_exit after insert on public.student_exit referencing new table as new_rows
  for each statement execute function ops.ops_on_student_exit();

CREATE OR REPLACE FUNCTION public.ops_gate_scan(p_unit bigint, p_code text, p_direction text, p_mark_attendance boolean DEFAULT true, p_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_school bigint := public.current_school_id(); v_me bigint; c text := trim(coalesce(p_code, '')); v_tok text; k record; s record; vis record;
  gp record; v_today date := (now() at time zone 'Asia/Kolkata')::date; v_msg text; v_result text := 'ok'; v_rec record; v_new text; v_late time;
  v_holiday text; v_higher boolean; v_label text; v_card_stu bigint; v_typed_stu bigint; v_reason text := left(nullif(trim(coalesce(p_reason, '')), ''), 150);
begin
  if p_direction not in ('in', 'out') then raise exception 'Choose in or out'; end if;
  if not exists (select 1 from ops.ops_unit u where u.id = p_unit and u.kind = 'gate' and u.school_id = v_school) then raise exception 'Choose a gate'; end if;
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
    if v_typed_stu is not null and exists (select 1 from ops.visitor v where v.school_id = v_school and v.badge_no = c and v.out_at is null and v.in_at > now() - interval '20 hours') then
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
      insert into ops.gate_log (school_id, ops_unit_id, direction, subject, student_id, label, result, note, source, by_staff)
      values (v_school, p_unit, p_direction, 'student', k.sid, v_label, 'flagged', 'Not an active student', case when v_card_stu is null then 'manual' else 'scan' end, v_me);
      -- 0656: a suspended student is told apart from one who left
      if k.sstatus = 'suspended' then
        return jsonb_build_object('ok', false, 'flagged', true, 'name', k.full_name, 'detail', k.cls,
          'message', 'Suspended' || coalesce(' until ' || to_char((select st.suspended_until from public.student st where st.id = k.sid), 'DD Mon YYYY'), '') || ': do not let in; call the office');
      end if;
      return jsonb_build_object('ok', false, 'flagged', true, 'message', 'This student is no longer enrolled', 'name', k.full_name, 'detail', k.cls);
    end if;
    if v_card_stu is null then
      if v_reason is null then
        return jsonb_build_object('ok', false, 'need_reason', true, 'name', k.full_name, 'detail', k.cls,
          'message', 'Typed admission number: write why the card was not scanned. It is written down by hand; attendance is not marked and no gate pass is used.');
      end if;
      insert into ops.gate_log (school_id, ops_unit_id, direction, subject, student_id, label, result, note, source, by_staff)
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
            select a.id, a.status::text st into v_rec from acad.attendance_record a where a.student_id = k.sid and a.on_date = v_today and a.period is null order by a.id limit 1;
            if v_rec.id is null then
              v_new := case when v_late is not null and (now() at time zone 'Asia/Kolkata')::time > v_late then 'late' else 'present' end;
              insert into acad.attendance_record (student_id, section_id, academic_year_id, on_date, status, marked_by, school_id, source)
              values (k.sid, k.section_id, k.academic_year_id, v_today, v_new::public.attendance_status, v_me, v_school, 'gate');
              v_msg := 'Marked ' || v_new;
            elsif v_rec.st = 'absent' then
              update acad.attendance_record set status = 'late', marked_by = v_me where id = v_rec.id;
              v_msg := 'Was absent: now marked late';
            else
              v_msg := 'Already marked ' || v_rec.st;
            end if;
          end if;
        end if;
        insert into ops.gate_scan_log (school_id, student_id, scanned_by, result, ops_unit_id) values (v_school, k.sid, v_me, v_msg, p_unit);
      end if;
      insert into ops.gate_log (school_id, ops_unit_id, direction, subject, student_id, label, result, note, source, by_staff)
      values (v_school, p_unit, 'in', 'student', k.sid, v_label, 'ok', left(v_msg, 200), 'scan', v_me);
      return jsonb_build_object('ok', true, 'message', v_msg, 'name', k.full_name, 'detail', k.cls);
    end if;
    -- going out
    if v_higher then
      insert into ops.gate_log (school_id, ops_unit_id, direction, subject, student_id, label, source, by_staff)
      values (v_school, p_unit, 'out', 'student', k.sid, v_label, 'scan', v_me);
      return jsonb_build_object('ok', true, 'message', 'Out', 'name', k.full_name, 'detail', k.cls);
    end if;
    select g.* into gp from ops.gate_pass g
     where g.student_id = k.sid and g.school_id = v_school and g.status = 'approved'
       and (g.leave_at at time zone 'Asia/Kolkata')::date = v_today and now() >= g.leave_at - interval '1 hour'
     order by g.leave_at limit 1 for update;
    if gp.id is null then
      insert into ops.gate_log (school_id, ops_unit_id, direction, subject, student_id, label, result, note, source, by_staff)
      values (v_school, p_unit, 'out', 'student', k.sid, v_label, 'flagged', 'No approved gate pass today', 'scan', v_me);
      return jsonb_build_object('ok', false, 'flagged', true, 'message', 'No approved gate pass today: stop the student and call the front desk', 'name', k.full_name, 'detail', k.cls);
    end if;
    -- 0652: a person the principal barred never takes the child; someone not on the pick-up list needs an ID check written down
    if app.ops_release_blocked(k.sid, gp.pickup_name) then
      insert into ops.gate_log (school_id, ops_unit_id, direction, subject, student_id, gate_pass_id, label, result, note, source, by_staff)
      values (v_school, p_unit, 'out', 'student', k.sid, gp.id, v_label, 'flagged', left('Refused: ' || gp.pickup_name || ' may not take this child', 200), 'scan', v_me);
      return jsonb_build_object('ok', false, 'flagged', true, 'name', k.full_name, 'detail', k.cls,
        'message', 'STOP: ' || gp.pickup_name || ' may not take this child. Keep the child here and call the principal.');
    end if;
    if coalesce(gp.pickup_check, 'not_listed') = 'not_listed' and v_reason is null then
      return jsonb_build_object('ok', false, 'need_reason', true, 'name', k.full_name, 'detail', k.cls,
        'message', gp.pickup_name || ' is NOT on the pick-up list. Check their photo ID and call a parent, then write what you checked.');
    end if;
    update ops.gate_pass set status = 'left', left_at = now() where id = gp.id;
    insert into ops.gate_log (school_id, ops_unit_id, direction, subject, student_id, gate_pass_id, label, note, source, by_staff)
    values (v_school, p_unit, 'out', 'student', k.sid, gp.id, v_label, left('With ' || gp.pickup_name || coalesce(' (' || gp.pickup_relation || ')', '') || coalesce('; checked: ' || v_reason, ''), 200), 'scan', v_me);
    return jsonb_build_object('ok', true, 'message', 'Gate pass: leaves with ' || gp.pickup_name || coalesce(' (' || gp.pickup_relation || ')', '') || '. Parents are told.',
      'name', k.full_name, 'detail', k.cls);
  end if;

  -- a staff member
  select st.id, st.full_name, st.role::text role, st.left_on into s from public.staff st where st.school_id = v_school and st.employee_code = c limit 1;
  if s.id is not null then
    if s.left_on is not null and s.left_on <= v_today then
      insert into ops.gate_log (school_id, ops_unit_id, direction, subject, staff_id, label, result, note, source, by_staff)
      values (v_school, p_unit, p_direction, 'staff', s.id, left(s.full_name, 120), 'flagged', 'Has left the institution', 'scan', v_me);
      return jsonb_build_object('ok', false, 'flagged', true, 'message', 'This person has left the institution', 'name', s.full_name);
    end if;
    insert into ops.gate_log (school_id, ops_unit_id, direction, subject, staff_id, label, source, by_staff)
    values (v_school, p_unit, p_direction, 'staff', s.id, left(s.full_name, 120), 'scan', v_me);
    return jsonb_build_object('ok', true, 'message', case p_direction when 'in' then 'Staff in' else 'Staff out' end, 'name', s.full_name, 'detail', 'Staff ' || c);
  end if;

  -- a visitor badge (signed in today, not yet out)
  select v.* into vis from ops.visitor v where v.school_id = v_school and v.badge_no = c and v.out_at is null
     and v.in_at > now() - interval '20 hours' order by v.in_at desc limit 1 for update;
  if vis.id is not null then
    if p_direction = 'out' then update ops.visitor set out_at = now() where id = vis.id; end if;
    insert into ops.gate_log (school_id, ops_unit_id, direction, subject, visitor_id, label, vehicle_no, source, by_staff)
    values (v_school, p_unit, p_direction, 'visitor', vis.id, left('Visitor ' || vis.name, 120), vis.vehicle, 'scan', v_me);
    return jsonb_build_object('ok', true, 'message', case p_direction when 'out' then 'Visitor signed out' else 'Visitor in' end, 'name', vis.name,
      'detail', coalesce('To meet ' || vis.meeting, vis.purpose));
  end if;
  return jsonb_build_object('ok', false, 'message', 'Not a student card, staff code or visitor badge of this campus');
end $function$;


notify pgrst, 'reload schema';
