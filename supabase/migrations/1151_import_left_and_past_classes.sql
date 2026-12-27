-- 1151: students who have left, and earlier years' classes, from another software.
--   ct_import_left: a student record that is already off the rolls (leaving date and reason). No parent record, no login, no
--     message. A student who is on the rolls now is never touched.
--   ct_import_past_classes: one earlier year's class of a student. The current year is refused and a year that already has a
--     class is left as it is. A missing earlier year is added (April to March) only when it overlaps no other year.
-- SECURITY INVOKER: the tables' own rules decide every write.

create or replace function public.ct_import_left(p_rows jsonb, p_commit boolean default false) returns jsonb
language plpgsql set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v jsonb;
begin
  if v_school is null or not coalesce(app.can_set_up(), false) then raise exception 'Only the office or the IT coordinator can do this' using errcode = '42501'; end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 1000 then raise exception 'Send at most 1000 students at a time'; end if;
  with r as (
    select t.line, btrim(coalesce(t.admission_no, '')) adm, btrim(regexp_replace(coalesce(t.full_name, ''), '\s+', ' ', 'g')) nm,
           public.ct_parse_date(t.dob) dob, t.dob dob_raw,
           case when lower(t.gender) in ('male', 'female', 'other', 'undisclosed') then lower(t.gender) end gender, public.ct_parse_date(t.left_on) left_on, t.left_on left_raw,
           btrim(coalesce(t.reason, '')) reason, lower(regexp_replace(coalesce(t.reason, ''), '[^A-Za-z]', '', 'g')) rk,
           nullif(btrim(coalesce(t.phone, '')), '') phone
      from jsonb_to_recordset(p_rows) t(line int, admission_no text, full_name text, dob text, gender text, left_on text, reason text, phone text)),
  j as (
    select r.*, s.id sid, s.status, row_number() over (partition by upper(r.adm) order by r.line) dup,
           case when r.rk ~ '^(tc|transfer)' then 'transfer' when r.rk ~ 'migrat' then 'migration' when r.rk ~ 'drop' then 'dropout'
                when r.rk ~ 'absen' then 'long_absence' when r.rk ~ 'cancel|withdr' then 'cancelled' when r.rk ~ 'rusticat' then 'rusticated'
                when r.rk ~ 'expel' then 'expelled' when r.rk ~ 'deceas|death|expired' then 'deceased' when r.rk ~ 'graduat|alumni|degree' then 'graduated'
                when r.rk ~ 'pass|complet' then 'passed_out' else 'other' end code
      from r left join public.student s on s.school_id = v_school and upper(s.admission_no) = upper(r.adm)),
  e as (
    select j.*, case when j.code in ('transfer', 'migration') then 'transferred' when j.code in ('graduated', 'passed_out') then 'alumni'
                     when j.code = 'expelled' then 'expelled' when j.code = 'deceased' then 'deceased' else 'discontinued' end st,
           array_remove(array[
             case when j.adm = '' then 'Admission no is missing' end,
             case when j.nm = '' and j.sid is null then 'Name is missing' when char_length(j.nm) > 120 then 'Name is too long' end,
             case when btrim(coalesce(j.dob_raw, '')) <> '' and j.dob is null then 'Date of birth "' || j.dob_raw || '" is not a date' end,
             case when btrim(coalesce(j.left_raw, '')) <> '' and j.left_on is null then 'Leaving date "' || j.left_raw || '" is not a date' end,
             case when j.left_on > (now() at time zone 'Asia/Kolkata')::date then 'The leaving date cannot be in the future' end,
             case when j.status in ('active', 'suspended', 'completed_pending') then 'This student is on the rolls now; mark them as left on their page' end,
             case when j.dup > 1 then 'This student appears twice in the file' end], null) errs
      from j),
  ins as (
    insert into public.student (admission_no, full_name, dob, gender, phone, status, left_on, left_reason, exit_remark)
    select e.adm, e.nm, e.dob, e.gender::public.gender_type, e.phone, e.st, e.left_on, e.code, left(nullif(e.reason, ''), 200)
      from e where p_commit and cardinality(e.errs) = 0 and e.sid is null
    returning 1),
  upd as (
    update public.student s set full_name = coalesce(nullif(e.nm, ''), s.full_name), dob = coalesce(e.dob, s.dob), phone = coalesce(e.phone, s.phone),
           left_on = coalesce(e.left_on, s.left_on), exit_remark = coalesce(s.exit_remark, left(nullif(e.reason, ''), 200))
      from e where p_commit and cardinality(e.errs) = 0 and s.id = e.sid
       and (s.full_name, s.dob, s.phone, s.left_on) is distinct from (coalesce(nullif(e.nm, ''), s.full_name), coalesce(e.dob, s.dob), coalesce(e.phone, s.phone), coalesce(e.left_on, s.left_on))
    returning s.id)
  select jsonb_agg(jsonb_build_object('line', e.line, 'errors', to_jsonb(e.errs),
           'action', case when cardinality(e.errs) > 0 then 'error' when e.sid is null then 'new'
                          when exists (select 1 from public.student s where s.id = e.sid and (s.full_name, s.dob, s.phone, s.left_on) is distinct from
                               (coalesce(nullif(e.nm, ''), s.full_name), coalesce(e.dob, s.dob), coalesce(e.phone, s.phone), coalesce(e.left_on, s.left_on))) then 'update'
                          else 'same' end) order by e.line)
    into v from e where (select count(*) from ins) + (select count(*) from upd) >= 0;
  return coalesce(v, '[]'::jsonb);
