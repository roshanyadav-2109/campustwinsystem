-- 0573 People links, part 4 (LINK-B): CampusTwin students -> Eternity Placement (link campustwin_placement_students).
--
-- Who flows: active students enrolled this year in a programme, in the final year (settings "years": "final", default)
-- or every year ("all"), optionally only some programmes (settings "programmes": [programme ids], empty = all).
-- What flows: roll number, name, institution email and phone, date of birth, gender, campus, department, programme,
-- expected pass-out year, and the verified academics from published (not withheld) semester results: CGPA and active
-- backlogs of the latest semester, backlog history (courses ever failed), and SGPA / credits / backlogs per term.
-- When: "Send students now" (backfill), every semester result publish (insert or re-publish), and every status change.
-- Status: CampusTwin alumni -> Placement "graduated", transferred (left) -> "opted_out" with the reason; a student
-- already placed, debarred or graduated in Placement keeps that status.
-- Placement side: plc.link_take_students wraps Placement's own idempotent import (plc._stu_import_core, matched on
-- source_product 'campustwin' + source_ref = CampusTwin student id), so values the student corrected stay theirs.

begin;

select core.link_register('campustwin_placement_students', 'campustwin', 'placement', 'Students to Placement',
  'Final-year (or chosen) students and their verified results flow from CampusTwin into Placement: CGPA, backlogs and marks per term, updated whenever results are published; leaving and graduating update their Placement status.',
  '{"years": "final", "programmes": []}'::jsonb, 20::smallint);

-- ------------------------------------------------------------ CampusTwin read functions
create or replace function public.link_placement_rows(p_school bigint, p_ids bigint[], p_settings jsonb) returns jsonb
language sql stable security definer set search_path = '' as $$
  with base as (
    select s.id, s.status, s.full_name, s.email, s.phone, s.dob, s.gender::text gender,
           coalesce(nullif(btrim(s.university_reg_no), ''), s.admission_no) roll, sc.name campus,
           p.id programme_id, p.name programme, p.years, c.year_no, d.name department, y.end_date
    from public.student s
    join public.school sc on sc.id = s.school_id
    left join public.academic_year y on y.school_id = s.school_id and y.is_current
    left join public.student_enrollment en on en.student_id = s.id and en.academic_year_id = y.id
    left join public.section sec on sec.id = en.section_id
    left join public.class c on c.id = sec.class_id
    left join public.programme p on p.id = c.programme_id
    left join public.department d on d.id = p.department_id
    where s.school_id = p_school and s.id = any (p_ids)),
  pick as (
    select b.* from base b
    where b.status <> 'active'
       or (b.programme_id is not null
           and (coalesce(p_settings ->> 'years', 'final') = 'all' or b.year_no >= b.years)
           and (coalesce(jsonb_array_length(p_settings -> 'programmes'), 0) = 0
                or (p_settings -> 'programmes') @> to_jsonb(b.programme_id))))
  select coalesce(jsonb_agg(
    case when k.status <> 'active' then jsonb_build_object('source_ref', k.id::text, 'status', k.status)
    else jsonb_build_object(
      'source_ref', k.id::text, 'status', 'active', 'roll_number', left(k.roll, 40), 'full_name', left(k.full_name, 150),
      'email', k.email, 'phone', left(k.phone, 20),
      'dob', case when k.dob between date '1940-01-01' and date '2015-12-31' then k.dob::text end, 'gender', k.gender,
      'campus', left(k.campus, 80), 'department', left(k.department, 120), 'programme', left(k.programme, 120),
      'batch_year', case when k.end_date is not null then (extract(year from k.end_date)::int + greatest(k.years - k.year_no, 0))::text end,
      'cgpa', (select least(r.cgpa, 10)::text from exam.semester_result r where r.student_id = k.id and r.published_at is not null and r.withheld_reason is null and r.cgpa is not null order by r.semester_no desc limit 1),
      'active_backlogs', (select least(coalesce(r.backlogs, 0), 99)::text from exam.semester_result r where r.student_id = k.id and r.published_at is not null and r.withheld_reason is null order by r.semester_no desc limit 1),
      'history_backlogs', (select least(count(distinct cr.course_id), 99)::text from exam.course_result cr where cr.student_id = k.id and cr.published_at is not null and not cr.passed),
      'terms', coalesce((select jsonb_agg(jsonb_build_object('term', r.semester_no, 'label', 'Semester ' || r.semester_no,
                                  'sgpa', least(r.sgpa, 10), 'credits', least(r.credits_earned, 100), 'backlogs', least(coalesce(r.backlogs, 0), 30)) order by r.semester_no)
                         from exam.semester_result r where r.student_id = k.id and r.published_at is not null and r.withheld_reason is null
                           and r.semester_no between 1 and 14), '[]'::jsonb))
    end), '[]'::jsonb)
  from pick k
