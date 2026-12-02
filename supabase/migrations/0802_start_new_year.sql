-- 0802 "Start the new year": the office (or the head) makes the next academic year the current one, from the Promotion page.
-- Before: the office could create next year and promote into it, but nothing in the app made it current ("ask support").
--
-- How "current" is stored (LIVE, read before writing): public.academic_year.is_current, one per institution
-- (unique partial index one_current_year). app.current_year_id(), getCurrentYear() in the app and the shared reference copy
-- all read that flag. Colleges and universities also have public.semester.is_current (uq_semester_current, one per
-- institution), set by public.set_current_semester (office); semesters hang off a year.
--
-- public.year_switch_check(): the checklist, with real counts, for the current year -> the next year by start date:
--   * BLOCK  promotion not committed for every class or programme year (a student enrolled last year, on the rolls, with no
--            promotion outcome and no enrolment next year). The same count the Promotion page ticks show (acad.promotion
--            rows per student for the next year). Colleges and universities: students of a final programme year (no next
--            year in that programme) finish through Graduation, so they are a warning, not a block.
--   * WARN   marks/results not released (assessments, exam sessions, course results of last year's semesters);
--            fee amounts for the new year missing; timetable/allotments for the new year missing; transport riders and
--            concessions not carried over; last year's unpaid bills (they stay on the Dues list as arrears).
-- public.year_switch_start(p_from, p_to, p_force): atomic and audited. Refuses unless p_from is still the current year and
--   p_to is the very next year (so a second click, or a stale screen, cannot switch twice), refuses on a block, and refuses
--   warnings unless p_force ("Start anyway"). Colleges/universities: the new year's earliest semester becomes current; if
--   the new year has no semesters yet, last year's are copied one year on (dates only) and the first is made current.
--   Demo logins (0255 rule) cannot switch. Every switch is a row in public.year_switch (who, when, what it saw, what it changed),
--   and academic_year/semester changes also go through the usual change log trigger.
-- public.year_switch_undo(p_switch, p_reason): CampusTwin Support only (a support session with write access to this
--   institution), the same India day only, and only while nothing has moved on (the new year is still current).
--   Old-year data is never touched by a switch, so it stays readable and undo only flips the flags back.
-- Links: nothing in the other products keys on the current-year flag. HR holidays into the calendar pick the year by date
--   (public.link_hr_holiday), fee postings carry their own dates, Finance keeps its own financial year, and Placement's
--   "final-year students" are read fresh on each sync. So no link event is needed.

begin;

create table if not exists public.year_switch (
  id bigint generated always as identity primary key,
  school_id bigint not null references public.school(id) on delete cascade,
  from_year_id bigint not null references public.academic_year(id),
  to_year_id bigint not null references public.academic_year(id),
  from_semester_id bigint references public.semester(id) on delete set null,
  to_semester_id bigint references public.semester(id) on delete set null,
  created_semesters bigint[] not null default '{}',
  forced boolean not null default false,
  checklist jsonb not null,
  switched_by uuid,
  switched_by_name text,
  switched_at timestamptz not null default now(),
  undone_at timestamptz,
  undone_by text,
  undo_reason text
);
create index if not exists year_switch_school on public.year_switch (school_id, switched_at desc);
alter table public.year_switch enable row level security;
drop policy if exists tenant_isolation on public.year_switch;
create policy tenant_isolation on public.year_switch as restrictive for all to authenticated
  using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()));
drop policy if exists year_switch_read on public.year_switch;
create policy year_switch_read on public.year_switch for select to authenticated
  using ((select app.is_admin_scope() or app.is_management() or coalesce(app.is_erp_coordinator(), false) or app.is_support_writer()));
revoke all on public.year_switch from public, anon;
grant select on public.year_switch to authenticated;