end $$;

create or replace function public.ct_import_past_classes(p_rows jsonb, p_commit boolean default false) returns jsonb
language plpgsql set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v jsonb; y record;
begin
  if v_school is null or not coalesce(app.can_set_up(), false) then raise exception 'Only the office or the IT coordinator can do this' using errcode = '42501'; end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 1000 then raise exception 'Send at most 1000 rows at a time'; end if;
  -- earlier years not on file yet, written like 2023-24
  if p_commit then
    for y in select distinct btrim(e ->> 'academic_year') name from jsonb_array_elements(p_rows) e where btrim(e ->> 'academic_year') ~ '^(19|20)\d\d-\d\d$' loop
      insert into public.academic_year (name, start_date, end_date, is_current)
      select y.name, make_date(left(y.name, 4)::int, 4, 1), make_date(left(y.name, 4)::int + 1, 3, 31), false
       where not exists (select 1 from public.academic_year a where a.school_id = v_school and (lower(a.name) = lower(y.name)
                or daterange(a.start_date, a.end_date, '[]') && daterange(make_date(left(y.name, 4)::int, 4, 1), make_date(left(y.name, 4)::int + 1, 3, 31), '[]')))
         and exists (select 1 from public.academic_year c where c.school_id = v_school and c.is_current and c.start_date > make_date(left(y.name, 4)::int + 1, 3, 31));
    end loop;
  end if;
  with r as (
    select t.line, btrim(coalesce(t.admission_no, '')) adm, btrim(coalesce(t.academic_year, '')) yr, btrim(coalesce(t.class, '')) cls,
           btrim(coalesce(t.section, '')) sec, t.roll_no roll_raw, case when btrim(coalesce(t.roll_no, '')) ~ '^\d{1,4}$' then btrim(t.roll_no)::smallint end roll,
           lower(coalesce(t.result, '')) result
      from jsonb_to_recordset(p_rows) t(line int, admission_no text, academic_year text, class text, section text, roll_no text, result text)),
  cur as (select start_date, id from public.academic_year where school_id = v_school and is_current limit 1),
  j as (
    select r.*, s.id sid, a.id yid, a.is_current, a.start_date, sx.id secid, en.section_id had, sx.n matches,
           row_number() over (partition by upper(r.adm), lower(r.yr) order by r.line) dup
      from r
      left join public.student s on s.school_id = v_school and upper(s.admission_no) = upper(r.adm)
      left join public.academic_year a on a.school_id = v_school and lower(a.name) = lower(r.yr)
      left join lateral (
        select min(z.id) id, count(*) n from public.section z join public.class c on c.id = z.class_id
         where c.school_id = v_school and case when r.sec = '' then upper(regexp_replace(c.name || z.name, '[\s\-_/.]', '', 'g')) = upper(regexp_replace(r.cls, '[\s\-_/.]', '', 'g'))
               else lower(c.name) = lower(r.cls) and lower(z.name) = lower(r.sec) end) sx on true
      left join public.student_enrollment en on en.student_id = s.id and en.academic_year_id = a.id),
  e as (
    select j.*, array_remove(array[
      case when j.adm = '' then 'Admission no is missing' when j.sid is null then 'No student with admission no ' || j.adm end,
      case when j.yr = '' then 'Academic year is missing'
           when j.yid is null and (p_commit or j.yr !~ '^(19|20)\d\d-\d\d$' or left(j.yr, 4)::int + 1 > extract(year from (select start_date from cur))::int)
                then 'No earlier academic year ' || j.yr || ' (write it like 2023-24)' end,
      case when j.is_current or j.start_date >= (select start_date from cur) then 'This is not an earlier year; this year''s class comes from the Students file' end,
      case when j.cls = '' then 'Class is missing' when coalesce(j.matches, 0) = 0 then 'No class and section ' || concat_ws(' ', j.cls, nullif(j.sec, '')) || ' (bring in classes first)' end,
      case when btrim(coalesce(j.roll_raw, '')) <> '' and j.roll is null then 'Roll no should be a whole number' end,
      case when j.had is not null and j.had <> j.secid then 'Another class is already on record for that year' end,
      case when j.dup > 1 then 'This student and year appear twice in the file' end], null) errs
      from j),
  ins as (
    insert into public.student_enrollment (student_id, academic_year_id, section_id, roll_no, status)
    select e.sid, e.yid, e.secid, e.roll, case when e.result ~ 'detain|fail|repeat' then 'detained' else 'promoted' end
      from e where p_commit and cardinality(e.errs) = 0 and e.had is null
    returning 1)
  select jsonb_agg(jsonb_build_object('line', e.line, 'errors', to_jsonb(e.errs),
           'action', case when cardinality(e.errs) > 0 then 'error' when e.had is null then 'new' else 'same' end) order by e.line)
    into v from e where (select count(*) from ins) >= 0;
  return coalesce(v, '[]'::jsonb);
end $$;

revoke all on function public.ct_import_left(jsonb, boolean), public.ct_import_past_classes(jsonb, boolean) from public, anon;
grant execute on function public.ct_import_left(jsonb, boolean), public.ct_import_past_classes(jsonb, boolean) to authenticated;

notify pgrst, 'reload schema';
