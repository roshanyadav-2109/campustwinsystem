-- 1118: trimester and quarter terms beside odd and even semesters (Digii comparison, row 4), colleges and universities only.
-- An institution says how many terms its year has: 2 (as today, and the default for everyone), 3 or 4. With 3 or 4 its year holds
-- "tri1".."tri3" or "qtr1".."qtr4", and a course's semester number runs 1 to 6 over two years of trimesters.
-- Only what is needed for the new kinds is added: the one list of semester kinds gets the new words (a guard keeps them away from
-- every institution that did not choose them), and wherever a function worked out "2 x year, less 1 when odd" it now asks one
-- small function that gives the same number for odd, even and summer. test-1118 compares old and new for every year and kind, and
-- the results of every section of the test institutions.

alter table public.school add column if not exists terms_per_year smallint not null default 2 check (terms_per_year in (2, 3, 4));

alter table public.semester drop constraint if exists semester_kind_check;
alter table public.semester add constraint semester_kind_check check (kind in ('odd', 'even', 'summer', 'tri1', 'tri2', 'tri3', 'qtr1', 'qtr2', 'qtr3', 'qtr4'));

/* ---- the small functions ---- */
/* the term's place in its year: odd 1, even 2; nothing for a summer semester */
create or replace function app.term_no(p_kind text) returns smallint language sql immutable set search_path = '' as $$
  select (case p_kind when 'odd' then 1 when 'even' then 2 when 'tri1' then 1 when 'tri2' then 2 when 'tri3' then 3 when 'qtr1' then 1 when 'qtr2' then 2 when 'qtr3' then 3 when 'qtr4' then 4 end)::smallint;
$$;
create or replace function app.terms_in(p_kind text) returns int language sql immutable set search_path = '' as $$
  select case when p_kind like 'tri%' then 3 when p_kind like 'qtr%' then 4 else 2 end;
$$;
/* the semester number a class of this year is in: 2nd year, odd = 3 */
create or replace function app.sem_no(p_year int, p_kind text) returns int language sql immutable set search_path = '' as $$
  select app.terms_in(p_kind) * (p_year - 1) + coalesce(app.term_no(p_kind), 2)::int;
$$;
/* a course of semester n is taught in this kind of term */
create or replace function app.same_term(p_semester_no int, p_kind text) returns boolean language sql immutable set search_path = '' as $$
  select p_semester_no % app.terms_in(p_kind) = coalesce(app.term_no(p_kind), 2) % app.terms_in(p_kind);
$$;
/* an exam or test of term n belongs to this semester (terms beyond an odd-even year's two match any, as before) */
create or replace function app.kind_is_term(p_kind text, p_term int) returns boolean language sql immutable set search_path = '' as $$
  select case when p_kind like 'tri%' or p_kind like 'qtr%' then p_term is null or app.term_no(p_kind) = p_term
              when p_term = 1 then p_kind = 'odd' when p_term = 2 then p_kind = 'even' else true end;
$$;
/* "odd semester", "trimester 1" */
create or replace function app.term_label(p_kind text) returns text language sql immutable set search_path = '' as $$
  select case when p_kind like 'tri%' then 'trimester ' || right(p_kind, 1) when p_kind like 'qtr%' then 'quarter ' || right(p_kind, 1) else p_kind || ' semester' end;
$$;
create or replace function app.term_title(p_kind text) returns text language sql immutable set search_path = '' as $$
  select upper(left(app.term_label(p_kind), 1)) || substr(app.term_label(p_kind), 2);
$$;
create or replace function app.terms_here() returns int language sql stable security definer set search_path = '' as $$
  select coalesce((select s.terms_per_year::int from public.school s where s.id = public.current_school_id()), 2);
$$;
/* the year a semester number falls in: semester 3 is year 2 (year 1 with trimesters) */
create or replace function app.year_of_sem(p_semester_no int) returns int language sql stable security definer set search_path = '' as $$
  select (p_semester_no + app.terms_here() - 1) / app.terms_here();
$$;
grant execute on function app.term_no(text), app.terms_in(text), app.sem_no(int, text), app.same_term(int, text), app.kind_is_term(text, int), app.term_label(text), app.term_title(text) to authenticated, service_role;
revoke all on function app.terms_here(), app.year_of_sem(int) from public, anon;

