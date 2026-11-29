-- =============================================================================
-- 0260: School medical records and the school nurse (schools only).
-- The nurse / medical officer is a tick on the staff record (staff.medical_officer),
-- set by the office or principal, usually on a non-teaching ('support') staff member.
-- Each student gets a full medical record: conditions with a care plan and an
-- emergency instruction, vaccinations, yearly checkups, doctor's notes and
-- prescriptions, documents, and "fit for sports". Health-room visits and the
-- medicine log are part of the record.
-- Who sees what:
--   the medical officer: everything, and writes it;
--   a parent (and the student): their own record; parents add documents;
--   the class teacher: only the emergency care plan of their own class;
--   principal and management: counts only (medical_summary);
--   the office: records health-room visits and medicines, as before, but no history.
-- Every read of a full record or an emergency card is written to the access log;
-- every change is logged with before/after (0250).
-- =============================================================================

alter table public.staff add column if not exists medical_officer boolean not null default false;

create or replace function app.is_medical_officer() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(exists (select 1 from public.staff s
                   where s.id = app.my_staff_id() and s.school_id = public.current_school_id()
                     and s.medical_officer and s.left_on is null) and app.is_school_edition(), false);
$$;
revoke all on function app.is_medical_officer() from public, anon;
grant execute on function app.is_medical_officer() to authenticated;

