-- =============================================================================
-- 1005: who sets up a new institution, and the "Get ready to go live" checklist (owner, 13 Dec 2026).
--
-- A new institution made at go-live (1003) has a main admin (made Principal) and, often, an IT coordinator, but no office login yet.
-- Programmes, departments, semesters, courses, the timetable and the fee structure could only be changed by the office, so the
-- main admin could not set up their own institution. Now ONE rule decides set-up everywhere:
--
--   app.can_set_up() = the office OR the IT coordinator (app.is_erp_coordinator: tick, position, or our support under a grant)
--                      OR the institution account's main / backup admin working at one of its campuses (app.is_main_admin_here()).
--   public.am_main_admin()  the same main-admin test for the app's session (src/lib/session.ts).
--
-- 1. Row rules: every set-up table that already lets the IT coordinator in (policy erp_setup) gets main_admin_setup for the main
--    admin (exam.assessment / assessment_type are marks, left out). academic_unit and position_title (closed to the head when an IT
--    coordinator exists) get it too. Fee set-up tables (structure, heads, instalments, late rules, concession types) and the
--    institution's own record (Settings > Institution, update only) get setup_rights = app.can_set_up(). Fee bills, payments and
--    student concessions are untouched (money stays with the office / finance).
-- 2. Set-up functions that said "only the office": the timetable (save, rules, shape, consecutive, saved notice), the current
--    semester, prerequisites, shared seats, imports of records (not past marks or hostel rooms), usual position titles and the
--    checklist's hide/show now ask app.can_set_up() as well (their old callers keep passing).
-- 3. The checklist: core.golive_checklist_for(school) (service role: the console shows the same progress, 1006) with a new first
--    step "domains" (the account's official email domains: office logins such as office@ and examcell@ need them), and
--    public.golive_checklist() = the caller check + that + can_set_up / main_admin for the screens.
-- Office-role official-email enforcement (0988) is unchanged: the main admin is a principal, not an office login.
-- Exam-cell work is NOT widened here (1004 decides it).
-- Self-test: scripts/test-1005.sql. Idempotent.
-- =============================================================================
begin;

-- ------------------------------------------------------------ the rule
create or replace function app.is_main_admin_here() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(auth.uid() is not null and public.current_school_id() is not null
                  and core.account_main_admin(core.account_of_school(public.current_school_id())), false)
$$;
revoke all on function app.is_main_admin_here() from public, anon;
grant execute on function app.is_main_admin_here() to authenticated, service_role;

create or replace function app.can_set_up() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(app.is_office(), false) or coalesce(app.is_erp_coordinator(), false) or app.is_main_admin_here()
$$;
revoke all on function app.can_set_up() from public, anon;
grant execute on function app.can_set_up() to authenticated, service_role;

create or replace function public.am_main_admin() returns boolean
language sql stable security definer set search_path = '' as $$ select app.is_main_admin_here() $$;
revoke all on function public.am_main_admin() from public, anon;
grant execute on function public.am_main_admin() to authenticated;

-- ------------------------------------------------------------ 1. row rules
do $do$
declare r record;
begin
  for r in select distinct p.schemaname s, p.tablename t from pg_policies p
            where p.policyname = 'erp_setup' and p.cmd = 'ALL' and not (p.schemaname = 'exam' and p.tablename in ('assessment', 'assessment_type'))
           union select 'public', 'academic_unit' union select 'public', 'position_title' loop
    execute format('drop policy if exists main_admin_setup on %I.%I', r.s, r.t);
    execute format('create policy main_admin_setup on %I.%I for all to authenticated using ((select app.is_main_admin_here())) with check ((select app.is_main_admin_here()))', r.s, r.t);
  end loop;
  for r in select * from (values ('fees', 'fee_structure'), ('fees', 'fee_head'), ('fees', 'fee_instalment'), ('fees', 'fee_late_rule'), ('fees', 'fee_concession_type')) v(s, t)
            where to_regclass(v.s || '.' || v.t) is not null loop
    execute format('drop policy if exists setup_rights on %I.%I', r.s, r.t);
    execute format('create policy setup_rights on %I.%I for all to authenticated using ((select app.can_set_up())) with check ((select app.can_set_up()))', r.s, r.t);
  end loop;
end $do$;

drop policy if exists setup_rights on public.school;
create policy setup_rights on public.school for update to authenticated
  using (id = (select public.current_school_id()) and (select app.can_set_up()))
  with check (id = (select public.current_school_id()) and (select app.can_set_up()));

-- ------------------------------------------------------------ 2. set-up functions
do $do$
declare r record; v text; w text;
begin
  for r in select p.oid, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname in ('save_generated_timetable', 'set_current_semester', 'set_timetable_consecutive',
                  'set_timetable_rules', 'set_timetable_shape', 'tell_timetable_saved', 'remove_course_prerequisite', 'save_course_prerequisite',
                  'set_course_shared_seats', 'ct_import', 'add_usual_titles', 'golive_dismiss') loop
    v := pg_get_functiondef(r.oid);
    w := v;
    if r.proname in ('save_generated_timetable', 'set_current_semester', 'set_timetable_consecutive', 'set_timetable_rules', 'set_timetable_shape', 'tell_timetable_saved') then
      w := replace(w, 'if not coalesce(app.is_office(), false) then', 'if not coalesce(app.can_set_up(), false) then');
    elsif r.proname in ('remove_course_prerequisite', 'save_course_prerequisite', 'set_course_shared_seats') then
      w := replace(w, 'coalesce(app.is_office(), false) or coalesce(app.is_admin_scope(), false)', 'coalesce(app.can_set_up(), false) or coalesce(app.is_admin_scope(), false)');
    elsif r.proname = 'ct_import' then
      w := replace(w, 'if not (app.is_admin_scope() or app.is_erp_coordinator()) then', 'if not (app.is_admin_scope() or app.can_set_up()) then');
      w := replace(w, 'if not (app.is_office() or app.is_erp_coordinator()) then', 'if not app.can_set_up() then');
    elsif r.proname = 'add_usual_titles' then
      w := replace(w, 'if not (coalesce(app.is_erp_coordinator(), false) or (not app.has_erp_coordinator()',
                      'if not (coalesce(app.is_erp_coordinator(), false) or app.is_main_admin_here() or (not app.has_erp_coordinator()');
    elsif r.proname = 'golive_dismiss' then
      w := replace(w, 'not (coalesce(app.is_erp_coordinator(), false) or', 'not (coalesce(app.can_set_up(), false) or coalesce(app.is_erp_coordinator(), false) or');
    end if;
    if w = v then raise exception '1005: % did not change (its check is not what this migration expects)', r.proname; end if;
    execute w;
  end loop;
end $do$;

-- ------------------------------------------------------------ 3. the checklist
create or replace function core.golive_checklist_for(p_school bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_school bigint := p_school; v_year bigint; v_he boolean; s public.school; r jsonb; v_doms int;
begin
  select * into s from public.school where id = v_school;
  if s.id is null then return null; end if;
  v_he := public.is_higher_ed(v_school);
  select y.id into v_year from public.academic_year y where y.school_id = v_school and y.is_current limit 1;
  select count(*) into v_doms from core.official_domain d where d.account_id = core.account_of_school(v_school);

  select jsonb_build_object(
    'higher_ed', v_he,
    'dismissed', exists (select 1 from public.golive_dismissal d where d.school_id = v_school),
    'domains', jsonb_build_object('done', v_doms > 0, 'count', v_doms),
    'year', jsonb_build_object('done', v_year is not null,
      'name', (select y.name from public.academic_year y where y.id = v_year)),
    'details', jsonb_build_object(
      'done', nullif(btrim(s.name), '') is not null and nullif(btrim(s.address), '') is not null
              and (nullif(btrim(s.phone), '') is not null or nullif(btrim(s.email), '') is not null)
              and (nullif(btrim(s.logo_url), '') is not null or nullif(btrim(s.emblem_path), '') is not null),
      'address', nullif(btrim(s.address), '') is not null,
      'contact', nullif(btrim(s.phone), '') is not null or nullif(btrim(s.email), '') is not null,
      'logo', nullif(btrim(s.logo_url), '') is not null or nullif(btrim(s.emblem_path), '') is not null),
    'classes', (select jsonb_build_object('done', count(distinct c.id) filter (where sec.id is not null) > 0,
                  'classes', count(distinct c.id), 'sections', count(sec.id),
                  'programmes', (select count(*) from public.programme p where p.school_id = v_school))
                  from public.class c left join public.section sec on sec.class_id = c.id
                 where c.school_id = v_school),
    'subjects', case when v_he then
                  (select jsonb_build_object('done', count(*) > 0, 'count', count(*)) from acad.programme_course pc where pc.school_id = v_school)
                else
                  (select jsonb_build_object('done', count(*) > 0, 'count', count(*)) from public.class_subject cs where cs.school_id = v_school)
                end,
    'staff', (select jsonb_build_object('done', count(*) filter (where st.role in ('subject_teacher', 'class_teacher')) > 0,
                'count', count(*), 'teachers', count(*) filter (where st.role in ('subject_teacher', 'class_teacher')))
                from public.staff st where st.school_id = v_school and st.left_on is null),
    'students', (select jsonb_build_object('done', count(*) > 0, 'count', count(*))
                   from public.student_enrollment e join public.student st on st.id = e.student_id
                  where e.school_id = v_school and e.academic_year_id = v_year and app.student_on_roll(st.status)),
    'fees', (select jsonb_build_object('done', count(*) > 0, 'count', count(*), 'classes', count(distinct fs.class_id))
               from fees.structure_rows(v_school, v_year) fs),
    'timetable', (select jsonb_build_object('done', count(*) > 0, 'periods', count(*), 'sections', count(distinct t.section_id))
                    from acad.timetable_slot t where t.school_id = v_school and t.academic_year_id = v_year),
    'sign_in', case when v_he then
                 jsonb_build_object(
                   'students', (select count(*) from public.profile p join public.student st on st.id = p.student_id
                                 where st.school_id = v_school and app.student_on_roll(st.status)),
                   'domains', coalesce(cardinality(s.allowed_email_domains), 0),
                   'done', coalesce(cardinality(s.allowed_email_domains), 0) > 0
                           or exists (select 1 from public.profile p join public.student st on st.id = p.student_id
                                       where st.school_id = v_school and app.student_on_roll(st.status)))
               else
                 jsonb_build_object(
                   'parents', (select count(*) from public.guardian g where g.school_id = v_school),
                   'signed_up', (select count(distinct p.guardian_id) from public.profile p join public.guardian g on g.id = p.guardian_id
                                  where g.school_id = v_school),
                   'codes', (select count(*) from public.parent_code pc where pc.school_id = v_school and pc.revoked_at is null),
                   'done', exists (select 1 from public.profile p join public.guardian g on g.id = p.guardian_id where g.school_id = v_school)
                           or exists (select 1 from public.parent_code pc where pc.school_id = v_school and pc.revoked_at is null))
               end
  ) into r;
  return r;
end $$;
revoke all on function core.golive_checklist_for(bigint) from public, anon, authenticated;
grant execute on function core.golive_checklist_for(bigint) to service_role;

create or replace function public.golive_checklist() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id();
begin
  if v_school is null then return null; end if;
  if not (coalesce(app.can_set_up(), false) or coalesce(app.is_admin_scope(), false) or coalesce(app.is_management(), false)) then
    return null;
  end if;
  return core.golive_checklist_for(v_school)
      || jsonb_build_object('can_set_up', coalesce(app.can_set_up(), false), 'main_admin', app.is_main_admin_here());
end $$;
revoke all on function public.golive_checklist() from public, anon;
grant execute on function public.golive_checklist() to authenticated, service_role;

commit;