-- The facts behind the checklist (no permission check: called only by the functions below).
create or replace function app.year_switch_facts(p_school bigint, p_from bigint, p_to bigint)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_he boolean := public.is_higher_ed(p_school); r jsonb; v_pending int; v_final int; v_students int; v_classes jsonb;
begin
  -- students on last year's rolls and what has been decided for next year (same base as promotable_classes: status active)
  with base as (
    select e.student_id, c.id as class_id, c.name as class_name, c.level,
           (v_he and c.programme_id is not null
             and not exists (select 1 from public.class c2 where c2.school_id = p_school and c2.programme_id = c.programme_id and c2.year_no = c.year_no + 1)) as he_final,
           exists (select 1 from acad.promotion p where p.student_id = e.student_id and p.to_year_id = p_to)
             or exists (select 1 from public.student_enrollment e2 where e2.student_id = e.student_id and e2.academic_year_id = p_to) as decided
      from public.student_enrollment e
      join public.student st on st.id = e.student_id and st.status = 'active'
      join public.section sec on sec.id = e.section_id
      join public.class c on c.id = sec.class_id
     where e.school_id = p_school and e.academic_year_id = p_from)
  select count(*) filter (where not decided and not he_final), count(*) filter (where not decided and he_final), count(*),
         coalesce((select jsonb_agg(jsonb_build_object('class', x.class_name, 'pending', x.n) order by x.level, x.class_name)
                     from (select class_name, level, count(*) n from base where not decided and not he_final group by class_id, class_name, level) x), '[]'::jsonb)
    into v_pending, v_final, v_students, v_classes
    from base;

  select jsonb_build_object(
    'higher_ed', v_he,
    'promotion', jsonb_build_object('students', v_students, 'pending', v_pending, 'final_year_pending', v_final, 'classes', v_classes),
    'results', jsonb_build_object(
      'assessments', (select count(*) from exam.assessment a where a.school_id = p_school and a.academic_year_id = p_from and not a.is_published),
      'sessions', (select count(*) from exam.exam_session s where s.school_id = p_school and s.academic_year_id = p_from and s.published_at is null),
      'course_results', (select count(*) from exam.course_result cr join public.semester sm on sm.id = cr.semester_id
                          where cr.school_id = p_school and sm.academic_year_id = p_from and cr.published_at is null)),
    'fees', jsonb_build_object(
      'structure_rows', (select count(*) from fees.fee_structure f where f.school_id = p_school and f.academic_year_id = p_to and f.amount > 0),
      'structure_last_year', (select count(*) from fees.fee_structure f where f.school_id = p_school and f.academic_year_id = p_from and f.amount > 0),
      'open_bills', (select count(*) from fees.fee_invoice i where i.school_id = p_school and i.academic_year_id = p_from and i.status in ('due', 'part')),
      'open_amount', (select coalesce(sum(i.amount - i.paid_amount), 0) from fees.fee_invoice i where i.school_id = p_school and i.academic_year_id = p_from and i.status in ('due', 'part'))),
    'setup', jsonb_build_object(
      'sections', (select count(distinct e.section_id) from public.student_enrollment e where e.school_id = p_school and e.academic_year_id = p_to),
      'enrolled', (select count(*) from public.student_enrollment e where e.school_id = p_school and e.academic_year_id = p_to),
      'timetable_sections', (select count(distinct t.section_id) from acad.timetable_slot t where t.school_id = p_school and t.academic_year_id = p_to),
      'allotments', (select count(*) from public.teacher_allotment a where a.school_id = p_school and a.academic_year_id = p_to),
      'allotments_last_year', (select count(*) from public.teacher_allotment a where a.school_id = p_school and a.academic_year_id = p_from),
      'transport', (select count(*) from ops.student_transport t where t.school_id = p_school and t.academic_year_id = p_to and t.is_active),
      'transport_last_year', (select count(*) from ops.student_transport t where t.school_id = p_school and t.academic_year_id = p_from and t.is_active),
      'concessions', (select count(*) from fees.student_concession c where c.school_id = p_school and c.academic_year_id = p_to),
      'concessions_last_year', (select count(*) from fees.student_concession c where c.school_id = p_school and c.academic_year_id = p_from)),
    'semesters', case when v_he then jsonb_build_object(
      'next_year', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'kind', s.kind, 'starts_on', s.starts_on) order by s.starts_on), '[]'::jsonb)
                      from public.semester s where s.school_id = p_school and s.academic_year_id = p_to),
      'this_year', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'kind', s.kind, 'starts_on', s.starts_on) order by s.starts_on), '[]'::jsonb)
                      from public.semester s where s.school_id = p_school and s.academic_year_id = p_from)) end
  ) into r;
  return r;
