-- 0620 Student status foundation (conditions check, admission/leaving owner). Contract:
-- eternity-plans/conditions/student-status-contract.md.
-- New statuses (suspended, completed_pending, discontinued, expelled, deceased), leaving reasons, suspension dates,
-- one log/hook table public.student_exit written for EVERY status change, the leave/return/suspend/complete actions,
-- Promotion "graduated" only from the final class and never for higher ed, convocation graduates completed_pending.
begin;

-- ============================================================ columns and the status set
alter table public.student drop constraint if exists student_status_chk;
alter table public.student add constraint student_status_chk check (status in
  ('active', 'suspended', 'completed_pending', 'transferred', 'discontinued', 'expelled', 'deceased', 'alumni'));
alter table public.student add column if not exists left_reason text,
  add column if not exists suspended_from date,
  add column if not exists suspended_until date,
  add column if not exists suspension_note text;
alter table public.student drop constraint if exists student_left_reason_chk;
alter table public.student add constraint student_left_reason_chk check (left_reason is null or left_reason in
  ('transfer', 'campus_transfer', 'migration', 'dropout', 'long_absence', 'cancelled', 'rusticated', 'expelled', 'deceased', 'graduated', 'passed_out', 'other'));
alter table public.student drop constraint if exists student_suspension_chk;
alter table public.student add constraint student_suspension_chk check (
  (suspended_from is null) = (suspended_until is null) and (suspended_until is null or suspended_until >= suspended_from)
  and (suspension_note is null or char_length(suspension_note) <= 200));
create index if not exists idx_student_suspension on public.student (suspended_until) where suspended_until is not null;
create index if not exists idx_student_school_status on public.student (school_id, status);

alter table public.class add column if not exists exit_class boolean not null default false;

-- existing leavers get a reason (once)
set local audit.quiet = 'on';
update public.student set left_reason = case
    when status = 'alumni' then case when exists (select 1 from public.school sc where sc.id = student.school_id and sc.institution_type = 'school' and sc.university_id is null) then 'passed_out' else 'graduated' end
    when exit_remark like 'Transferred to %' then 'campus_transfer' else 'transfer' end
  where status in ('alumni', 'transferred') and left_reason is null;
set local audit.quiet = 'off';

-- ============================================================ helpers
create or replace function app.student_on_roll(p_status text) returns boolean
language sql immutable set search_path = '' as $$ select p_status in ('active', 'suspended', 'completed_pending') $$;
create or replace function app.student_left_statuses() returns text[]
language sql immutable set search_path = '' as $$ select array['transferred', 'discontinued', 'expelled', 'deceased', 'alumni'] $$;
grant execute on function app.student_on_roll(text), app.student_left_statuses() to authenticated, service_role;

-- ============================================================ the hook table
create table if not exists public.student_exit (
  id bigint generated always as identity primary key,
  school_id bigint not null references public.school(id),
  student_id bigint not null references public.student(id) on delete cascade,
  kind text not null check (kind in ('left', 'graduated', 'returned', 'suspended', 'suspension_ended', 'completed_pending')),
  from_status text not null, to_status text not null,
  reason text, on_date date not null, note text check (note is null or char_length(note) <= 300),
  dues jsonb, by_staff bigint, by_user uuid, at timestamptz not null default now());
create index if not exists idx_student_exit_student on public.student_exit (student_id, id desc);
create index if not exists idx_student_exit_school on public.student_exit (school_id, at desc);
alter table public.student_exit enable row level security;
drop policy if exists student_exit_read on public.student_exit;
create policy student_exit_read on public.student_exit for select to authenticated
  using (school_id = public.current_school_id() and (coalesce(app.is_admin_scope(), false) or coalesce(app.is_head(), false) or coalesce(app.is_management(), false) or coalesce(app.is_erp_coordinator(), false)));
revoke all on public.student_exit from public, anon, authenticated;
grant select on public.student_exit to authenticated;