/* ---- the setting, and its guard ---- */
create or replace function app.term_kind_guard() returns trigger language plpgsql security definer set search_path = '' as $$
declare v int;
begin
  if tg_op = 'UPDATE' and new.kind is not distinct from old.kind then return new; end if;
  select terms_per_year into v from public.school where id = new.school_id;
  if v = 2 and new.kind not in ('odd', 'even', 'summer') then raise exception 'This institution''s year has odd and even semesters'; end if;
  if v = 3 and new.kind not in ('tri1', 'tri2', 'tri3') then raise exception 'This institution''s year has three trimesters'; end if;
  if v = 4 and new.kind not in ('qtr1', 'qtr2', 'qtr3', 'qtr4') then raise exception 'This institution''s year has four quarters'; end if;
  return new;
end $$;
drop trigger if exists trg_term_kind_guard on public.semester;
create trigger trg_term_kind_guard before insert or update of kind on public.semester for each row execute function app.term_kind_guard();

create or replace function app.terms_per_year_guard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.terms_per_year is not distinct from old.terms_per_year then return new; end if;
  if not public.is_higher_ed(new.id) then raise exception 'Trimesters and quarters are for colleges and universities'; end if;
  if exists (select 1 from acad.course_registration r where r.school_id = new.id) or exists (select 1 from exam.semester_result r where r.school_id = new.id) or exists (select 1 from acad.semester_registration r where r.school_id = new.id) then
    raise exception 'Students are already registered or have results: the number of terms in a year cannot change now'; end if;
  return new;
end $$;
drop trigger if exists trg_terms_per_year_guard on public.school;
create trigger trg_terms_per_year_guard before update of terms_per_year on public.school for each row execute function app.terms_per_year_guard();

create or replace function public.set_terms_per_year(p_terms int) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(app.can_set_up(), false) or not app.not_device() then raise exception 'Only the office can change this'; end if;
  if p_terms is null or p_terms not in (2, 3, 4) then raise exception 'A year has 2, 3 or 4 terms'; end if;
  update public.school set terms_per_year = p_terms where id = public.current_school_id();
end $$;
create or replace function public.terms_per_year() returns int language sql stable security definer set search_path = '' as $$ select app.terms_here(); $$;
revoke all on function public.set_terms_per_year(int), public.terms_per_year(), app.term_kind_guard(), app.terms_per_year_guard() from public, anon;
grant execute on function public.set_terms_per_year(int), public.terms_per_year() to authenticated;

/* ---- the functions that work out a semester ----
   Each keeps its present text; only the expression named here is exchanged, and the change stops if it is not found as often as expected. */
create function pg_temp.swap(p_fn text, p_old text, p_new text, p_times int default 1) returns void language plpgsql as $$
declare d text; n int; o oid;
begin
  select count(*), min(p.oid) into n, o from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname || '.' || p.proname = p_fn;
  if n <> 1 then raise exception '%: % functions of that name', p_fn, n; end if;
  d := replace(pg_get_functiondef(o), E'\r', '');
  n := (length(d) - length(replace(d, p_old, ''))) / length(p_old);
  if position(p_new in d) > 0 and (n = 0 or position(p_old in p_new) > 0) then return; end if;   -- run again: already exchanged
  if n <> p_times then raise exception '%: found % times, expected %: %', p_fn, n, p_times, p_old; end if;
  execute replace(d, p_old, p_new);