end $$;
revoke all on function app.year_switch_facts(bigint, bigint, bigint) from public, anon, authenticated;

-- What would block or warn, as codes the screen words.
create or replace function app.year_switch_verdict(p_facts jsonb)
returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object(
    'blocks', to_jsonb(array_remove(array[
      case when (p_facts -> 'promotion' ->> 'pending')::int > 0 then 'promotion' end], null)),
    'warnings', to_jsonb(array_remove(array[
      case when (p_facts -> 'promotion' ->> 'final_year_pending')::int > 0 then 'final_year' end,
      case when (p_facts -> 'results' ->> 'assessments')::int + (p_facts -> 'results' ->> 'sessions')::int + (p_facts -> 'results' ->> 'course_results')::int > 0 then 'results' end,
      case when (p_facts -> 'fees' ->> 'structure_rows')::int = 0 then 'fees' end,
      case when (p_facts -> 'setup' ->> 'timetable_sections')::int < (p_facts -> 'setup' ->> 'sections')::int
             or (p_facts -> 'setup' ->> 'sections')::int = 0 then 'timetable' end,
      case when (p_facts -> 'setup' ->> 'allotments')::int = 0 and (p_facts -> 'setup' ->> 'allotments_last_year')::int > 0 then 'allotments' end,
      case when (p_facts -> 'setup' ->> 'transport')::int = 0 and (p_facts -> 'setup' ->> 'transport_last_year')::int > 0 then 'transport' end,
      case when (p_facts -> 'setup' ->> 'concessions')::int = 0 and (p_facts -> 'setup' ->> 'concessions_last_year')::int > 0 then 'concessions' end,
      case when (p_facts -> 'fees' ->> 'open_bills')::int > 0 then 'arrears' end,
      case when (p_facts ->> 'higher_ed')::boolean and jsonb_array_length(coalesce(p_facts -> 'semesters' -> 'next_year', '[]'::jsonb)) = 0 then 'semesters' end], null)));
$$;
revoke all on function app.year_switch_verdict(jsonb) from public, anon, authenticated;

-- The current year and the next one by start date, for this institution.
create or replace function app.year_switch_pair(p_school bigint, out from_id bigint, out to_id bigint)
language sql stable security definer set search_path = '' as $$
  select f.id, (select t.id from public.academic_year t where t.school_id = p_school and t.start_date > f.start_date order by t.start_date limit 1)
    from public.academic_year f where f.school_id = p_school and f.is_current limit 1;
$$;
revoke all on function app.year_switch_pair(bigint) from public, anon, authenticated;