-- BEFORE: fill the reason and date on leaving; clear them on return
create or replace function app.student_status_fill() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.status is not distinct from old.status then return new; end if;
  if new.status = any (app.student_left_statuses()) then
    if new.left_reason is null or new.left_reason is not distinct from old.left_reason then
      new.left_reason := case new.status
        when 'alumni' then 'graduated'
        when 'transferred' then case when new.exit_remark like 'Transferred to %' then 'campus_transfer' else 'transfer' end
        when 'expelled' then 'expelled' when 'deceased' then 'deceased' else 'other' end;
    end if;
    new.left_on := coalesce(new.left_on, (now() at time zone 'Asia/Kolkata')::date);
    new.suspended_from := null; new.suspended_until := null; new.suspension_note := null;
  elsif old.status = any (app.student_left_statuses()) then
    new.left_on := null; new.left_reason := null; new.exit_remark := null;
  end if;
  if new.status = 'completed_pending' then new.suspended_from := null; new.suspended_until := null; new.suspension_note := null; end if;
  return new;
end $$;
drop trigger if exists trg_student_status_fill on public.student;
create trigger trg_student_status_fill before update of status on public.student for each row execute function app.student_status_fill();

-- AFTER (statement): one student_exit row per change, close the class place, revoke the ID card
create or replace function app.student_exit_log() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_today date := (now() at time zone 'Asia/Kolkata')::date; v_staff bigint; v_user uuid;
begin
  if not exists (select 1 from new_rows n join old_rows o on o.id = n.id where n.status is distinct from o.status) then return null; end if;
  begin v_user := auth.uid(); v_staff := case when v_user is null then null else app.my_staff_id() end; exception when others then v_staff := null; end;
  insert into public.student_exit (school_id, student_id, kind, from_status, to_status, reason, on_date, note, by_staff, by_user)
  select n.school_id, n.id,
         case when n.status = 'alumni' then 'graduated'
              when n.status = any (app.student_left_statuses()) then 'left'
              when n.status = 'suspended' then 'suspended'
              when n.status = 'completed_pending' then 'completed_pending'
              when o.status = 'suspended' then 'suspension_ended'
              else 'returned' end,
         o.status, n.status, n.left_reason, coalesce(n.left_on, case when n.status = 'suspended' then n.suspended_from end, v_today),
         left(coalesce(n.exit_remark, case when n.status = 'suspended' then n.suspension_note end), 300), v_staff, v_user
  from new_rows n join old_rows o on o.id = n.id where n.status is distinct from o.status;
  -- off the roll ('transferred' = off the roll that year): the current year, the year running on the leaving day and later
  -- years. Promotion sets student.keep_current so the finished year stays as history.
  update public.student_enrollment e set status = 'transferred'
    from new_rows n join old_rows o on o.id = n.id, public.academic_year y
   where e.student_id = n.id and y.id = e.academic_year_id and e.status = 'active'
     and n.status is distinct from o.status and n.status in ('transferred', 'discontinued', 'expelled', 'deceased', 'completed_pending')
     and (y.start_date > coalesce(n.left_on, v_today) or coalesce(n.left_on, v_today) between y.start_date and y.end_date
          or (y.is_current and coalesce(current_setting('student.keep_current', true), '') <> 'on'));
  update public.id_card c set status = 'revoked', revoke_reason = 'Left the institution'
    from new_rows n join old_rows o on o.id = n.id
   where c.student_id = n.id and c.status = 'active' and n.status is distinct from o.status and n.status = any (app.student_left_statuses());
  return null;
end $$;
drop trigger if exists zz_student_exit_log on public.student;
create trigger zz_student_exit_log after update on public.student referencing old table as old_rows new table as new_rows
  for each statement execute function app.student_exit_log();