$$;

-- Active students of a campus who are eligible now (backfill).
create or replace function public.link_placement_eligible(p_school bigint, p_settings jsonb) returns setof bigint
language sql stable security definer set search_path = '' as $$
  select s.id from public.student s
  join public.academic_year y on y.school_id = s.school_id and y.is_current
  join public.student_enrollment en on en.student_id = s.id and en.academic_year_id = y.id
  join public.section sec on sec.id = en.section_id
  join public.class c on c.id = sec.class_id
  join public.programme p on p.id = c.programme_id
  where s.school_id = p_school and s.status = 'active'
    and (coalesce(p_settings ->> 'years', 'final') = 'all' or c.year_no >= p.years)
    and (coalesce(jsonb_array_length(p_settings -> 'programmes'), 0) = 0 or (p_settings -> 'programmes') @> to_jsonb(p.id))
$$;

-- ------------------------------------------------------------ CampusTwin sources
-- One event per campus and up to 400 students. kind students.changed (Placement listens).
create or replace function core.link_students_emit(p_school bigint, p_ids bigint[], p_kind text, p_tag text) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_chunk bigint[]; n int := 0; i int := 1; v_len int := coalesce(array_length(p_ids, 1), 0);
begin
  while i <= v_len loop
    v_chunk := p_ids[i:i + 399];
    if core.emit_link_event_school(p_school, 'campustwin', p_kind, jsonb_build_object('student_ids', to_jsonb(v_chunk)),
         p_kind || ':' || p_tag || ':' || p_school || ':' || txid_current() || ':' || i || ':' || (extract(epoch from clock_timestamp()) * 1000000)::bigint) is not null then
      n := n + 1;
    end if;
    i := i + 400;
  end loop;
  return n;
end $$;

create or replace function public.link_people_results_emit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  for r in select n.school_id, array_agg(distinct n.student_id) ids from new_rows n
            where n.published_at is not null and n.withheld_reason is null group by n.school_id loop
    if core.link_on_school(r.school_id, 'campustwin_placement_students') then
      perform core.link_students_emit(r.school_id, r.ids, 'students.changed', 'results');
    end if;
  end loop;
  return null;
exception when others then
  raise warning 'link events for results not stored: %', sqlerrm;
  return null;
end $$;
drop trigger if exists zz_link_people_ins on exam.semester_result;
drop trigger if exists zz_link_people_upd on exam.semester_result;
create trigger zz_link_people_ins after insert on exam.semester_result referencing new table as new_rows for each statement execute function public.link_people_results_emit();
create trigger zz_link_people_upd after update on exam.semester_result referencing new table as new_rows for each statement execute function public.link_people_results_emit();

-- Status changes (left, graduated) of students. 0574 extends this with graduates for Alumni.
create or replace function public.link_people_student_status_emit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  for r in select n.school_id, array_agg(n.id) ids from new_rows n join old_rows o on o.id = n.id
            where n.status is distinct from o.status group by n.school_id loop
    if core.link_on_school(r.school_id, 'campustwin_placement_students') then
      perform core.link_students_emit(r.school_id, r.ids, 'students.changed', 'status');
    end if;
  end loop;
  return null;
exception when others then
  raise warning 'link events for student status not stored: %', sqlerrm;
  return null;
end $$;
drop trigger if exists zz_link_people_status on public.student;
create trigger zz_link_people_status after update on public.student referencing old table as old_rows new table as new_rows
  for each statement execute function public.link_people_student_status_emit();