-- The checklist for the Promotion page (office and head; support may look too).
create or replace function public.year_switch_check()
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_from bigint; v_to bigint; f jsonb; v_last public.year_switch;
begin
  if v_school is null or not (coalesce(app.is_admin_scope(), false) or coalesce(app.is_support_writer(), false)) then return null; end if;
  select * into v_last from public.year_switch w where w.school_id = v_school order by w.switched_at desc limit 1;
  select p.from_id, p.to_id into v_from, v_to from app.year_switch_pair(v_school) p;
  if v_from is null then return jsonb_build_object('state', 'no_current_year'); end if;
  if v_to is null then
    return jsonb_build_object('state', 'no_next_year',
      'from', (select jsonb_build_object('id', y.id, 'name', y.name) from public.academic_year y where y.id = v_from),
      'last_switch', case when v_last.id is not null then jsonb_build_object('id', v_last.id, 'switched_at', v_last.switched_at,
        'by', v_last.switched_by_name, 'undone_at', v_last.undone_at,
        'from', (select y.name from public.academic_year y where y.id = v_last.from_year_id),
        'to', (select y.name from public.academic_year y where y.id = v_last.to_year_id)) end);
  end if;
  f := app.year_switch_facts(v_school, v_from, v_to);
  return jsonb_build_object('state', 'ready',
    'from', (select jsonb_build_object('id', y.id, 'name', y.name, 'start_date', y.start_date, 'end_date', y.end_date) from public.academic_year y where y.id = v_from),
    'to', (select jsonb_build_object('id', y.id, 'name', y.name, 'start_date', y.start_date, 'end_date', y.end_date) from public.academic_year y where y.id = v_to),
    'facts', f) || app.year_switch_verdict(f);
end $$;
revoke all on function public.year_switch_check() from public, anon;
grant execute on function public.year_switch_check() to authenticated;

-- Switch. Atomic: both flags, the semester flag and the log row, or nothing.
create or replace function public.year_switch_start(p_from bigint, p_to bigint, p_force boolean default false)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_school bigint := public.current_school_id(); v_from bigint; v_to bigint; f jsonb; v jsonb;
  v_he boolean; v_prev_sem bigint; v_new_sem bigint; v_made bigint[] := '{}'; v_id bigint; v_shift interval;
begin
  if v_school is null or not coalesce(app.is_admin_scope(), false) then
    raise exception 'Only the office or the head can start the new year' using errcode = 'P0001';
  end if;
  if app.is_demo() then raise exception 'This is a demo account, so this change is switched off.' using errcode = 'P0001'; end if;
  -- one switch at a time per institution
  perform pg_advisory_xact_lock(hashtextextended('year_switch:' || v_school, 0));
  perform 1 from public.academic_year y where y.school_id = v_school for update;
  select p.from_id, p.to_id into v_from, v_to from app.year_switch_pair(v_school) p;
  if v_from is distinct from p_from then
    raise exception 'The current year has already changed. Reload the page' using errcode = 'P0001';
  end if;
  if v_to is null or v_to is distinct from p_to then
    raise exception 'That is not the next year. Reload the page' using errcode = 'P0001';
  end if;
  f := app.year_switch_facts(v_school, v_from, v_to);
  v := app.year_switch_verdict(f);
  if jsonb_array_length(v -> 'blocks') > 0 then
    raise exception 'Finish promotion first: % students of % still have no outcome for the new year',
      f -> 'promotion' ->> 'pending', (select y.name from public.academic_year y where y.id = v_from) using errcode = 'P0001';
  end if;
  if jsonb_array_length(v -> 'warnings') > 0 and not coalesce(p_force, false) then
    raise exception 'Some things are not ready yet. Check the list and choose Start anyway if you want to go ahead' using errcode = 'P0001';
  end if;

  update public.academic_year set is_current = false where id = v_from and school_id = v_school;
  update public.academic_year set is_current = true where id = v_to and school_id = v_school;

  v_he := (f ->> 'higher_ed')::boolean;
  if v_he then
    select s.id into v_prev_sem from public.semester s where s.school_id = v_school and s.is_current limit 1;
    if not exists (select 1 from public.semester s where s.school_id = v_school and s.academic_year_id = v_to) then
      -- copy last year's semesters one year on (dates only; windows and fees are set again in Settings > Programmes)
      v_shift := (select y2.start_date - y1.start_date from public.academic_year y1, public.academic_year y2 where y1.id = v_from and y2.id = v_to) * interval '1 day';
      with made as (
        insert into public.semester (school_id, academic_year_id, kind, starts_on, ends_on, is_current)
        select v_school, v_to, s.kind, (s.starts_on + v_shift)::date, (s.ends_on + v_shift)::date, false
          from public.semester s where s.school_id = v_school and s.academic_year_id = v_from
        returning id)
      select coalesce(array_agg(id), '{}') into v_made from made;
    end if;
    select s.id into v_new_sem from public.semester s where s.school_id = v_school and s.academic_year_id = v_to order by s.starts_on, s.id limit 1;
    if v_new_sem is not null then
      update public.semester set is_current = false where school_id = v_school and is_current and id <> v_new_sem;
      update public.semester set is_current = true where id = v_new_sem and school_id = v_school;
    end if;
  end if;

  insert into public.year_switch (school_id, from_year_id, to_year_id, from_semester_id, to_semester_id, created_semesters, forced, checklist,
                                  switched_by, switched_by_name)
  values (v_school, v_from, v_to, v_prev_sem, v_new_sem, v_made, coalesce(p_force, false) and jsonb_array_length(v -> 'warnings') > 0,
          f || v, auth.uid(), (select st.full_name from public.staff st where st.id = app.my_staff_id()))
  returning id into v_id;
  return jsonb_build_object('switch_id', v_id, 'from', v_from, 'to', v_to, 'semester', v_new_sem, 'semesters_made', cardinality(v_made));
