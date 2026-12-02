-- 0624 Admission conditions, part 2 (admission/leaving owner).
-- * Provisional admission (results, migration certificate or eligibility pending): student.provisional_until + note,
--   set_provisional / confirm_admission, provisional_students list (overdue first).
-- * University register number unique across the campuses of a university (among students on the rolls).
begin;

alter table public.student add column if not exists provisional_until date,
  add column if not exists provisional_note text check (provisional_note is null or char_length(provisional_note) <= 200);
create index if not exists idx_student_provisional on public.student (school_id, provisional_until) where provisional_until is not null;

-- class teachers cannot change these either (LIVE body of 0620 + two columns)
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
    or new.provisional_until is distinct from old.provisional_until
    or new.provisional_note is distinct from old.provisional_note
    or new.created_at   is distinct from old.created_at
  ) then
    raise exception 'Only the school office can change the admission number or school status'
      using errcode = '42501';
  end if;
  return new;
end $function$;

create or replace function public.set_provisional(p_student bigint, p_until date, p_note text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); s public.student;
begin
  if not app.student_actor_ok() then raise exception 'Only the office or the head can do this'; end if;
  if p_until is null or p_until < (now() at time zone 'Asia/Kolkata')::date then raise exception 'Give the date by which the pending papers must come (today or later)'; end if;
  if nullif(btrim(coalesce(p_note, '')), '') is null then raise exception 'Say what is pending (for example: Class 12 marksheet, migration certificate)'; end if;
  select * into s from public.student where id = p_student and school_id = v_school for update;
  if s.id is null then raise exception 'Unknown student'; end if;
  if not app.student_on_roll(s.status) then raise exception 'This student is not on the rolls now'; end if;
  update public.student set provisional_until = p_until, provisional_note = left(btrim(p_note), 200) where id = s.id;
  return jsonb_build_object('provisional_until', p_until);
end $$;

create or replace function public.confirm_admission(p_student bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id();
begin
  if not app.student_actor_ok() then raise exception 'Only the office or the head can do this'; end if;
  update public.student set provisional_until = null, provisional_note = null where id = p_student and school_id = v_school and provisional_until is not null;
  if not found then raise exception 'This admission is not provisional'; end if;
  return jsonb_build_object('confirmed', true);
end $$;

create or replace function public.provisional_students()
returns table(student_id bigint, full_name text, admission_no text, provisional_until date, provisional_note text, overdue boolean)
language sql stable security definer set search_path = '' as $$
  select s.id, s.full_name, s.admission_no, s.provisional_until, s.provisional_note, s.provisional_until < (now() at time zone 'Asia/Kolkata')::date
  from public.student s
  where s.school_id = public.current_school_id() and s.provisional_until is not null and app.student_on_roll(s.status)
    and (coalesce(app.is_admin_scope(), false) or coalesce(app.is_head(), false) or coalesce(app.is_management(), false) or coalesce(app.is_erp_coordinator(), false))
  order by s.provisional_until, s.full_name limit 1000 $$;

-- a register number is the university's: one student on the rolls per number across its campuses
create or replace function app.student_reg_no_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_uni bigint; v_other text;
begin
  -- set or changed by the office or the exam cell (a campus transfer copies the number with an INSERT and is not checked)
  if new.university_reg_no is null or new.university_reg_no is not distinct from old.university_reg_no then return new; end if;
  if not app.student_on_roll(new.status) then return new; end if;
  select university_id into v_uni from public.school where id = new.school_id;
  if v_uni is null then return new; end if;
  select st.full_name || ' at ' || sc.name into v_other from public.student st join public.school sc on sc.id = st.school_id
   where sc.university_id = v_uni and st.school_id <> new.school_id and st.university_reg_no = new.university_reg_no and app.student_on_roll(st.status) and st.id <> new.id limit 1;
  if v_other is not null then raise exception 'Register number % is already given to % ', new.university_reg_no, v_other; end if;
  return new;
end $$;
drop trigger if exists trg_student_reg_no_guard on public.student;
create trigger trg_student_reg_no_guard before update of university_reg_no on public.student for each row execute function app.student_reg_no_guard();

revoke all on function public.set_provisional(bigint, date, text), public.confirm_admission(bigint), public.provisional_students(), app.student_reg_no_guard() from public, anon;
grant execute on function public.set_provisional(bigint, date, text), public.confirm_admission(bigint), public.provisional_students() to authenticated;

commit;
notify pgrst, 'reload schema';