-- class teachers cannot change the new columns either (LIVE body + new columns)
create or replace function app.guard_student_ct_update() returns trigger
language plpgsql set search_path to 'public', 'pg_temp' as $function$
begin
  if app.ct_edit_restricted() and (
       new.id           is distinct from old.id
    or new.admission_no is distinct from old.admission_no
    or new.status       is distinct from old.status
    or new.left_on      is distinct from old.left_on
    or new.exit_remark  is distinct from old.exit_remark
    or new.left_reason  is distinct from old.left_reason
    or new.suspended_from is distinct from old.suspended_from
    or new.suspended_until is distinct from old.suspended_until
    or new.suspension_note is distinct from old.suspension_note
    or new.created_at   is distinct from old.created_at
  ) then
    raise exception 'Only the school office can change the admission number or school status'
      using errcode = '42501';
  end if;
  return new;
end $function$;

-- ============================================================ actions
create or replace function app.student_actor_ok() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(app.is_admin_scope(), false) or coalesce(app.is_head(), false) or coalesce(app.is_erp_coordinator(), false) $$;

create or replace function public.student_leave(p_student bigint, p_reason text, p_on date default null, p_note text default null, p_confirm_dues boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); s public.student; v_status text; v_on date; v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_dues jsonb; v_list text; v_head boolean := coalesce(app.is_head(), false); v_note text := left(nullif(btrim(coalesce(p_note, '')), ''), 200);
begin
  if not app.student_actor_ok() then raise exception 'Only the office or the head can mark a student as left'; end if;
  v_status := case p_reason when 'transfer' then 'transferred' when 'migration' then 'transferred'
    when 'dropout' then 'discontinued' when 'long_absence' then 'discontinued' when 'cancelled' then 'discontinued'
    when 'rusticated' then 'discontinued' when 'other' then 'discontinued' when 'expelled' then 'expelled' when 'deceased' then 'deceased' end;
  if v_status is null then raise exception 'Choose why the student is leaving'; end if;
  if p_reason in ('expelled', 'rusticated') and not v_head then raise exception 'Only the head can expel or rusticate a student'; end if;
  if p_reason in ('expelled', 'rusticated', 'other') and v_note is null then raise exception 'Give a short note: the order number or the reason'; end if;
  select * into s from public.student where id = p_student and school_id = v_school for update;
  if s.id is null then raise exception 'Unknown student'; end if;
  if not app.student_on_roll(s.status) then raise exception 'This student is not on the rolls now'; end if;
  v_on := coalesce(p_on, v_today);
  if v_on > v_today then raise exception 'The leaving date cannot be in the future'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('source', d.source, 'amount', d.amount, 'note', d.note)), '[]'::jsonb),
         string_agg(d.source || ': ' || coalesce(d.note, '') || case when coalesce(d.amount, 0) > 0 then ' (Rs ' || d.amount || ')' else '' end, '; ')
    into v_dues, v_list from app.student_open_dues(array[s.id]) d;
  if jsonb_array_length(v_dues) > 0 and p_reason <> 'deceased' then
    if not coalesce(p_confirm_dues, false) then raise exception 'Open dues: %. Confirm to mark the student as left anyway.', left(v_list, 300); end if;
    if public.is_higher_ed(v_school) and not v_head then raise exception 'Dues are open (%). Only the head can let the student leave before they are cleared.', left(v_list, 200); end if;
  end if;
  update public.student set status = v_status, left_on = v_on, left_reason = p_reason,
         exit_remark = left(coalesce(v_note, initcap(replace(p_reason, '_', ' '))), 200) where id = s.id;
  update public.student_exit set dues = v_dues where id = (select max(x.id) from public.student_exit x where x.student_id = s.id);
  if p_reason <> 'deceased' then
    begin
      perform public.notify_family(v_school, 'leave_decision', 'left:' || s.id || ':' || v_on, s.id, jsonb_build_object(), 'Left the institution',
        s.full_name || ' is marked as left from ' || to_char(v_on, 'DD Mon YYYY') || '. Please contact the office for the transfer certificate'
        || case when jsonb_array_length(v_dues) > 0 then ' and the dues still open.' else '.' end, '/dashboard');
    exception when others then null; end;
  end if;
  return jsonb_build_object('status', v_status, 'left_on', v_on, 'dues', v_dues);