end $$;
revoke all on function public.year_switch_start(bigint, bigint, boolean) from public, anon;
grant execute on function public.year_switch_start(bigint, bigint, boolean) to authenticated;

-- Undo: CampusTwin Support only, the same India day, while the new year is still the current one.
create or replace function public.year_switch_undo(p_switch bigint, p_reason text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); w public.year_switch; v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if v_school is null or not coalesce(app.is_support_writer(), false) then
    raise exception 'Only CampusTwin Support can undo a year switch' using errcode = 'P0001';
  end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'Say why the switch is undone' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtextextended('year_switch:' || v_school, 0));
  select * into w from public.year_switch where id = p_switch and school_id = v_school for update;
  if w.id is null then raise exception 'That switch could not be found' using errcode = 'P0001'; end if;
  if w.undone_at is not null then raise exception 'This switch was already undone' using errcode = 'P0001'; end if;
  if (w.switched_at at time zone 'Asia/Kolkata')::date <> v_today then
    raise exception 'A switch can be undone only on the day it was made' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.year_switch x where x.school_id = v_school and x.switched_at > w.switched_at) then
    raise exception 'A later switch was made; undo that one first' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.academic_year y where y.id = w.to_year_id and y.school_id = v_school and y.is_current) then
    raise exception 'The new year is no longer the current one' using errcode = 'P0001';
  end if;
  update public.academic_year set is_current = false where id = w.to_year_id and school_id = v_school;
  update public.academic_year set is_current = true where id = w.from_year_id and school_id = v_school;
  if w.from_semester_id is not null then
    update public.semester set is_current = false where school_id = v_school and is_current and id <> w.from_semester_id;
    update public.semester set is_current = true where id = w.from_semester_id and school_id = v_school;
  elsif w.to_semester_id is not null then
    update public.semester set is_current = false where id = w.to_semester_id and school_id = v_school;
  end if;
  -- semesters the switch copied are left in place (empty, not current); the office may change or use them next time
  update public.year_switch set undone_at = now(), undone_by = coalesce(app.support_actor_name(), 'CampusTwin Support'), undo_reason = left(btrim(p_reason), 300)
   where id = w.id;
  perform app.support_log(v_school, 'change', 'Year switch undone', 'School year', left('Back to ' || (select y.name from public.academic_year y where y.id = w.from_year_id) || ': ' || btrim(p_reason), 300),
    jsonb_build_object('switch_id', w.id, 'from_year', w.from_year_id, 'to_year', w.to_year_id),
    (select g.officer_id from public.support_grant g where g.id = app.support_grant_id()));
  return jsonb_build_object('undone', w.id, 'current', w.from_year_id);
end $$;
revoke all on function public.year_switch_undo(bigint, text) from public, anon;
grant execute on function public.year_switch_undo(bigint, text) to authenticated;

commit;

notify pgrst, 'reload schema';