-- schools: the office (or principal, who chooses staff roles) ticks the nurse / medical officer
create or replace function public.set_medical_officer(p_staff bigint, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(app.is_admin_scope(), false) then
    raise exception 'Only the office or the principal can choose the school nurse.' using errcode = 'P0001';
  end if;
  if not app.is_school_edition() then
    raise exception 'Medical records are for schools.' using errcode = 'P0001';
  end if;
  update public.staff set medical_officer = coalesce(p_on, false)
   where id = p_staff and school_id = public.current_school_id();
  if not found then raise exception 'That staff member is not at this institution.' using errcode = 'P0001'; end if;
end $$;
revoke all on function public.set_medical_officer(bigint, boolean) from public, anon;
grant execute on function public.set_medical_officer(bigint, boolean) to authenticated;

-- ------------------------------------------------------------------ the record
create table if not exists public.student_condition (
  id                    bigint generated always as identity primary key,
  school_id             bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  student_id            bigint not null references public.student(id) on delete cascade,
  kind                  text not null check (kind in ('asthma', 'diabetes', 'epilepsy', 'heart', 'allergy', 'other')),
  name                  text not null check (char_length(name) between 2 and 80),
  care_plan             text check (care_plan is null or char_length(care_plan) <= 600),
  emergency_instruction text check (emergency_instruction is null or char_length(emergency_instruction) <= 300),
  active                boolean not null default true,
  created_by            bigint references public.staff(id) on delete set null,
  created_at            timestamptz not null default now()
);
create index if not exists idx_student_condition_student on public.student_condition (student_id) where active;

create table if not exists public.student_vaccination (
  id         bigint generated always as identity primary key,
  school_id  bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  student_id bigint not null references public.student(id) on delete cascade,
  vaccine    text not null check (char_length(vaccine) between 2 and 80),
  dose       text check (dose is null or char_length(dose) <= 40),
  given_on   date,
  next_due   date,
  notes      text check (notes is null or char_length(notes) <= 200),
  created_at timestamptz not null default now()
);
create index if not exists idx_student_vaccination_student on public.student_vaccination (student_id);
create index if not exists idx_student_vaccination_due on public.student_vaccination (school_id, next_due) where next_due is not null;

create table if not exists public.student_checkup (
  id           bigint generated always as identity primary key,
  school_id    bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  student_id   bigint not null references public.student(id) on delete cascade,
  checked_on   date not null,
  height_cm    numeric(5,1) check (height_cm is null or height_cm between 40 and 230),
  weight_kg    numeric(5,1) check (weight_kg is null or weight_kg between 5 and 200),
  bmi          numeric(5,1) generated always as (
                 case when height_cm > 0 and weight_kg > 0 then round(weight_kg / ((height_cm / 100) * (height_cm / 100)), 1) end) stored,
  vision_left  text check (vision_left is null or char_length(vision_left) <= 20),
  vision_right text check (vision_right is null or char_length(vision_right) <= 20),
  dental       text check (dental is null or char_length(dental) <= 120),
  hearing      text check (hearing is null or char_length(hearing) <= 120),
  notes        text check (notes is null or char_length(notes) <= 400),
  doctor       text check (doctor is null or char_length(doctor) <= 80),
  created_at   timestamptz not null default now()
);
create index if not exists idx_student_checkup_student on public.student_checkup (student_id, checked_on desc);

create table if not exists public.student_medical_note (
  id         bigint generated always as identity primary key,
  school_id  bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  student_id bigint not null references public.student(id) on delete cascade,
  noted_on   date not null default (now() at time zone 'Asia/Kolkata')::date,
  kind       text not null default 'note' check (kind in ('note', 'prescription')),
  body       text not null check (char_length(body) between 2 and 1000),
  doctor     text check (doctor is null or char_length(doctor) <= 80),
  created_at timestamptz not null default now()
);
create index if not exists idx_student_medical_note_student on public.student_medical_note (student_id, noted_on desc);

create table if not exists public.student_medical_document (
  id          bigint generated always as identity primary key,
  school_id   bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  student_id  bigint not null references public.student(id) on delete cascade,
  title       text not null check (char_length(title) between 2 and 120),
  file_key    text not null check (char_length(file_key) <= 400),
  mime        text not null check (mime in ('application/pdf', 'image/jpeg', 'image/png')),
  size        bigint check (size is null or size between 1 and 10485760),
  uploaded_by uuid,
  uploaded_at timestamptz not null default now()
);
create index if not exists idx_student_medical_document_student on public.student_medical_document (student_id, uploaded_at desc);

create table if not exists public.student_sports_fitness (
  id          bigint generated always as identity primary key,
  school_id   bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  student_id  bigint not null unique references public.student(id) on delete cascade,
  fit         boolean not null,
  valid_until date,
  note        text check (note is null or char_length(note) <= 200),
  updated_at  timestamptz not null default now()
);

do $$ declare t text;
begin
  foreach t in array array['student_condition', 'student_vaccination', 'student_checkup', 'student_medical_note',
                           'student_medical_document', 'student_sports_fitness'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists tenant_isolation on public.%I', t);
    execute format('create policy tenant_isolation on public.%I as restrictive for all to authenticated using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()))', t);
    execute format('drop policy if exists medical_all on public.%I', t);
    execute format('create policy medical_all on public.%I for all to authenticated using ((select app.is_medical_officer())) with check ((select app.is_medical_officer()))', t);
    execute format('drop policy if exists medical_family_read on public.%I', t);
    execute format('create policy medical_family_read on public.%I for select to authenticated using (app.owns_student(student_id) and (select app.is_school_edition()))', t);
    -- management sees counts only (medical_summary), never a record: the rule is named like every other table's so checks find it
    execute format('drop policy if exists management_read on public.%I', t);
    execute format('create policy management_read on public.%I for select to authenticated using (false)', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;

-- change history with before/after (0250)
do $$
declare t record;
begin
  for t in select * from (values
    ('student_condition', 'Medical condition'), ('student_vaccination', 'Vaccination'), ('student_checkup', 'Health checkup'),
    ('student_medical_note', 'Doctor''s note'), ('student_medical_document', 'Medical document'), ('student_sports_fitness', 'Fit for sports')
  ) as x(tbl, words)
  loop
    execute format('drop trigger if exists trg_log_change on public.%I', t.tbl);
    execute format('create trigger trg_log_change after insert or update or delete on public.%I
                    for each row execute function public.log_change(%L)', t.tbl, t.words);
  end loop;
end $$;

-- ------------------------------------------------------------------ health-room visits and medicines
-- visits: the office and the nurse record them; the family reads their own; the principal no longer reads details
drop policy if exists hv_read on public.health_visit;
create policy hv_read on public.health_visit for select to authenticated
  using ((select app.is_office()) or (select app.is_medical_officer()) or app.owns_student(student_id));
drop policy if exists hv_write on public.health_visit;
create policy hv_write on public.health_visit for all to authenticated
  using ((select app.is_office()) or (select app.is_medical_officer())) with check ((select app.is_office()) or (select app.is_medical_officer()));
drop policy if exists management_read on public.health_visit;
create policy management_read on public.health_visit for select to authenticated using (false);

-- medicines: the nurse joins the office and the class teacher
do $$ declare t text;
begin
  foreach t in array array['student_medicine', 'medicine_dose'] loop
    execute format('drop policy if exists med_read on public.%I', t);
    execute format('create policy med_read on public.%I for select to authenticated using ((select app.is_admin_scope()) or (select app.is_medical_officer()) or app.owns_student(student_id) or public.staff_sees_student(student_id))', t);
    execute format('drop policy if exists management_read on public.%I', t);
    execute format('create policy management_read on public.%I for select to authenticated using (false)', t);
  end loop;
end $$;

-- rebased on 0189: the nurse may add, stop, see and record medicines too
create or replace function public.add_medicine(p_student bigint, p_medicine text, p_dose text, p_times time[], p_from date, p_to date, p_instructions text, p_doctor text, p_consent boolean) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  if not exists (select 1 from public.student where id = p_student and school_id = public.current_school_id()) then raise exception 'Unknown student'; end if;
  if not (app.owns_student(p_student) or coalesce(app.is_admin_scope(), false) or app.is_medical_officer()) then raise exception 'Only the family, the school nurse or the office can add a medicine'; end if;
  if not coalesce(p_consent, false) then raise exception 'The parent''s consent is needed for the school to give a medicine'; end if;
  if p_to < p_from then raise exception 'The last day is before the first'; end if;
  insert into public.student_medicine (student_id, medicine, dose, times, from_date, to_date, instructions, doctor, consent, added_by)
  values (p_student, left(trim(p_medicine), 80), left(trim(p_dose), 60), (select array_agg(distinct t order by t) from unnest(p_times) t), p_from, p_to,
          left(nullif(trim(p_instructions), ''), 300), left(nullif(trim(p_doctor), ''), 80), true, auth.uid())
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.stop_medicine(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare m public.student_medicine;
begin
  select * into m from public.student_medicine where id = p_id and school_id = public.current_school_id();
  if m.id is null or not (app.owns_student(m.student_id) or coalesce(app.is_admin_scope(), false) or app.is_medical_officer()) then raise exception 'Not allowed'; end if;
  update public.student_medicine set status = 'stopped' where id = m.id;
end $$;

create or replace function public.medicine_due(p_day date default null)
returns table (medicine_id bigint, student_id bigint, student_name text, class_label text, medicine text, dose text, due_at time, instructions text, allergies text, status text, given_by text, note text)
language sql stable security definer set search_path = '' as $$
  with d as (select coalesce(p_day, (now() at time zone 'Asia/Kolkata')::date) dd)
  select m.id, m.student_id, st.full_name,
    (select c.name || '-' || sec.name from public.student_enrollment e join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id
      where e.student_id = st.id and e.status = 'active' order by e.academic_year_id desc limit 1),
    m.medicine, m.dose, t.at, m.instructions, (select p.allergies from public.student_profile p where p.student_id = st.id),
    x.status, (select s.full_name from public.staff s where s.id = x.given_by), x.note
  from public.student_medicine m cross join d cross join lateral unnest(m.times) t(at)
  join public.student st on st.id = m.student_id
  left join public.medicine_dose x on x.medicine_id = m.id and x.due_on = d.dd and x.due_at = t.at
  where m.school_id = public.current_school_id() and m.status = 'active' and d.dd between m.from_date and m.to_date
    and (coalesce(app.is_admin_scope(), false) or app.is_medical_officer() or public.staff_sees_student(m.student_id))
  order by t.at, st.full_name;
$$;

create or replace function public.record_dose(p_medicine bigint, p_at time, p_status text, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare m public.student_medicine; v_day date := (now() at time zone 'Asia/Kolkata')::date;
begin
  select * into m from public.student_medicine where id = p_medicine and school_id = public.current_school_id() and status = 'active';
  if m.id is null or v_day not between m.from_date and m.to_date or not (p_at = any(m.times)) then raise exception 'This dose is not due today'; end if;
  if not (coalesce(app.is_admin_scope(), false) or app.is_medical_officer() or public.staff_sees_student(m.student_id)) or app.my_staff_id() is null then raise exception 'Only school staff can record a dose'; end if;
  if p_status not in ('given', 'refused', 'missed') then raise exception 'Given, refused or missed'; end if;
  insert into public.medicine_dose (school_id, medicine_id, student_id, due_on, due_at, status, note, given_by)
  values (m.school_id, m.id, m.student_id, v_day, p_at, p_status, left(nullif(trim(p_note), ''), 200), app.my_staff_id())
  on conflict (medicine_id, due_on, due_at) do update set status = excluded.status, note = excluded.note, given_by = excluded.given_by, given_at = now();
  perform public.notify_family(m.school_id, 'health_visit', 'dose:' || m.id || ':' || v_day || ':' || p_at, m.student_id,
    jsonb_build_object('med', m.medicine, 'dose', m.dose, 'at', to_char(p_at, 'HH24:MI'), 'what', case p_status when 'given' then 'was given' when 'refused' then 'was refused by the child' else 'was missed' end),
    'Medicine at school', '{med} ({dose}) due at {at} {what}.', '/dashboard/front-desk');
end $$;

-- ------------------------------------------------------------------ reading
-- a student's class and section, for headings
create or replace function app.student_class_label(p_student bigint) returns text
language sql stable security definer set search_path = '' as $$
  select c.name || '-' || sec.name from public.student_enrollment e join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id
   where e.student_id = p_student and e.status = 'active' order by e.academic_year_id desc limit 1;
$$;
revoke all on function app.student_class_label(bigint) from public, anon;

-- the full record: the nurse, or the family; every read is logged
create or replace function public.medical_record(p_student bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_name text; v jsonb;
begin
  select st.full_name into v_name from public.student st where st.id = p_student and st.school_id = public.current_school_id();
  if v_name is null then raise exception 'Unknown student' using errcode = 'P0001'; end if;
  if not app.is_school_edition() or not (app.is_medical_officer() or app.owns_student(p_student)) then
    perform public.log_access('refused', 'medical_record', p_student::text, v_name);
    raise exception 'Only the school nurse and the family can see this medical record.' using errcode = 'P0001';
  end if;
  perform public.log_access('view', 'medical_record', p_student::text, v_name);
  select jsonb_build_object(
    'student', jsonb_build_object('id', p_student, 'name', v_name, 'class', app.student_class_label(p_student),
       'blood_group', p.blood_group, 'allergies', p.allergies, 'medical_notes', p.medical_notes,
       'emergency_name', p.emergency_name, 'emergency_phone', p.emergency_phone),
    'conditions', coalesce((select jsonb_agg(to_jsonb(c) order by c.active desc, c.created_at desc) from public.student_condition c where c.student_id = p_student), '[]'),
    'vaccinations', coalesce((select jsonb_agg(to_jsonb(x) order by x.given_on desc nulls last) from public.student_vaccination x where x.student_id = p_student), '[]'),
    'checkups', coalesce((select jsonb_agg(to_jsonb(x) order by x.checked_on desc) from public.student_checkup x where x.student_id = p_student), '[]'),
    'notes', coalesce((select jsonb_agg(to_jsonb(x) order by x.noted_on desc, x.id desc) from public.student_medical_note x where x.student_id = p_student), '[]'),
    'documents', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'title', x.title, 'mime', x.mime, 'size', x.size, 'uploaded_at', x.uploaded_at) order by x.uploaded_at desc)
                  from public.student_medical_document x where x.student_id = p_student), '[]'),
    'fitness', (select to_jsonb(f) from public.student_sports_fitness f where f.student_id = p_student),
    'visits', coalesce((select jsonb_agg(to_jsonb(v2) order by v2.visited_at desc) from (select h.visited_at, h.complaint, h.action_taken, h.sent_home
                  from public.health_visit h where h.student_id = p_student order by h.visited_at desc limit 50) v2), '[]'),
    'medicines', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'medicine', m.medicine, 'dose', m.dose, 'times', m.times, 'from', m.from_date, 'to', m.to_date, 'status', m.status, 'doctor', m.doctor)
                  order by m.created_at desc) from public.student_medicine m where m.student_id = p_student), '[]')
  ) into v
  from (select 1) one left join public.student_profile p on p.student_id = p_student;
  return v;
