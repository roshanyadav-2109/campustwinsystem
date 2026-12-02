-- 0621 Admission conditions (phase 2, admission/leaving owner).
-- * One admission year per institution (next session's admissions open while this year runs): school.admission_year_id.
-- * Admit in ONE transaction: public.admit_enquiry (seat, duplicate check across campuses, student, class place in the
--   enquiry's year, parent, profile, enquiry linked).
-- * Enquiry status guard: 'admitted' only through Admit; an admitted enquiry changes only through leaving/return.
-- * Admission cancelled (student_leave reason 'cancelled', 0620) frees the seat and moves the waiting list; return restores it.
-- * Duplicate finder; guardian consent on applications (DPDP); admission numbers unique ignoring case.
begin;

alter table public.school add column if not exists admission_year_id bigint references public.academic_year(id) on delete set null;
alter table public.admission_enquiry add column if not exists consent_at timestamptz,
  add column if not exists consent_by text check (consent_by is null or char_length(consent_by) <= 80);

create unique index if not exists uq_student_admission_no_ci on public.student (school_id, upper(admission_no));

-- the year admissions are for: the chosen admission year while it has not ended, else the current year
create or replace function public.admission_year(p_school bigint default null) returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select y.id from public.school s join public.academic_year y on y.id = s.admission_year_id
      where s.id = coalesce(p_school, public.current_school_id()) and y.end_date >= (now() at time zone 'Asia/Kolkata')::date),
    (select y.id from public.academic_year y where y.school_id = coalesce(p_school, public.current_school_id()) and y.is_current limit 1)) $$;

