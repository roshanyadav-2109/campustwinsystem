-- 0652 (conditions check, Operations): who may pick up a child.
-- 1. ops.pickup_person: people a parent (or the office) says may pick the child up, besides the guardians on record.
-- 2. ops.release_block: a person the principal or management says may NOT take the child (court order, custody).
--    A gate pass naming them is refused, and the gate refuses them even on an approved pass.
-- 3. Every gate pass records whether the pick-up person is a guardian, on the list, or not listed.
--    At the gate, someone not listed needs a written ID check (the scanner already asks for a reason).
-- No photos are stored (no new file storage).

create table if not exists ops.pickup_person (
  id bigint generated always as identity primary key,
  school_id bigint not null references public.school(id) on delete cascade,
  student_id bigint not null references public.student(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 2 and 80),
  relation text check (relation is null or char_length(relation) <= 40),
  phone text check (phone is null or char_length(phone) <= 16),
  active boolean not null default true,
  added_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  removed_at timestamptz
);
create index if not exists pickup_person_student on ops.pickup_person (student_id) where active;
alter table ops.pickup_person enable row level security;
drop policy if exists tenant_isolation on ops.pickup_person;
create policy tenant_isolation on ops.pickup_person as restrictive for all to authenticated
  using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()));
drop policy if exists pp_read on ops.pickup_person;
create policy pp_read on ops.pickup_person for select to authenticated
  using (app.owns_student(student_id) or (select app.is_admin_scope()) or coalesce(cardinality((select app.my_ops_unit_ids('viewer'))), 0) > 0);

create table if not exists ops.release_block (
  id bigint generated always as identity primary key,
  school_id bigint not null references public.school(id) on delete cascade,
  student_id bigint not null references public.student(id) on delete cascade,
  person_name text not null check (char_length(btrim(person_name)) between 2 and 80),
  note text check (note is null or char_length(note) <= 300),
  set_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  ended_at timestamptz,
  ended_by uuid
);
create index if not exists release_block_student on ops.release_block (student_id) where ended_at is null;
alter table ops.release_block enable row level security;
drop policy if exists tenant_isolation on ops.release_block;
create policy tenant_isolation on ops.release_block as restrictive for all to authenticated
  using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()));
drop policy if exists rb_read on ops.release_block;
create policy rb_read on ops.release_block for select to authenticated
  using ((select app.is_admin_scope()) or (select app.is_management()) or coalesce(cardinality((select app.my_ops_unit_ids('viewer'))), 0) > 0);
grant select on ops.pickup_person, ops.release_block to authenticated;
drop trigger if exists trg_log_change on ops.pickup_person;
create trigger trg_log_change after insert or delete or update on ops.pickup_person for each row execute function public.log_change('pickup_person');
drop trigger if exists trg_log_change on ops.release_block;
create trigger trg_log_change after insert or delete or update on ops.release_block for each row execute function public.log_change('release_block');

alter table ops.gate_pass add column if not exists pickup_check text check (pickup_check is null or pickup_check in ('guardian', 'listed', 'not_listed'));

create or replace function app.ops_norm_name(p text) returns text
language sql immutable set search_path = '' as $$ select lower(regexp_replace(btrim(coalesce(p, '')), '\s+', ' ', 'g')) $$;

create or replace function app.ops_release_blocked(p_student bigint, p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from ops.release_block b where b.student_id = p_student and b.ended_at is null
                   and app.ops_norm_name(b.person_name) = app.ops_norm_name(p_name));
$$;
revoke all on function app.ops_release_blocked(bigint, text) from public, anon;

create or replace function app.ops_pickup_check(p_student bigint, p_name text) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when exists (select 1 from public.guardian_student gs join public.guardian g on g.id = gs.guardian_id
                  where gs.student_id = p_student and app.ops_norm_name(g.full_name) = app.ops_norm_name(p_name)) then 'guardian'
    when exists (select 1 from ops.pickup_person p where p.student_id = p_student and p.active and app.ops_norm_name(p.name) = app.ops_norm_name(p_name)) then 'listed'
    else 'not_listed' end;
$$;
revoke all on function app.ops_pickup_check(bigint, text) from public, anon;

create or replace function app.ops_gate_pass_pickup() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.pickup_name is not distinct from old.pickup_name then
    new.pickup_check := old.pickup_check; return new;
  end if;
  if app.ops_release_blocked(new.student_id, new.pickup_name) then
    raise exception 'This person may not take the child. Please speak to the principal.';
  end if;
  new.pickup_check := app.ops_pickup_check(new.student_id, new.pickup_name);
  return new;