-- Backfill ("Send students now", switch-on, nightly): every eligible student of the account's campuses.
create or replace function core.link_placement_send(p_account uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_school bigint; v_set jsonb := core.link_settings(p_account, 'campustwin_placement_students'); n int := 0; v_ids bigint[];
begin
  if not core.link_on(p_account, 'campustwin_placement_students') then return 0; end if;
  for v_school in select core.account_schools(p_account) loop
    select array_agg(x) into v_ids from (select x from public.link_placement_eligible(v_school, v_set) x limit 5000) z;
    n := n + coalesce(core.link_students_emit(v_school, v_ids, 'students.changed', 'sync'), 0);
  end loop;
  return n;
end $$;

-- ------------------------------------------------------------ Placement side
create or replace function plc.link_take_students(p_org uuid, p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_active jsonb; v_res jsonb := '{}'::jsonb; v_claims text := current_setting('request.jwt.claims', true); n_terms int := 0; n_status int := 0; r record;
begin
  select coalesce(jsonb_agg(x - 'status' - 'terms'), '[]'::jsonb) into v_active from jsonb_array_elements(p_rows) x where x ->> 'status' = 'active';
  if jsonb_array_length(v_active) > 0 then
    -- Placement's own import, as the trusted service (the dispatcher has no signed-in person)
    perform set_config('request.jwt.claims', '{"role": "service_role"}', true);
    v_res := plc._stu_import_core(p_org, 'campustwin', v_active, true);
    perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);
    insert into plc.academic_term (org_id, student_id, term, label, sgpa, credits, backlogs)
    select p_org, st.id, (t ->> 'term')::smallint, left(t ->> 'label', 40), (t ->> 'sgpa')::numeric, (t ->> 'credits')::numeric, coalesce((t ->> 'backlogs')::smallint, 0)
      from jsonb_array_elements(p_rows) x
      join plc.student st on st.org_id = p_org and st.source_product = 'campustwin' and st.source_ref = x ->> 'source_ref'
      cross join jsonb_array_elements(coalesce(x -> 'terms', '[]'::jsonb)) t
     where x ->> 'status' = 'active'
    on conflict (student_id, term) do update set label = excluded.label, sgpa = excluded.sgpa, credits = excluded.credits, backlogs = excluded.backlogs, updated_at = now()
      where (plc.academic_term.label, plc.academic_term.sgpa, plc.academic_term.credits, plc.academic_term.backlogs)
            is distinct from (excluded.label, excluded.sgpa, excluded.credits, excluded.backlogs);
    get diagnostics n_terms = row_count;
  end if;
  for r in
    select st.id, case x ->> 'status' when 'alumni' then 'graduated' else 'opted_out' end to_status,
           case x ->> 'status' when 'alumni' then 'Graduated (CampusTwin)' else 'Left the institution (CampusTwin)' end reason
      from jsonb_array_elements(p_rows) x
      join plc.student st on st.org_id = p_org and st.source_product = 'campustwin' and st.source_ref = x ->> 'source_ref'
     where x ->> 'status' in ('alumni', 'transferred')
       and st.status not in ('placed', 'debarred', 'graduated') and not (x ->> 'status' = 'transferred' and st.status = 'opted_out')
  loop
    perform plc._d_set_student_status(p_org, r.id, r.to_status, r.reason);
    n_status := n_status + 1;
  end loop;
  return jsonb_build_object('inserted', coalesce((v_res ->> 'inserted')::int, 0), 'updated', coalesce((v_res ->> 'updated')::int, 0),
                            'errors', coalesce(v_res -> 'errors', '[]'::jsonb), 'terms', n_terms, 'status', n_status);
end $$;

create or replace function plc.link_ct_students(p_event core.link_event) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_set jsonb := core.link_settings(p_event.account_id, 'campustwin_placement_students'); v_org uuid; v_ids bigint[]; v_rows jsonb;
begin
  if p_event.school_id is null or p_event.school_id not in (select core.account_schools(p_event.account_id)) then
    return jsonb_build_object('skipped', 'campus not in this account');
  end if;
  select o into v_org from core.account_orgs(p_event.account_id, 'placement') o
   order by (o::text = coalesce(v_set ->> 'placement_org', '')) desc, o limit 1;
  if v_org is null then return jsonb_build_object('skipped', 'no Placement org'); end if;
  select array_agg(x::bigint) into v_ids from jsonb_array_elements_text(p_event.payload -> 'student_ids') x;
  v_rows := public.link_placement_rows(p_event.school_id, v_ids, v_set);
  if jsonb_array_length(v_rows) = 0 then return jsonb_build_object('skipped', 'no eligible students'); end if;
  return plc.link_take_students(v_org, v_rows);
end $$;

revoke all on function public.link_placement_rows(bigint, bigint[], jsonb), public.link_placement_eligible(bigint, jsonb),
  core.link_students_emit(bigint, bigint[], text, text), public.link_people_results_emit(), public.link_people_student_status_emit(),
  core.link_placement_send(uuid), plc.link_take_students(uuid, jsonb), plc.link_ct_students(core.link_event)
  from public, anon, authenticated, service_role;

select core.link_register_handler('students.changed', 'campustwin_placement_students', 'placement', 'plc.link_ct_students');

commit;
notify pgrst, 'reload schema';