end $$;
do $$
declare odd1 text := '(case s.kind when ''odd'' then 1 when ''even'' then 2 end)'; c_num text := '(2 * c.year_no - case when s.kind = ''odd'' then 1 else 0 end)'; yr text := '(pc.semester_no + 1) / 2';
begin
  -- results
  perform pg_temp.swap('public.compute_course_results', 's.kind not in (''odd'', ''even'')', 'app.term_no(s.kind) is null');
  perform pg_temp.swap('public.compute_course_results', 'case when s.kind = ''odd'' then 1 else 2 end', 'app.term_no(s.kind)');
  perform pg_temp.swap('public.publish_semester_results', '(2 * c.year_no - case when v_sem.kind = ''odd'' then 1 else 0 end)', 'app.sem_no(c.year_no, v_sem.kind)');
  perform pg_temp.swap('public.result_hold_reason', 'case sm.kind when ''odd'' then 1 when ''even'' then 2 end', 'app.term_no(sm.kind)', 2);
  perform pg_temp.swap('public.save_backlog_marks', 'case when s.kind = ''odd'' then 1 else 2 end', 'coalesce(app.term_no(s.kind), 2)');
  perform pg_temp.swap('public.guard_published_marks', odd1, 'app.term_no(s.kind)');
  perform pg_temp.swap('public.guard_signed_cia', odd1, 'app.term_no(s.kind)');
  perform pg_temp.swap('app.obe_part_mark_guard', odd1, 'app.term_no(s.kind)', 2);
  perform pg_temp.swap('app.marks_term_on', '(case s.kind when ''odd'' then 1 else 2 end)', 'app.term_no(s.kind)');
  perform pg_temp.swap('app.marks_term_on', 's.kind in (''odd'', ''even'')', 'app.term_no(s.kind) is not null');
  perform pg_temp.swap('public.project_send_marks', 'case v_sem_kind when ''odd'' then 1 when ''even'' then 2 end', 'app.term_no(v_sem_kind)');
  perform pg_temp.swap('public.homework_send_marks', 'if p_term is null or p_term not in (1, 2, 3) or (p_term = 3 and public.is_higher_ed(h.school_id))',
    'if p_term is null or (p_term not in (1, 2, 3) and not (p_term = 4 and app.terms_here() = 4)) or (p_term = 3 and public.is_higher_ed(h.school_id) and app.terms_here() < 3)');
  -- exams
  perform pg_temp.swap('app.exam_semester', 'm.kind = case s.term when 1 then ''odd'' when 2 then ''even'' else m.kind end', 'app.kind_is_term(m.kind, s.term)');
  perform pg_temp.swap('app.absence_slot', 'm.kind = case s.term when 1 then ''odd'' when 2 then ''even'' else m.kind end', 'app.kind_is_term(m.kind, s.term)');
  perform pg_temp.swap('public.slot_candidates', 'm.kind = case s.term when 1 then ''odd'' when 2 then ''even'' else m.kind end', 'app.kind_is_term(m.kind, s.term)');
  perform pg_temp.swap('public.slot_candidates', yr, 'app.year_of_sem(pc.semester_no)');
  perform pg_temp.swap('public.prepare_admit_cards', 'kind = case v_s.term when 1 then ''odd'' when 2 then ''even'' else kind end', 'app.kind_is_term(kind, v_s.term)');
  perform pg_temp.swap('public.exam_cell_overview', 'm.kind in (''odd'', ''even'')', 'app.term_no(m.kind) is not null');
  perform pg_temp.swap('public.naac_exam_metrics', 'sm.kind = case es.term when 1 then ''odd'' when 2 then ''even'' end', 'app.term_no(sm.kind) = es.term');
  perform pg_temp.swap('public.my_exam_offers', yr, 'app.year_of_sem(pc.semester_no)');
  -- registration
  perform pg_temp.swap('public.student_semester', c_num, 'app.sem_no(c.year_no, s.kind)');
  perform pg_temp.swap('public.student_semester', 's.kind in (''odd'', ''even'')', 'app.term_no(s.kind) is not null');
  perform pg_temp.swap('public.register_core_courses', '2 * c.year_no - case when s.kind = ''odd'' then 1 else 0 end', 'app.sem_no(c.year_no, s.kind)');
  perform pg_temp.swap('public.register_core_courses', 's.kind in (''odd'', ''even'')', 'app.term_no(s.kind) is not null');
  perform pg_temp.swap('public.open_semester_registration', c_num, 'app.sem_no(c.year_no, s.kind)');
  perform pg_temp.swap('public.open_semester_registration', 's.kind not in (''odd'', ''even'')', 'app.term_no(s.kind) is null');
  perform pg_temp.swap('public.enrollment_registration_sync', '(2 * c.year_no - case when v_sem.kind = ''odd'' then 1 else 0 end)', 'app.sem_no(c.year_no, v_sem.kind)', 2);
  perform pg_temp.swap('public.enrollment_registration_sync', 'kind in (''odd'', ''even'')', 'app.term_no(kind) is not null');
  perform pg_temp.swap('app.allot_candidates', c_num, 'app.sem_no(c.year_no, s.kind)');
  perform pg_temp.swap('app.promote_waitlist', '(2 * c.year_no - case when sm.kind = ''odd'' then 1 else 0 end)', 'app.sem_no(c.year_no, sm.kind)');
  perform pg_temp.swap('public.course_changes', 'pc.semester_no % 2 = case when s.kind = ''odd'' then 1 else 0 end', 'app.same_term(pc.semester_no, s.kind)');
  perform pg_temp.swap('public.register_repeat_course', 's.kind not in (''odd'', ''even'')', 'app.term_no(s.kind) is null');
  perform pg_temp.swap('public.register_repeat_course', 'pc.semester_no % 2 <> (case when s.kind = ''odd'' then 1 else 0 end)', 'not app.same_term(pc.semester_no, s.kind)');
  perform pg_temp.swap('public.register_repeat_course', 'case when pc.semester_no % 2 = 1 then ''odd'' else ''even'' end', 'case when app.terms_in(s.kind) > 2 then ''other'' when pc.semester_no % 2 = 1 then ''odd'' else ''even'' end');
  perform pg_temp.swap('public.register_repeat_course', yr, 'app.year_of_sem(pc.semester_no)');
  perform pg_temp.swap('public.repeat_issues', yr, 'app.year_of_sem(pc.semester_no)', 2);
  perform pg_temp.swap('app.repeat_section', '(p_semester_no + 1) / 2', 'app.year_of_sem(p_semester_no)');
  -- the rest
  perform pg_temp.swap('public.faculty_workload', '2 * cl.year_no - case when s.kind = ''odd'' then 1 else 0 end', 'app.sem_no(cl.year_no, s.kind)');
  perform pg_temp.swap('app._cfb_targets', 'case sm.kind when ''odd'' then 1 when ''even'' then 0 else null end', 'case sm.kind when ''odd'' then 1 when ''even'' then 0 else app.terms_in(sm.kind) - app.term_no(sm.kind) end');
  perform pg_temp.swap('app._cfb_targets', 'cl.year_no * 2 - v_par', 'cl.year_no * app.terms_in(sm.kind) - v_par');
  perform pg_temp.swap('app.promotion_standing', 'ru.must_clear_year * 2', 'ru.must_clear_year * app.terms_here()');
  perform pg_temp.swap('app.promotion_standing', '(coalesce(st.entry_semester, 1) - 1) / 2', '(coalesce(st.entry_semester, 1) - 1) / app.terms_here()');
  perform pg_temp.swap('public.nep_apply', '2 * coalesce(pl.year_no, 0)', 'app.terms_here() * coalesce(pl.year_no, 0)');
  perform pg_temp.swap('public.homework_file_begin', '(coalesce(v_cls.year_no, 1) - 1) * 2 + case when sm.kind = ''even'' then 2 else 1 end',
    'case when app.terms_in(sm.kind) > 2 then app.sem_no(coalesce(v_cls.year_no, 1), sm.kind) else (coalesce(v_cls.year_no, 1) - 1) * 2 + case when sm.kind = ''even'' then 2 else 1 end end');
  perform pg_temp.swap('public.link_placement_rows', 'case sm.kind when ''odd'' then 1 when ''even'' then 2 end', 'app.term_no(sm.kind)');
  -- its name in lists: the same words for odd, even and summer
  perform pg_temp.swap('public.cfb_windows', 'case s.kind when ''odd'' then ''odd'' when ''even'' then ''even'' else ''summer'' end || '' semester''', 'app.term_label(s.kind)', 2);
  perform pg_temp.swap('public.project_home', 's.kind || '' semester''', 'app.term_label(s.kind)');
  perform pg_temp.swap('public.project_marks_sheet', 's.kind || '' semester''', 'app.term_label(s.kind)');
  perform pg_temp.swap('public.statistics_for', 'm.kind || '' '' ||', 'replace(app.term_label(m.kind), '' semester'', '''') || '' '' ||');
  perform pg_temp.swap('public.talk_my_spaces', 'initcap(sm.kind) || '' semester', 'app.term_title(sm.kind) || ''');
  perform pg_temp.swap('public.talk_space_view', 'initcap(sm.kind) || '' semester', 'app.term_title(sm.kind) || ''');
  perform pg_temp.swap('public.withhold_result', 'initcap(s.kind) || '' semester ''', 'app.term_title(s.kind) || '' ''');
end $$;
drop function pg_temp.swap(text, text, text, int);
notify pgrst, 'reload schema';