end $$;

create or replace function public.student_return(p_student bigint, p_note text default null, p_section bigint default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); s public.student; v_year bigint; v_en bigint;
begin
  if not app.student_actor_ok() then raise exception 'Only the office or the head can bring a student back'; end if;
  select * into s from public.student where id = p_student and school_id = v_school for update;
  if s.id is null then raise exception 'Unknown student'; end if;
  if s.status in ('active', 'suspended') then raise exception 'This student is already on the rolls'; end if;
  if s.status in ('deceased', 'expelled') and not coalesce(app.is_head(), false) then raise exception 'Only the head can undo this'; end if;
  if exists (select 1 from acad.convocation_entry e where e.student_id = s.id and e.graduated_at is not null) then
    raise exception 'This student graduated at a convocation; the record stays as it is'; end if;
  if exists (select 1 from public.student_transfer t where t.from_student = s.id) then
    raise exception 'This record moved to another campus by a transfer; reverse the transfer instead'; end if;
  select id into v_year from public.academic_year where school_id = v_school and is_current;
  if v_year is null then raise exception 'There is no current year'; end if;
  if p_section is not null and not exists (select 1 from public.section where id = p_section and school_id = v_school) then raise exception 'Choose a section here'; end if;
  select id into v_en from public.student_enrollment where student_id = s.id and academic_year_id = v_year;
  if v_en is null and p_section is null then raise exception 'Choose the class section for this year'; end if;
  if v_en is null then
    insert into public.student_enrollment (school_id, student_id, academic_year_id, section_id, status) values (v_school, s.id, v_year, p_section, 'active');
  else
    update public.student_enrollment set status = 'active', section_id = coalesce(p_section, section_id) where id = v_en;
  end if;
  update public.student set status = 'active' where id = s.id;
  update public.student_exit set note = left(nullif(btrim(coalesce(p_note, '')), ''), 300) where id = (select max(x.id) from public.student_exit x where x.student_id = s.id) and nullif(btrim(coalesce(p_note, '')), '') is not null;
  return jsonb_build_object('status', 'active');
end $$;

create or replace function public.student_suspend(p_student bigint, p_from date, p_until date, p_note text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); s public.student; v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if not (coalesce(app.is_admin_scope(), false) or coalesce(app.is_head(), false)) then raise exception 'Only the head or the office can suspend a student'; end if;
  if p_from is null or p_until is null or p_until < p_from then raise exception 'Give the first and last day of the suspension'; end if;
  if p_until < v_today then raise exception 'The suspension has to end today or later'; end if;
  if p_until - p_from > 365 then raise exception 'A suspension can be at most a year'; end if;
  if nullif(btrim(coalesce(p_note, '')), '') is null then raise exception 'Give the reason or the order number'; end if;
  select * into s from public.student where id = p_student and school_id = v_school for update;
  if s.id is null then raise exception 'Unknown student'; end if;
  if s.status not in ('active', 'suspended') then raise exception 'Only a student on the rolls can be suspended'; end if;
  update public.student set suspended_from = p_from, suspended_until = p_until, suspension_note = left(btrim(p_note), 200),
         status = case when p_from <= v_today then 'suspended' else 'active' end where id = s.id;
  return jsonb_build_object('status', case when p_from <= v_today then 'suspended' else 'active' end, 'from', p_from, 'until', p_until);
end $$;