end $$;
revoke all on function public.medical_record(bigint) from public, anon;
grant execute on function public.medical_record(bigint) to authenticated;

-- the emergency card: blood group, allergies, conditions with what to do, who to call.
-- The nurse, the family, and the student's class teacher (for trips); every read is logged.
create or replace function public.emergency_card(p_student bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_name text; v jsonb;
begin
  select st.full_name into v_name from public.student st where st.id = p_student and st.school_id = public.current_school_id();
  if v_name is null then raise exception 'Unknown student' using errcode = 'P0001'; end if;
  if not app.is_school_edition() or not (app.is_medical_officer() or app.owns_student(p_student) or p_student in (select app.my_ct_students())) then
    raise exception 'Only the school nurse, the family and the class teacher can see the emergency card.' using errcode = 'P0001';
  end if;
  perform public.log_access('view', 'emergency_card', p_student::text, v_name);
  select jsonb_build_object(
    'name', v_name, 'class', app.student_class_label(p_student), 'admission_no', (select admission_no from public.student where id = p_student),
    'blood_group', p.blood_group, 'allergies', p.allergies,
    'conditions', coalesce((select jsonb_agg(jsonb_build_object('name', c.name, 'kind', c.kind, 'instruction', c.emergency_instruction) order by c.created_at)
                    from public.student_condition c where c.student_id = p_student and c.active), '[]'),
    'emergency_name', p.emergency_name, 'emergency_phone', p.emergency_phone,
    'guardians', coalesce((select jsonb_agg(jsonb_build_object('name', g.full_name, 'relation', g.relation, 'phone', g.phone))
                    from public.guardian_student gs join public.guardian g on g.id = gs.guardian_id where gs.student_id = p_student), '[]'),
    'fitness', (select jsonb_build_object('fit', f.fit, 'valid_until', f.valid_until) from public.student_sports_fitness f where f.student_id = p_student)
  ) into v
  from (select 1) one left join public.student_profile p on p.student_id = p_student;
  return v;
end $$;
revoke all on function public.emergency_card(bigint) from public, anon;
grant execute on function public.emergency_card(bigint) to authenticated;

-- the class teacher's view: only the emergency care plan of their own class
create or replace function public.class_care_plans()
returns table (student_id bigint, student_name text, class_label text, blood_group text, allergies text, plans jsonb)
language sql stable security definer set search_path = '' as $$
  select st.id, st.full_name, app.student_class_label(st.id), p.blood_group, p.allergies,
    coalesce((select jsonb_agg(jsonb_build_object('name', c.name, 'instruction', c.emergency_instruction) order by c.created_at)
              from public.student_condition c where c.student_id = st.id and c.active), '[]')
  from public.student st left join public.student_profile p on p.student_id = st.id
  where app.is_school_edition() and st.school_id = public.current_school_id()
    and st.id in (select app.my_ct_students())
    and (exists (select 1 from public.student_condition c where c.student_id = st.id and c.active) or nullif(trim(p.allergies), '') is not null)
  order by st.full_name;
$$;
revoke all on function public.class_care_plans() from public, anon;
grant execute on function public.class_care_plans() to authenticated;

-- the nurse finds a student by name or admission number
create or replace function public.medical_find_students(p_q text)
returns table (id bigint, full_name text, admission_no text, class_label text)
language sql stable security definer set search_path = '' as $$
  select st.id, st.full_name, st.admission_no, app.student_class_label(st.id)
  from public.student st
  where app.is_medical_officer() and st.school_id = public.current_school_id() and st.status = 'active'
    and char_length(trim(coalesce(p_q, ''))) >= 2
    and (st.full_name ilike '%' || trim(p_q) || '%' or st.admission_no ilike trim(p_q) || '%')
  order by st.full_name limit 20;
$$;
revoke all on function public.medical_find_students(text) from public, anon;
grant execute on function public.medical_find_students(text) to authenticated;

-- the nurse's home: the health room today, in one call
create or replace function public.health_room_today() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_day date := (now() at time zone 'Asia/Kolkata')::date;
  v_from timestamptz := ((now() at time zone 'Asia/Kolkata')::date)::timestamp at time zone 'Asia/Kolkata';
begin
  if not app.is_medical_officer() then raise exception 'Only the school nurse can open the health room.' using errcode = 'P0001'; end if;
  return jsonb_build_object(
    'visits_today', (select count(*) from public.health_visit h where h.school_id = v_school and h.visited_at >= v_from),
    'sent_home_today', (select count(*) from public.health_visit h where h.school_id = v_school and h.visited_at >= v_from and h.sent_home),
    'medicines_due', (select count(*) from public.student_medicine m cross join lateral unnest(m.times) t(at)
                        where m.school_id = v_school and m.status = 'active' and v_day between m.from_date and m.to_date
                          and not exists (select 1 from public.medicine_dose x where x.medicine_id = m.id and x.due_on = v_day and x.due_at = t.at)),
    'care_plans', (select count(distinct c.student_id) from public.student_condition c where c.school_id = v_school and c.active),
    'checkups_due', (select count(*) from public.student st where st.school_id = v_school and st.status = 'active'
                       and not exists (select 1 from public.student_checkup k where k.student_id = st.id and k.checked_on > v_day - 365)),
    'vaccines_due', (select count(*) from public.student_vaccination x where x.school_id = v_school and x.next_due between v_day and v_day + 30),
    'fitness_expiring', (select count(*) from public.student_sports_fitness f where f.school_id = v_school and f.valid_until between v_day and v_day + 30),
    'today', coalesce((select jsonb_agg(r order by r ->> 'at' desc) from (
                select jsonb_build_object('at', h.visited_at, 'student_id', h.student_id, 'name', st.full_name, 'class', app.student_class_label(st.id),
                                          'complaint', h.complaint, 'action', h.action_taken, 'sent_home', h.sent_home) r
                  from public.health_visit h join public.student st on st.id = h.student_id
                 where h.school_id = v_school and h.visited_at >= v_from order by h.visited_at desc limit 30) q), '[]'),
    'plans', coalesce((select jsonb_agg(r order by r ->> 'name') from (
                select jsonb_build_object('student_id', st.id, 'name', st.full_name, 'class', app.student_class_label(st.id),
                          'conditions', string_agg(c.name, ', ' order by c.name)) r
                  from public.student_condition c join public.student st on st.id = c.student_id
                 where c.school_id = v_school and c.active group by st.id, st.full_name limit 50) q), '[]')
  );
end $$;
revoke all on function public.health_room_today() from public, anon;
grant execute on function public.health_room_today() to authenticated;

-- counts only, for the principal and management (and the nurse)
create or replace function public.medical_summary() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_day date := (now() at time zone 'Asia/Kolkata')::date;
  v_month timestamptz := date_trunc('month', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata';
  v_active int;
begin
  if not (coalesce(app.is_admin_scope(), false) or coalesce(app.is_management(), false) or app.is_medical_officer()) then
    raise exception 'Not allowed' using errcode = 'P0001';
  end if;
  select count(*) into v_active from public.student st where st.school_id = v_school and st.status = 'active';
  return jsonb_build_object(
    'students', v_active,
    'with_conditions', (select count(distinct c.student_id) from public.student_condition c where c.school_id = v_school and c.active),
    'visits_month', (select count(*) from public.health_visit h where h.school_id = v_school and h.visited_at >= v_month),
    'sent_home_month', (select count(*) from public.health_visit h where h.school_id = v_school and h.visited_at >= v_month and h.sent_home),
    'checked_this_year', (select count(distinct k.student_id) from public.student_checkup k where k.school_id = v_school and k.checked_on > v_day - 365),
    'vaccines_due', (select count(*) from public.student_vaccination x where x.school_id = v_school and x.next_due between v_day and v_day + 30),
    'has_nurse', exists (select 1 from public.staff s where s.school_id = v_school and s.medical_officer and s.left_on is null)
  );
end $$;
revoke all on function public.medical_summary() from public, anon;
grant execute on function public.medical_summary() to authenticated;

-- documents: the nurse or the family adds one (the app has put the file in private storage);
-- the file key opens only for those who may see the record, and each download is logged
create or replace function public.add_medical_document(p_student bigint, p_title text, p_key text, p_mime text, p_size bigint) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  if not exists (select 1 from public.student where id = p_student and school_id = public.current_school_id()) then raise exception 'Unknown student' using errcode = 'P0001'; end if;
  if not app.is_school_edition() or not (app.is_medical_officer() or app.owns_student(p_student)) then
    raise exception 'Only the school nurse and the family can add medical documents.' using errcode = 'P0001';
  end if;
  if p_key is null or position('/students/' || p_student || '/medical/' in p_key) = 0 then raise exception 'Upload the file first.' using errcode = 'P0001'; end if;
  insert into public.student_medical_document (student_id, title, file_key, mime, size, uploaded_by)
  values (p_student, left(trim(p_title), 120), p_key, p_mime, p_size, auth.uid()) returning id into v_id;
  return v_id;
end $$;
revoke all on function public.add_medical_document(bigint, text, text, text, bigint) from public, anon;
grant execute on function public.add_medical_document(bigint, text, text, text, bigint) to authenticated;

create or replace function public.medical_document_key(p_id bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare d public.student_medical_document;
begin
  select * into d from public.student_medical_document where id = p_id and school_id = public.current_school_id();
  if d.id is null or not app.is_school_edition() or not (app.is_medical_officer() or app.owns_student(d.student_id)) then return null; end if;
  perform public.log_access('download', 'medical_document', d.id::text, d.title);
  return d.file_key;
end $$;
revoke all on function public.medical_document_key(bigint) from public, anon;
grant execute on function public.medical_document_key(bigint) to authenticated;

notify pgrst, 'reload schema';