create or replace function public.set_admission_year(p_year bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(app.is_office(), false) and not coalesce(app.is_head(), false) then raise exception 'Only the office or the head can change this'; end if;
  if p_year is not null and not exists (select 1 from public.academic_year y where y.id = p_year and y.school_id = public.current_school_id()
                                         and y.end_date >= (now() at time zone 'Asia/Kolkata')::date) then
    raise exception 'Choose a year of this institution that has not ended';
  end if;
  update public.school set admission_year_id = p_year where id = public.current_school_id();
end $$;

-- ============================================================ enquiry status guard
create or replace function app.admission_enquiry_guard() returns trigger
language plpgsql set search_path = '' as $$
declare v_internal boolean := coalesce(current_setting('admission.internal', true), '') = 'on';
begin
  if v_internal then return new; end if;
  if tg_op = 'INSERT' then
    if new.status = 'admitted' or new.student_id is not null then raise exception 'Use Admit to admit a child'; end if;
    return new;
  end if;
  if new.status = 'admitted' and old.status is distinct from 'admitted' then raise exception 'Use Admit to admit a child'; end if;
  if new.student_id is distinct from old.student_id then raise exception 'Use Admit to admit a child'; end if;
  if old.student_id is not null and new.status is distinct from old.status then
    raise exception 'This child is already admitted. To cancel, use Students, Left the school, Admission cancelled';
  end if;
  return new;
end $$;
drop trigger if exists trg_admission_enquiry_guard on public.admission_enquiry;
create trigger trg_admission_enquiry_guard before insert or update on public.admission_enquiry for each row execute function app.admission_enquiry_guard();

-- ============================================================ admit in one go
create or replace function public.admit_enquiry(p_enquiry bigint, p_section bigint, p_admission_no text, p_roll integer default null, p_allow_duplicate boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); e public.admission_enquiry; v_adm text := btrim(coalesce(p_admission_no, '')); v_seats int;
  v_dup text; v_uni bigint; v_student bigint; v_g bigint; v_class text;
begin
  if not coalesce(app.is_office(), false) then raise exception 'Only the office can admit'; end if;
  select * into e from public.admission_enquiry where id = p_enquiry and school_id = v_school for update;
  if e.id is null then raise exception 'That enquiry was not found'; end if;
  if e.student_id is not null or e.status = 'admitted' then raise exception 'This child has already been admitted'; end if;
  if not exists (select 1 from public.section where id = p_section and class_id = e.class_id and school_id = v_school) then
    raise exception 'Choose a section of the class the child is joining'; end if;
  if v_adm = '' or char_length(v_adm) > 30 then raise exception 'Enter an admission number (up to 30 characters)'; end if;
  if exists (select 1 from public.student where school_id = v_school and upper(admission_no) = upper(v_adm)) then
    raise exception 'Admission number % is already used. Choose another.', v_adm; end if;
  if p_roll is not null and (p_roll < 1 or p_roll > 9999) then raise exception 'Roll no must be 1 to 9999'; end if;
  -- the seat (an offered/accepted application already holds one)
  perform pg_advisory_xact_lock(hashtextextended('admission_seat:' || e.academic_year_id || ':' || e.class_id, 0));
  select seats into v_seats from public.admission_seat where academic_year_id = e.academic_year_id and class_id = e.class_id;
  if v_seats is not null and e.status not in ('offered', 'accepted') and public.admission_taken(e.academic_year_id, e.class_id) >= v_seats then
    raise exception 'All % seats in this class are taken. Raise the seats in Admissions, Seats and merit, if the institution agrees.', v_seats;
  end if;
  -- the same child already on the rolls here or at another campus of the university
  if not coalesce(p_allow_duplicate, false) then
    select university_id into v_uni from public.school where id = v_school;
    select st.full_name || ' (' || st.admission_no || ', ' || sc.name || ')' into v_dup
      from public.student st join public.school sc on sc.id = st.school_id
     where (st.school_id = v_school or (v_uni is not null and sc.university_id = v_uni))
       and app.student_on_roll(st.status) and lower(btrim(st.full_name)) = lower(btrim(e.child_name))
       and (e.date_of_birth is null or st.dob is null or st.dob = e.date_of_birth)
       and (e.date_of_birth is not null or exists (select 1 from public.guardian_student gs join public.guardian g on g.id = gs.guardian_id
              where gs.student_id = st.id and right(regexp_replace(coalesce(g.phone, ''), '\D', '', 'g'), 10) = right(regexp_replace(e.phone, '\D', '', 'g'), 10)))
     limit 1;
    if v_dup is not null then raise exception 'DUPLICATE: % is already on the rolls with the same name and date of birth. Admit anyway only if this is a different child.', v_dup; end if;
  end if;
  perform set_config('admission.internal', 'on', true);
  insert into public.student (school_id, admission_no, full_name, dob, status) values (v_school, v_adm, e.child_name, e.date_of_birth, 'active') returning id into v_student;
  insert into public.student_enrollment (school_id, student_id, academic_year_id, section_id, roll_no, status)
  values (v_school, v_student, e.academic_year_id, p_section, p_roll, 'active');
  insert into public.guardian (school_id, full_name, phone, email) values (v_school, e.guardian_name, e.phone, lower(nullif(btrim(coalesce(e.email, '')), ''))) returning id into v_g;
  insert into public.guardian_student (school_id, guardian_id, student_id, is_primary) values (v_school, v_g, v_student, true);
  select name into v_class from public.class where id = e.class_id;
  insert into public.student_profile (student_id, school_id, admission_date, admitted_class, previous_school, address_line)
  values (v_student, v_school, (now() at time zone 'Asia/Kolkata')::date, v_class, left(nullif(btrim(coalesce(e.previous_school, '')), ''), 160), left(nullif(btrim(coalesce(e.address, '')), ''), 240))
  on conflict (student_id) do nothing;
  update public.admission_enquiry set status = 'admitted', student_id = v_student, seat_claimed_at = null, decided_at = now() where id = e.id;
  perform set_config('admission.internal', 'off', true);
  return jsonb_build_object('student_id', v_student, 'admission_no', v_adm, 'year_id', e.academic_year_id);
end $$;

-- ============================================================ possible duplicates of an application
create or replace function public.admission_duplicates(p_enquiry bigint)
returns table(kind text, ref_id bigint, name text, campus text, detail text)
language sql stable security definer set search_path = '' as $$
  with e as (select x.* from public.admission_enquiry x where x.id = p_enquiry and x.school_id = public.current_school_id()
               and (coalesce(app.is_admin_scope(), false) or coalesce(app.is_management(), false))),
  u as (select s.university_id from public.school s join e on e.school_id = s.id)
  select 'application'::text, x.id, x.child_name, sc.name, x.status || ' · ' || to_char(x.created_at at time zone 'Asia/Kolkata', 'DD Mon YYYY')
    from e join public.admission_enquiry x on x.id <> e.id and x.academic_year_id is not null
    join public.school sc on sc.id = x.school_id
   where (x.school_id = e.school_id or sc.university_id = (select university_id from u))
     and x.status not in ('not_interested')
     and ((lower(btrim(x.child_name)) = lower(btrim(e.child_name)) and (x.date_of_birth is null or e.date_of_birth is null or x.date_of_birth = e.date_of_birth))
          or (right(regexp_replace(x.phone, '\D', '', 'g'), 10) = right(regexp_replace(e.phone, '\D', '', 'g'), 10) and lower(btrim(x.child_name)) = lower(btrim(e.child_name)))
          or (e.email is not null and lower(x.email) = lower(e.email) and lower(btrim(x.child_name)) = lower(btrim(e.child_name))))
  union all
  select 'student', st.id, st.full_name, sc.name, st.admission_no || ' · ' || st.status
    from e join public.student st on lower(btrim(st.full_name)) = lower(btrim(e.child_name)) and (e.date_of_birth is null or st.dob is null or st.dob = e.date_of_birth)
    join public.school sc on sc.id = st.school_id
   where (st.school_id = e.school_id or sc.university_id = (select university_id from u)) and app.student_on_roll(st.status)
  limit 20 $$;

-- ============================================================ admission cancelled / returned (hook on student_exit)
create or replace function app.admission_on_student_exit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  perform set_config('admission.internal', 'on', true);
  for r in
    with x as (
      update public.admission_enquiry q set status = 'declined', decision_note = 'Admission cancelled', decided_at = now()
        from new_rows n where n.kind = 'left' and n.reason = 'cancelled' and q.student_id = n.student_id and q.status = 'admitted'
      returning q.academic_year_id, q.class_id)
    select distinct academic_year_id, class_id from x
  loop
    perform public.promote_waitlist(r.academic_year_id, r.class_id);
  end loop;
  update public.admission_enquiry q set status = 'admitted', decision_note = null
    from new_rows n where n.kind = 'returned' and q.student_id = n.student_id and q.status = 'declined' and q.decision_note = 'Admission cancelled';
  perform set_config('admission.internal', 'off', true);
  return null;
exception when others then
  perform set_config('admission.internal', 'off', true);
  raise warning 'admission hook on student_exit: %', sqlerrm;
  return null;
end $$;
drop trigger if exists admission_on_student_exit on public.student_exit;
create trigger admission_on_student_exit after insert on public.student_exit referencing new table as new_rows
  for each statement execute function app.admission_on_student_exit();


-- ============================================================ student_return (0620) reopens the current AND later years' class places
-- (an admission for next session is in next year's class)
create or replace function public.student_return(p_student bigint, p_note text default null, p_section bigint default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); s public.student; v_year bigint; v_start date; v_en bigint; n int;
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
  select id, start_date into v_year, v_start from public.academic_year where school_id = v_school and is_current;
  if v_year is null then raise exception 'There is no current year'; end if;
  if p_section is not null and not exists (select 1 from public.section where id = p_section and school_id = v_school) then raise exception 'Choose a section here'; end if;
  update public.student_enrollment e set status = 'active'
    from public.academic_year y where y.id = e.academic_year_id and e.student_id = s.id and (y.id = v_year or y.start_date > v_start);
  get diagnostics n = row_count;
  if n = 0 and p_section is null then raise exception 'Choose the class section for this year'; end if;
  if n = 0 then
    insert into public.student_enrollment (school_id, student_id, academic_year_id, section_id, status) values (v_school, s.id, v_year, p_section, 'active');
  elsif p_section is not null then
    select e.id into v_en from public.student_enrollment e join public.academic_year y on y.id = e.academic_year_id
     where e.student_id = s.id and (y.id = v_year or y.start_date > v_start) order by (y.id = v_year) desc, y.start_date limit 1;
    update public.student_enrollment set section_id = p_section where id = v_en;
  end if;
  update public.student set status = 'active' where id = s.id;
  update public.student_exit set note = left(nullif(btrim(coalesce(p_note, '')), ''), 300) where id = (select max(x.id) from public.student_exit x where x.student_id = s.id) and nullif(btrim(coalesce(p_note, '')), '') is not null;
  return jsonb_build_object('status', 'active');
end $$;

revoke all on function public.admission_year(bigint), public.set_admission_year(bigint), public.admit_enquiry(bigint, bigint, text, integer, boolean),
  public.admission_duplicates(bigint), app.admission_on_student_exit(), app.admission_enquiry_guard() from public, anon;
grant execute on function public.admission_year(bigint), public.set_admission_year(bigint), public.admit_enquiry(bigint, bigint, text, integer, boolean),
  public.admission_duplicates(bigint) to authenticated;
grant execute on function public.admission_year(bigint) to service_role;

commit;
notify pgrst, 'reload schema';