end $$;
revoke all on function app.ops_gate_pass_pickup() from public, anon;
drop trigger if exists trg_ops_gate_pass_pickup on ops.gate_pass;
create trigger trg_ops_gate_pass_pickup before insert or update on ops.gate_pass for each row execute function app.ops_gate_pass_pickup();

-- a parent of the child, or the office/front desk, adds or removes someone on the pick-up list
create or replace function public.ops_pickup_save(p_student bigint, p_name text, p_relation text default null, p_phone text default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint; v_school bigint := public.current_school_id();
begin
  if not exists (select 1 from public.student s where s.id = p_student and s.school_id = v_school) then raise exception 'Unknown student'; end if;
  if not ((app.my_guardian_id() is not null and app.owns_student(p_student)) or coalesce(app.is_admin_scope(), false)) then
    raise exception 'Only a parent of this student or the office can change the pick-up list';
  end if;
  if char_length(btrim(coalesce(p_name, ''))) < 2 then raise exception 'Write the person''s full name'; end if;
  if app.ops_release_blocked(p_student, p_name) then raise exception 'This person may not take the child. Please speak to the principal.'; end if;
  if (select count(*) from ops.pickup_person where student_id = p_student and active) >= 10 then raise exception 'Up to 10 people'; end if;
  if exists (select 1 from ops.pickup_person where student_id = p_student and active and app.ops_norm_name(name) = app.ops_norm_name(p_name)) then
    raise exception 'This person is already on the list';
  end if;
  insert into ops.pickup_person (school_id, student_id, name, relation, phone)
  values (v_school, p_student, left(btrim(p_name), 80), left(nullif(btrim(coalesce(p_relation, '')), ''), 40), left(nullif(btrim(coalesce(p_phone, '')), ''), 16))
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.ops_pickup_save(bigint, text, text, text) from public, anon;
grant execute on function public.ops_pickup_save(bigint, text, text, text) to authenticated;

create or replace function public.ops_pickup_remove(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare r ops.pickup_person;
begin
  select * into r from ops.pickup_person where id = p_id and school_id = public.current_school_id() and active for update;
  if r.id is null then raise exception 'Not on the list'; end if;
  if not ((app.my_guardian_id() is not null and app.owns_student(r.student_id)) or coalesce(app.is_admin_scope(), false)) then
    raise exception 'Only a parent of this student or the office can change the pick-up list';
  end if;
  update ops.pickup_person set active = false, removed_at = now() where id = r.id;
end $$;
revoke all on function public.ops_pickup_remove(bigint) from public, anon;
grant execute on function public.ops_pickup_remove(bigint) to authenticated;

-- the principal or management bars a person (or lifts the bar); always with a note
create or replace function public.ops_release_block_set(p_student bigint, p_person text, p_note text, p_end_id bigint default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint; v_school bigint := public.current_school_id();
begin
  if not (coalesce(app.is_principal_here(), false) or coalesce(app.is_management(), false)) then
    raise exception 'Only the principal or management can bar someone from taking a child';
  end if;
  if nullif(btrim(coalesce(p_note, '')), '') is null then raise exception 'Write why (for example the court order)'; end if;
  if p_end_id is not null then
    update ops.release_block set ended_at = now(), ended_by = auth.uid(), note = left(note || ' | Lifted: ' || btrim(p_note), 300)
     where id = p_end_id and school_id = v_school and ended_at is null returning id into v_id;
    if v_id is null then raise exception 'Unknown bar'; end if;
    return v_id;
  end if;
  if not exists (select 1 from public.student s where s.id = p_student and s.school_id = v_school) then raise exception 'Unknown student'; end if;
  if char_length(btrim(coalesce(p_person, ''))) < 2 then raise exception 'Write the person''s full name'; end if;
  insert into ops.release_block (school_id, student_id, person_name, note) values (v_school, p_student, left(btrim(p_person), 80), left(btrim(p_note), 300)) returning id into v_id;
  -- the person comes off the pick-up list, and any pass naming them that has not been used is cancelled
  update ops.pickup_person set active = false, removed_at = now() where student_id = p_student and active and app.ops_norm_name(name) = app.ops_norm_name(p_person);
  update ops.gate_pass set status = 'cancelled', decision_note = 'Cancelled: this person may not take the child'
   where student_id = p_student and status in ('requested', 'approved') and app.ops_norm_name(pickup_name) = app.ops_norm_name(p_person);
  return v_id;
end $$;
revoke all on function public.ops_release_block_set(bigint, text, text, bigint) from public, anon;
grant execute on function public.ops_release_block_set(bigint, text, text, bigint) to authenticated;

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