create or replace function public.student_suspend_end(p_student bigint, p_note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); s public.student;
begin
  if not (coalesce(app.is_admin_scope(), false) or coalesce(app.is_head(), false)) then raise exception 'Only the head or the office can end a suspension'; end if;
  select * into s from public.student where id = p_student and school_id = v_school for update;
  if s.id is null or s.suspended_from is null then raise exception 'This student has no suspension'; end if;
  update public.student set status = case when status = 'suspended' then 'active' else status end, suspended_from = null, suspended_until = null, suspension_note = null where id = s.id;
  update public.student_exit set note = left(nullif(btrim(coalesce(p_note, '')), ''), 300) where id = (select max(x.id) from public.student_exit x where x.student_id = s.id and x.kind = 'suspension_ended' and x.at = now()) and nullif(btrim(coalesce(p_note, '')), '') is not null;
  return jsonb_build_object('status', 'active');
end $$;

create or replace function public.student_mark_completed(p_ids bigint[], p_note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_bad int; n int;
begin
  if not public.is_higher_ed(v_school) then raise exception 'Only colleges and universities use this'; end if;
  if not (coalesce(app.grad_admin(), false) or coalesce(app.is_admin_scope(), false)) then raise exception 'Only the Registrar, the Controller of Examinations, the head or the office can do this'; end if;
  if coalesce(cardinality(p_ids), 0) = 0 then return jsonb_build_object('marked', 0); end if;
  if cardinality(p_ids) > 5000 then raise exception 'At most 5,000 students at a time'; end if;
  select count(*) into v_bad from unnest(p_ids) x left join public.student s on s.id = x and s.school_id = v_school
   where s.id is null or s.status not in ('active', 'suspended');
  if v_bad > 0 then raise exception '% of these students are not studying here now', v_bad; end if;
  update public.student set status = 'completed_pending' where id = any (p_ids) and school_id = v_school;
  get diagnostics n = row_count;
  if nullif(btrim(coalesce(p_note, '')), '') is not null then
    update public.student_exit set note = left(btrim(p_note), 300) where student_id = any (p_ids) and kind = 'completed_pending' and at = now();
  end if;
  return jsonb_build_object('marked', n);
end $$;

-- daily: start due suspensions, end finished ones
create or replace function public.student_status_daily() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_today date := (now() at time zone 'Asia/Kolkata')::date; a int; b int;
begin
  update public.student set status = 'suspended' where status = 'active' and suspended_from <= v_today and suspended_until >= v_today;
  get diagnostics a = row_count;
  update public.student set status = case when status = 'suspended' then 'active' else status end, suspended_from = null, suspended_until = null, suspension_note = null
   where suspended_until < v_today;
  get diagnostics b = row_count;
  return jsonb_build_object('started', a, 'ended', b);
end $$;
select cron.unschedule(jobid) from cron.job where jobname = 'student-status-daily';
select cron.schedule('student-status-daily', '35 18 * * *', 'select public.student_status_daily()');

revoke all on function public.student_leave(bigint, text, date, text, boolean), public.student_return(bigint, text, bigint),
  public.student_suspend(bigint, date, date, text), public.student_suspend_end(bigint, text), public.student_mark_completed(bigint[], text),
  public.student_status_daily(), app.student_actor_ok(), app.student_exit_log(), app.student_status_fill() from public, anon;
grant execute on function public.student_leave(bigint, text, date, text, boolean), public.student_return(bigint, text, bigint),
  public.student_suspend(bigint, date, date, text), public.student_suspend_end(bigint, text), public.student_mark_completed(bigint[], text) to authenticated;
grant execute on function app.student_actor_ok() to authenticated;
revoke all on function public.student_status_daily() from authenticated;

-- ============================================================ existing functions (LIVE bodies, changed lines only)
create or replace function app.grad_batch_students(p_batch bigint) returns bigint[]
language sql stable security definer set search_path = '' as $function$
  select coalesce(array_agg(distinct e.student_id), '{}')
  from acad.graduation_batch b
  join public.section sec on sec.class_id = b.class_id
  join public.student_enrollment e on e.section_id = sec.id and e.academic_year_id = b.academic_year_id
  join public.student st on st.id = e.student_id and st.status in ('active', 'suspended', 'completed_pending', 'alumni')
  where b.id = p_batch;
$function$;

create or replace function app.on_rolls_or_passed_out(p_student bigint, p_year bigint) returns boolean
language sql stable security definer set search_path = '' as $function$
  select exists (select 1 from public.student_enrollment e where e.student_id = p_student and e.academic_year_id = p_year and e.status = 'active')
      or exists (select 1 from public.student st where st.id = p_student and st.status in ('alumni', 'completed_pending'));
$function$;

create or replace function public.mark_convocation_graduated(p_conv bigint) returns integer
language plpgsql security definer set search_path to '' as $function$
declare v_school bigint := public.current_school_id(); c acad.convocation; n int; v_staff bigint := app.my_staff_id();
begin
  if not app.grad_admin() then raise exception 'Only the Registrar, the Controller of Examinations or the head mark students graduated'; end if;
  select * into c from acad.convocation where id = p_conv and school_id = v_school for update;
  if c.id is null then raise exception 'Unknown convocation'; end if;
  if c.status <> 'final' then raise exception 'Make the roll final first'; end if;
  perform set_config('audit.quiet', 'on', true);
  insert into acad.promotion (school_id, student_id, from_year_id, to_year_id, from_section_id, outcome, decided_by)
  select v_school, e.student_id, b.academic_year_id, ny.id, en.section_id, 'graduated', v_staff
  from acad.convocation_entry e
  join acad.graduation_batch b on b.id = e.batch_id
  join public.academic_year y on y.id = b.academic_year_id
  cross join lateral (select y2.id from public.academic_year y2 where y2.school_id = v_school and y2.start_date > y.start_date order by y2.start_date limit 1) ny
  left join public.student_enrollment en on en.student_id = e.student_id and en.academic_year_id = b.academic_year_id
  where e.convocation_id = p_conv and e.graduated_at is null
  on conflict (student_id, to_year_id) do nothing;
  -- 0620: students on the rolls in any form (active, suspended, studies over with backlogs now cleared) graduate
  update public.student s set status = 'alumni', left_on = c.held_on, left_reason = 'graduated',
         exit_remark = left('Graduated: ' || e.degree_title || coalesce(' (' || e.division || ')', ''), 200)
    from acad.convocation_entry e
   where e.convocation_id = p_conv and e.graduated_at is null and s.id = e.student_id and s.status in ('active', 'suspended', 'completed_pending');
  update acad.convocation_entry set graduated_at = now() where convocation_id = p_conv and graduated_at is null;
  get diagnostics n = row_count;
  update acad.convocation set status = 'done', graduated_at = now() where id = p_conv;
  perform set_config('audit.quiet', 'off', true);
  perform app.grad_audit(v_school, 'changed', 'Convocation', p_conv, c.title || ': ' || n || ' student' || case when n = 1 then '' else 's' end || ' graduated', array['status']);
  return n;
end $function$;

create or replace function public.commit_promotion(p_from_year bigint, p_to_year bigint, p_rows jsonb) returns integer
language plpgsql security definer set search_path to '' as $function$
declare r jsonb; cnt int := 0; v_school bigint := public.current_school_id();
        v_student bigint; v_outcome text; v_to_section bigint; v_from_section bigint; v_roll smallint; v_status text; v_prev text;
        v_to_start date; v_school_ed boolean; v_final boolean; v_secs bigint[] := '{}'; v_name text;
begin
  if not app.is_admin_scope() then raise exception 'not authorized'; end if;
  if exists (select 1 from public.academic_year where id in (p_from_year, p_to_year) and school_id is distinct from v_school) then
    raise exception 'not authorized';
  end if;
  select start_date into v_to_start from public.academic_year where id = p_to_year;
  select sc.institution_type = 'school' and sc.university_id is null into v_school_ed from public.school sc where sc.id = v_school;
  perform set_config('student.keep_current', 'on', true);

  for r in select * from jsonb_array_elements(p_rows) loop
    v_student   := (r->>'student_id')::bigint;
    v_outcome   := r->>'outcome';
    v_to_section := nullif(r->>'to_section_id','')::bigint;
    select st.status, st.full_name into v_status, v_name from public.student st where st.id = v_student and st.school_id = v_school;
    if v_status is null then raise exception 'not authorized'; end if;
    select section_id, roll_no into v_from_section, v_roll
      from public.student_enrollment where student_id = v_student and academic_year_id = p_from_year;
    select p.outcome into v_prev from acad.promotion p where p.student_id = v_student and p.to_year_id = p_to_year;
    -- only students on the rolls; a leaver from THIS promotion may be changed back
    if not app.student_on_roll(v_status) and not (v_status in ('transferred', 'alumni') and v_prev in ('transferred', 'graduated')) then
      raise exception '% is not on the rolls now (%); use Students to bring them back first', v_name, v_status;
    end if;

    if v_outcome in ('promoted','retained') then
      if v_to_section is null then raise exception 'target section required for student %', v_student; end if;
      insert into public.student_enrollment (school_id, student_id, academic_year_id, section_id, roll_no, status)
        values (v_school, v_student, p_to_year, v_to_section, coalesce(v_roll, 0), 'active')
        on conflict (student_id, academic_year_id) do update set section_id = excluded.section_id, status = 'active';
      if v_status in ('transferred', 'alumni') then
        update public.student set status = 'active' where id = v_student;
      end if;
      v_secs := v_secs || v_to_section;
    elsif v_outcome = 'transferred' then
      update public.student set status = 'transferred', left_on = coalesce(v_to_start, left_on), left_reason = 'transfer',
             exit_remark = coalesce(nullif(btrim(r->>'remark'), ''), exit_remark) where id = v_student;
    elsif v_outcome = 'graduated' then
      if not coalesce(v_school_ed, false) then
        raise exception 'Colleges and universities graduate students through Graduation (degree check, clearance, convocation), not Promotion';
      end if;
      select c.exit_class or c.level >= (select max(c2.level) from public.class c2 where c2.school_id = v_school) into v_final
        from public.section sec join public.class c on c.id = sec.class_id where sec.id = v_from_section;
      if not coalesce(v_final, false) then
        raise exception '% is not in the final class; only the final class passes out (mark a class as a final class in Classes if the school ends there)', v_name;
      end if;
      update public.student set status = 'alumni', left_on = coalesce(v_to_start, left_on), left_reason = 'passed_out' where id = v_student;
    else
      raise exception 'unknown outcome %', v_outcome;
    end if;

    insert into acad.promotion (school_id, student_id, from_year_id, to_year_id, from_section_id, to_section_id, outcome, decided_by)
      values (v_school, v_student, p_from_year, p_to_year, v_from_section,
              case when v_outcome in ('promoted','retained') then v_to_section else null end, v_outcome, app.my_staff_id())
      on conflict (student_id, to_year_id) do update
        set outcome = excluded.outcome, to_section_id = excluded.to_section_id,
            from_section_id = excluded.from_section_id, decided_by = excluded.decided_by, created_at = now();
    cnt := cnt + 1;
  end loop;
  -- roll numbers: only the sections this commit filled
  update public.student_enrollment e set roll_no = x.rn
  from (
    select en.id, row_number() over (partition by en.section_id order by st.full_name, st.id) rn
    from public.student_enrollment en join public.student st on st.id = en.student_id
    where en.academic_year_id = p_to_year and en.section_id = any (v_secs) and en.status = 'active'
  ) x where e.id = x.id and e.academic_year_id = p_to_year and e.roll_no is distinct from x.rn;
  perform set_config('student.keep_current', 'off', true);
  return cnt;
end $function$;

commit;
notify pgrst, 'reload schema';
