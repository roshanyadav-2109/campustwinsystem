-- =============================================================================
-- 0941: promotion rules for colleges and universities (schools keep the class teacher -> principal flow).
--   * acad.promotion_rule: per programme and year, to move up: minimum credits earned (all years so far, lateral
--     exemptions and transferred credits included), at most N backlogs (ATKT, "allowed to keep terms"; 0 = no ATKT,
--     blank = any number), and optionally "every course of year K and before passed".
--   * acad.programme_time_limit: maximum years to finish (default: the programme's years + 2), warning months before.
--   * acad.promotion_run / acad.promotion_proposal: the exam cell or office PROPOSES outcomes for a programme year
--     (class) from results: promote / ATKT (moves up with backlogs) / provisional (would be held back, but results,
--     supplementary or revaluation are still pending: moves up for now) / year back (repeats the year). They review,
--     change any outcome with a note, then CONFIRM: only then do students move (next year's class, same section
--     letter; year back = same class again, recorded as "retained" on Promotion).
--   * Re-check: when a provisional student's results change (results published or imported, revaluation decided),
--     the proposal is checked again by itself: cleared -> promote/ATKT; still short -> flagged for review (nobody is
--     moved back without a person deciding).
--   * Students (and parents) see their confirmed outcome; the time limit warns before it runs out.
-- Who: graduation admins (office, head, Controller of Examinations and deputy) write; graduation readers read.
-- =============================================================================
begin;

create table if not exists acad.promotion_rule (
  id               bigint generated always as identity primary key,
  school_id        bigint not null references public.school(id) on delete cascade,
  programme_id     bigint not null references public.programme(id) on delete cascade,
  year_no          smallint not null check (year_no between 1 and 10),
  min_credits      numeric(6,1) check (min_credits is null or min_credits between 0 and 1000),
  max_backlogs     smallint check (max_backlogs is null or max_backlogs between 0 and 100),
  must_clear_year  smallint check (must_clear_year is null or must_clear_year between 1 and 10),
  updated_at       timestamptz not null default now(),
  unique (programme_id, year_no),
  check (must_clear_year is null or must_clear_year <= year_no)
);
create index if not exists idx_promotion_rule_school on acad.promotion_rule (school_id);

create table if not exists acad.programme_time_limit (
  programme_id  bigint primary key references public.programme(id) on delete cascade,
  school_id     bigint not null references public.school(id) on delete cascade,
  max_years     smallint not null check (max_years between 1 and 20),
  warn_months   smallint not null default 6 check (warn_months between 0 and 36),
  updated_at    timestamptz not null default now()
);
create index if not exists idx_programme_time_limit_school on acad.programme_time_limit (school_id);

create table if not exists acad.promotion_run (
  id            bigint generated always as identity primary key,
  school_id     bigint not null references public.school(id) on delete cascade,
  class_id      bigint not null references public.class(id) on delete cascade,
  from_year_id  bigint not null references public.academic_year(id) on delete cascade,
  to_year_id    bigint not null references public.academic_year(id) on delete cascade,
  status        text not null default 'proposed' check (status in ('proposed', 'confirmed')),
  proposed_by   bigint references public.staff(id) on delete set null,
  proposed_at   timestamptz not null default now(),
  confirmed_by  bigint references public.staff(id) on delete set null,
  confirmed_at  timestamptz,
  unique (class_id, to_year_id)
);
create index if not exists idx_promotion_run_school on acad.promotion_run (school_id);
create index if not exists idx_promotion_run_from on acad.promotion_run (from_year_id);
create index if not exists idx_promotion_run_to on acad.promotion_run (to_year_id);
create index if not exists idx_promotion_run_pby on acad.promotion_run (proposed_by);
create index if not exists idx_promotion_run_cby on acad.promotion_run (confirmed_by);

create table if not exists acad.promotion_proposal (
  id               bigint generated always as identity primary key,
  school_id        bigint not null references public.school(id) on delete cascade,
  run_id           bigint not null references acad.promotion_run(id) on delete cascade,
  student_id       bigint not null references public.student(id) on delete cascade,
  from_section_id  bigint references public.section(id) on delete set null,
  credits          numeric(7,1) not null default 0,
  backlogs         int not null default 0,
  pending          text[] not null default '{}',
  reasons          text[] not null default '{}',
  proposed         text not null check (proposed in ('promote', 'atkt', 'provisional', 'year_back')),
  outcome          text not null check (outcome in ('promote', 'atkt', 'provisional', 'year_back')),
  note             text check (note is null or char_length(note) <= 300),
  deadline         date,
  time_flag        text not null default 'ok' check (time_flag in ('ok', 'warn', 'over')),
  applied          boolean not null default false,
  recheck          text check (recheck is null or recheck in ('cleared', 'now_fails')),
  rechecked_at     timestamptz,
  decided_by       bigint references public.staff(id) on delete set null,
  unique (run_id, student_id)
);
create index if not exists idx_promotion_proposal_school on acad.promotion_proposal (school_id);
create index if not exists idx_promotion_proposal_student on acad.promotion_proposal (student_id);
create index if not exists idx_promotion_proposal_section on acad.promotion_proposal (from_section_id);
create index if not exists idx_promotion_proposal_by on acad.promotion_proposal (decided_by);
create index if not exists idx_promotion_proposal_provisional on acad.promotion_proposal (student_id) where outcome = 'provisional' and applied;

create or replace function app.prom_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_higher_ed(new.school_id) then raise exception 'Promotion rules are for colleges and universities'; end if;
  if tg_table_name in ('promotion_rule', 'programme_time_limit') then
    if not exists (select 1 from public.programme p where p.id = new.programme_id and p.school_id = new.school_id) then raise exception 'That programme is not at this institution'; end if;
    new.updated_at := now();
  end if;
  if tg_table_name = 'promotion_run' then
    if not exists (select 1 from public.class c where c.id = new.class_id and c.school_id = new.school_id and c.programme_id is not null and c.year_no is not null) then
      raise exception 'Choose a programme year (class) of this institution';
    end if;
  end if;
  return new;
end $$;
revoke all on function app.prom_guard() from public, anon, authenticated;

do $$ declare t text; begin
  foreach t in array array['promotion_rule', 'programme_time_limit', 'promotion_run', 'promotion_proposal'] loop
    execute format('alter table acad.%I enable row level security', t);
    execute format('drop policy if exists tenant_isolation on acad.%I', t);
    execute format('create policy tenant_isolation on acad.%I as restrictive for all to authenticated using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()))', t);
    execute format('revoke all on acad.%I from anon, authenticated', t);
    execute format('grant select on acad.%I to authenticated', t);
    execute format('grant all on acad.%I to service_role', t);
  end loop;
  foreach t in array array['promotion_rule', 'programme_time_limit', 'promotion_run'] loop
    execute format('drop trigger if exists trg_prom_guard on acad.%I', t);
    execute format('create trigger trg_prom_guard before insert or update on acad.%I for each row execute function app.prom_guard()', t);
  end loop;
end $$;
drop policy if exists prom_read on acad.promotion_rule;
create policy prom_read on acad.promotion_rule for select to authenticated using ((select app.grad_reader()) or app.my_staff_id() is not null);
drop policy if exists prom_read on acad.programme_time_limit;
create policy prom_read on acad.programme_time_limit for select to authenticated using ((select app.grad_reader()) or app.my_staff_id() is not null);
drop policy if exists prom_read on acad.promotion_run;
create policy prom_read on acad.promotion_run for select to authenticated using ((select app.grad_reader()));
drop policy if exists prom_read on acad.promotion_proposal;
create policy prom_read on acad.promotion_proposal for select to authenticated
  using ((select app.grad_reader()) or (applied and app.owns_student(student_id)));

do $$ declare t record; begin
  for t in select * from (values ('promotion_rule', 'Promotion rule'), ('programme_time_limit', 'Time limit to finish')) x(tbl, words) loop
    execute format('drop trigger if exists trg_log_change on acad.%I', t.tbl);
    execute format('create trigger trg_log_change after insert or update or delete on acad.%I for each row execute function public.log_change(%L)', t.tbl, t.words);
  end loop;
end $$;

-- ---- where each student stands at the end of a year (no permission checks: callers check) ----------------------
create or replace function app.promotion_standing(p_students bigint[], p_from_year bigint)
returns table (student_id bigint, programme_id bigint, year_no smallint, section_id bigint, credits numeric, backlogs int,
               pending text[], proposed text, reasons text[], deadline date, time_flag text)
language sql stable security definer set search_path = '' as $$
  with st as materialized (
    select e.student_id sid, e.section_id, c.programme_id, c.year_no, ent.entry_semester
    from public.student_enrollment e join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id
    left join acad.student_entry ent on ent.student_id = e.student_id
    where e.academic_year_id = p_from_year and e.student_id = any(p_students) and c.programme_id is not null and c.year_no is not null),
  brg as materialized (select b.student_id, b.course_id from app.entry_bridge_rows(p_students) b),
  lat as (
    select distinct on (cr.student_id, cr.course_id) cr.student_id, cr.course_id, cr.credits, cr.passed
    from exam.course_result cr
    where cr.student_id = any(p_students) and cr.counts
      and not exists (select 1 from brg where brg.student_id = cr.student_id and brg.course_id = cr.course_id)
    order by cr.student_id, cr.course_id, cr.attempt desc, cr.published_at desc),
  latw as (
    select distinct on (cr.student_id, cr.course_id) cr.student_id, cr.course_id, cr.passed
    from exam.course_result cr
    where cr.student_id = any(p_students) and (cr.counts or cr.grade = 'W')
    order by cr.student_id, cr.course_id, cr.attempt desc, cr.published_at desc),
  passed_any as (select distinct cr.student_id, cr.course_id from exam.course_result cr where cr.student_id = any(p_students) and cr.counts and cr.passed),
  bl as (
    select w.student_id, count(*)::int n from latw w
    left join passed_any p on p.student_id = w.student_id and p.course_id = w.course_id
    where not w.passed and p.student_id is null group by w.student_id),
  ent as materialized (
    select e.* from app.entry_credit_rows(p_students) e
    where e.course_id is null or not exists (select 1 from passed_any p where p.student_id = e.student_id and p.course_id = e.course_id)),
  cred as (
    select st.sid, coalesce((select sum(l.credits) from lat l where l.student_id = st.sid and l.passed), 0)
                 + coalesce((select sum(e.credits) from ent e where e.student_id = st.sid), 0) credits
    from st),
  rule as (
    select st.sid, r.id rid, r.min_credits, r.max_backlogs, r.must_clear_year
    from st left join acad.promotion_rule r on r.programme_id = st.programme_id and r.year_no = st.year_no),
  -- core courses of year K and before not passed (exempt and transferred ones count as passed)
  unclear as (
    select st.sid, count(*)::int n
    from st join rule ru on ru.sid = st.sid and ru.must_clear_year is not null
    join acad.programme_course pc on pc.programme_id = st.programme_id and pc.elective_group is null and pc.semester_no <= ru.must_clear_year * 2
    where not exists (select 1 from passed_any p where p.student_id = st.sid and p.course_id = pc.course_id)
      and not exists (select 1 from ent e where e.student_id = st.sid and e.course_id = pc.course_id)
    group by st.sid),
  pend as (
    select st.sid, array_remove(array[
      case when exists (select 1 from exam.reval_request r where r.student_id = st.sid and r.status in ('requested', 'forwarded') and r.kind in ('revaluation', 'retotalling'))
           then 'Revaluation pending' end,
      case when exists (select 1 from exam.supp_registration s where s.student_id = st.sid and s.status = 'registered')
           then 'Supplementary result pending' end,
      (select case when count(*) > 0 then 'Results not out for ' || count(*) || ' course' || case when count(*) > 1 then 's' else '' end end
         from acad.course_registration cr join public.semester sm on sm.id = cr.semester_id and sm.academic_year_id = p_from_year
         join acad.programme_course pc on pc.id = cr.programme_course_id
         where cr.student_id = st.sid and cr.status in ('registered', 'approved')
           and not exists (select 1 from exam.course_result r where r.student_id = st.sid and r.course_id = pc.course_id and r.semester_id = cr.semester_id))
    ], null) p
    from st),
  -- the time limit runs from the student's first year in the programme; a lateral entrant has the years they skipped less
  tl as (
    select st.sid, ((min(y.start_date) + make_interval(years => greatest(1, coalesce(t.max_years, p.years + 2)
              - (coalesce(st.entry_semester, 1) - 1) / 2)))::date - 1) deadline,
           coalesce(t.warn_months, 6) warn_months
    from st join public.programme p on p.id = st.programme_id
    left join acad.programme_time_limit t on t.programme_id = st.programme_id
    join public.student_enrollment e2 on e2.student_id = st.sid
    join public.section s2 on s2.id = e2.section_id join public.class c2 on c2.id = s2.class_id and c2.programme_id = st.programme_id
    join public.academic_year y on y.id = e2.academic_year_id
    where t.max_years is not null or p.years is not null
    group by st.sid, st.entry_semester, t.max_years, t.warn_months, p.years),
  base as (
    select st.*, c.credits, coalesce(bl.n, 0) backlogs, coalesce(u.n, 0) unclear_n, ru.rid, ru.min_credits, ru.max_backlogs, ru.must_clear_year, pe.p pending,
      tl.deadline, case when tl.deadline is null then 'ok' when tl.deadline < current_date then 'over'
                        when tl.deadline < (current_date + make_interval(months => tl.warn_months))::date then 'warn' else 'ok' end time_flag,
      (ru.min_credits is null or c.credits >= ru.min_credits) credit_ok, (ru.must_clear_year is null or coalesce(u.n, 0) = 0) clear_ok
    from st join cred c on c.sid = st.sid join rule ru on ru.sid = st.sid join pend pe on pe.sid = st.sid
    left join bl on bl.student_id = st.sid left join unclear u on u.sid = st.sid left join tl on tl.sid = st.sid),
  judged as (
    select b.*, case when b.backlogs = 0 and b.credit_ok and b.clear_ok then 'promote'
                     when b.credit_ok and b.clear_ok and (b.max_backlogs is null or b.backlogs <= b.max_backlogs) then 'atkt'
                     else 'year_back' end res
    from base b)
  select j.sid, j.programme_id, j.year_no, j.section_id, j.credits, j.backlogs, j.pending,
    case when j.res = 'year_back' and cardinality(j.pending) > 0 then 'provisional' else j.res end,
    array_remove(array[
      case when j.rid is null then 'No promotion rule for year ' || j.year_no || ' yet: moves up with any backlogs' end,
      case when not j.credit_ok then 'Credits ' || trim(to_char(j.credits, 'FM9999990.0')) || ', needs ' || trim(to_char(j.min_credits, 'FM9999990.0')) end,
      case when j.backlogs > 0 and j.max_backlogs is not null and j.backlogs > j.max_backlogs
           then j.backlogs || ' backlog' || case when j.backlogs > 1 then 's' else '' end || ', at most ' || j.max_backlogs || ' allowed' end,
      case when j.backlogs > 0 and (j.max_backlogs is null or j.backlogs <= j.max_backlogs)
           then j.backlogs || ' backlog' || case when j.backlogs > 1 then 's' else '' end || ' carried' end,
      case when not j.clear_ok then j.unclear_n || ' course' || case when j.unclear_n > 1 then 's' else '' end || ' of year ' || j.must_clear_year || ' or before not passed' end,
      case when j.time_flag = 'over' then 'Time limit to finish passed on ' || to_char(j.deadline, 'DD Mon YYYY') end,
      case when j.time_flag = 'warn' then 'Time limit to finish ends on ' || to_char(j.deadline, 'DD Mon YYYY') end], null),
    j.deadline, j.time_flag
  from judged j;
$$;
revoke all on function app.promotion_standing(bigint[], bigint) from public, anon, authenticated;

-- ---- rules (graduation admins) -----------------------------------------------------------------
create or replace function public.save_promotion_rule(p_programme bigint, p_year_no int, p_min_credits numeric, p_max_backlogs int, p_must_clear_year int) returns void
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id();
begin
  if not app.grad_admin() then raise exception 'Only the office, the head or the Controller of Examinations change promotion rules'; end if;
  if not exists (select 1 from public.programme p where p.id = p_programme and p.school_id = v_school) then raise exception 'Unknown programme'; end if;
  if p_year_no is null or p_year_no < 1 or p_year_no > 10 then raise exception 'Choose the year students move up from'; end if;
  if p_min_credits is not null and (p_min_credits < 0 or p_min_credits > 1000) then raise exception 'Minimum credits between 0 and 1000'; end if;
  if p_max_backlogs is not null and (p_max_backlogs < 0 or p_max_backlogs > 100) then raise exception 'Backlogs allowed between 0 and 100'; end if;
  if p_must_clear_year is not null and (p_must_clear_year < 1 or p_must_clear_year > p_year_no) then raise exception 'The year to clear must be this year or an earlier one'; end if;
  insert into acad.promotion_rule (school_id, programme_id, year_no, min_credits, max_backlogs, must_clear_year)
  values (v_school, p_programme, p_year_no, p_min_credits, p_max_backlogs, p_must_clear_year)
  on conflict (programme_id, year_no) do update set min_credits = excluded.min_credits, max_backlogs = excluded.max_backlogs, must_clear_year = excluded.must_clear_year;
end $$;
revoke all on function public.save_promotion_rule(bigint, int, numeric, int, int) from public, anon;
grant execute on function public.save_promotion_rule(bigint, int, numeric, int, int) to authenticated;

create or replace function public.remove_promotion_rule(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.grad_admin() then raise exception 'Only the office, the head or the Controller of Examinations change promotion rules'; end if;
  delete from acad.promotion_rule where id = p_id and school_id = public.current_school_id();
end $$;
revoke all on function public.remove_promotion_rule(bigint) from public, anon;
grant execute on function public.remove_promotion_rule(bigint) to authenticated;

-- p_max_years null = back to the default (programme years + 2)
create or replace function public.save_time_limit(p_programme bigint, p_max_years int, p_warn_months int) returns void
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id();
begin
  if not app.grad_admin() then raise exception 'Only the office, the head or the Controller of Examinations change the time limit'; end if;
  if not exists (select 1 from public.programme p where p.id = p_programme and p.school_id = v_school) then raise exception 'Unknown programme'; end if;
  if p_max_years is null then delete from acad.programme_time_limit where programme_id = p_programme; return; end if;
  if p_max_years < 1 or p_max_years > 20 then raise exception 'Years to finish between 1 and 20'; end if;
  if coalesce(p_warn_months, 6) < 0 or coalesce(p_warn_months, 6) > 36 then raise exception 'Warn between 0 and 36 months before'; end if;
  insert into acad.programme_time_limit (programme_id, school_id, max_years, warn_months) values (p_programme, v_school, p_max_years, coalesce(p_warn_months, 6))
  on conflict (programme_id) do update set max_years = excluded.max_years, warn_months = excluded.warn_months;
end $$;
revoke all on function public.save_time_limit(bigint, int, int) from public, anon;
grant execute on function public.save_time_limit(bigint, int, int) to authenticated;

-- ---- a run: propose, review, confirm ------------------------------------------------------------
create or replace function public.propose_promotion(p_class bigint, p_from_year bigint, p_to_year bigint) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_run bigint; v_status text; v_ids bigint[]; v_name text; n int;
begin
  if not app.grad_admin() then raise exception 'Only the office, the head or the Controller of Examinations propose promotions'; end if;
  select c.name into v_name from public.class c where c.id = p_class and c.school_id = v_school and c.programme_id is not null and c.year_no is not null;
  if v_name is null then raise exception 'Choose a programme year (class) of this institution'; end if;
  if not exists (select 1 from public.academic_year y where y.id = p_from_year and y.school_id = v_school)
     or not exists (select 1 from public.academic_year y join public.academic_year f on f.id = p_from_year where y.id = p_to_year and y.school_id = v_school and y.start_date > f.start_date) then
    raise exception 'Choose this year and the next one';
  end if;
  select r.id, r.status into v_run, v_status from acad.promotion_run r where r.class_id = p_class and r.to_year_id = p_to_year;
  if v_status = 'confirmed' then raise exception 'This year was already confirmed. Change single students below and confirm them again'; end if;
  select coalesce(array_agg(e.student_id), '{}') into v_ids
  from public.student_enrollment e join public.section sec on sec.id = e.section_id join public.student s on s.id = e.student_id
  where sec.class_id = p_class and e.academic_year_id = p_from_year and app.student_on_roll(s.status);
  if cardinality(v_ids) = 0 then raise exception 'No students on the rolls in %', v_name; end if;
  if v_run is null then
    insert into acad.promotion_run (school_id, class_id, from_year_id, to_year_id, proposed_by) values (v_school, p_class, p_from_year, p_to_year, app.my_staff_id()) returning id into v_run;
  else
    update acad.promotion_run set from_year_id = p_from_year, proposed_by = app.my_staff_id(), proposed_at = now() where id = v_run;
    delete from acad.promotion_proposal where run_id = v_run;
  end if;
  insert into acad.promotion_proposal (school_id, run_id, student_id, from_section_id, credits, backlogs, pending, reasons, proposed, outcome, deadline, time_flag)
  select v_school, v_run, x.student_id, x.section_id, x.credits, x.backlogs, x.pending, x.reasons, x.proposed, x.proposed, x.deadline, x.time_flag
  from app.promotion_standing(v_ids, p_from_year) x;
  get diagnostics n = row_count;
  perform app.grad_audit(v_school, 'added', 'Promotion proposal', v_run, 'Promotion proposed for ' || v_name || ': ' || n || ' students', '{}');
  return v_run;
end $$;
revoke all on function public.propose_promotion(bigint, bigint, bigint) from public, anon;
grant execute on function public.propose_promotion(bigint, bigint, bigint) to authenticated;

-- the reviewer changes outcomes (a confirmed student must then be confirmed again)
create or replace function public.set_promotion_outcome(p_run bigint, p_students bigint[], p_outcome text, p_note text default null) returns int
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); n int;
begin
  if not app.grad_admin() then raise exception 'Only the office, the head or the Controller of Examinations change promotion outcomes'; end if;
  if p_outcome not in ('promote', 'atkt', 'provisional', 'year_back') then raise exception 'Choose promote, ATKT, provisional or year back'; end if;
  if not exists (select 1 from acad.promotion_run r where r.id = p_run and r.school_id = v_school) then raise exception 'Unknown promotion run'; end if;
  update acad.promotion_proposal p set outcome = p_outcome, note = coalesce(left(nullif(btrim(coalesce(p_note, '')), ''), 300), p.note),
         decided_by = app.my_staff_id(), applied = case when p.outcome = p_outcome then p.applied else false end,
         recheck = case when p.outcome = p_outcome then p.recheck else null end
   where p.run_id = p_run and p.student_id = any(p_students);
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.set_promotion_outcome(bigint, bigint[], text, text) from public, anon;
grant execute on function public.set_promotion_outcome(bigint, bigint[], text, text) to authenticated;

-- confirm: students move (all not yet moved, or only the ones named)
create or replace function public.confirm_promotion(p_run bigint, p_students bigint[] default null) returns int
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); run acad.promotion_run; v_cls public.class; v_next bigint; cnt int := 0; v_secs bigint[] := '{}';
  p record; v_to bigint; v_roll smallint; v_status text;
begin
  if not app.grad_admin() then raise exception 'Only the office, the head or the Controller of Examinations confirm promotions'; end if;
  select * into run from acad.promotion_run where id = p_run and school_id = v_school;
  if run.id is null then raise exception 'Unknown promotion run'; end if;
  select * into v_cls from public.class where id = run.class_id;
  select c.id into v_next from public.class c where c.school_id = v_school and c.programme_id = v_cls.programme_id and c.year_no = v_cls.year_no + 1 order by c.id limit 1;
  perform set_config('student.keep_current', 'on', true);
  for p in select pp.* from acad.promotion_proposal pp where pp.run_id = p_run and not pp.applied and (p_students is null or pp.student_id = any(p_students)) loop
    select s.status into v_status from public.student s where s.id = p.student_id;
    if not app.student_on_roll(v_status) then continue; end if;
    if p.outcome = 'year_back' then
      v_to := p.from_section_id;
    else
      if v_next is null then raise exception 'Year % is the last year of this programme: students finish through Graduation', v_cls.year_no; end if;
      select s2.id into v_to from public.section s2 left join public.section s1 on s1.id = p.from_section_id
       where s2.class_id = v_next order by (s2.name = s1.name) desc, s2.name limit 1;
      if v_to is null then raise exception 'Add a section to year % first', v_cls.year_no + 1; end if;
    end if;
    if v_to is null then raise exception 'A student has no section this year'; end if;
    select e.roll_no into v_roll from public.student_enrollment e where e.student_id = p.student_id and e.academic_year_id = run.from_year_id;
    insert into public.student_enrollment (school_id, student_id, academic_year_id, section_id, roll_no, status)
      values (v_school, p.student_id, run.to_year_id, v_to, coalesce(v_roll, 0), 'active')
      on conflict (student_id, academic_year_id) do update set section_id = excluded.section_id, status = 'active';
    insert into acad.promotion (school_id, student_id, from_year_id, to_year_id, from_section_id, to_section_id, outcome, decided_by)
      values (v_school, p.student_id, run.from_year_id, run.to_year_id, p.from_section_id, v_to,
              case when p.outcome = 'year_back' then 'retained' else 'promoted' end, app.my_staff_id())
      on conflict (student_id, to_year_id) do update set outcome = excluded.outcome, to_section_id = excluded.to_section_id,
          from_section_id = excluded.from_section_id, decided_by = excluded.decided_by, created_at = now();
    update acad.promotion_proposal set applied = true where id = p.id;
    v_secs := v_secs || v_to;
    cnt := cnt + 1;
  end loop;
  update public.student_enrollment e set roll_no = x.rn
  from (
    select en.id, row_number() over (partition by en.section_id order by st.full_name, st.id) rn
    from public.student_enrollment en join public.student st on st.id = en.student_id
    where en.academic_year_id = run.to_year_id and en.section_id = any (v_secs) and en.status = 'active'
  ) x where e.id = x.id and e.academic_year_id = run.to_year_id and e.roll_no is distinct from x.rn;
  perform set_config('student.keep_current', 'off', true);
  update acad.promotion_run set status = 'confirmed', confirmed_by = coalesce(confirmed_by, app.my_staff_id()), confirmed_at = coalesce(confirmed_at, now()) where id = p_run;
  perform app.grad_audit(v_school, 'changed', 'Promotion confirmed', p_run, 'Promotion confirmed for ' || v_cls.name || ': ' || cnt || ' students moved', '{}');
  return cnt;
end $$;
revoke all on function public.confirm_promotion(bigint, bigint[]) from public, anon;
grant execute on function public.confirm_promotion(bigint, bigint[]) to authenticated;

-- the screen
create or replace function public.promotion_run_rows(p_run bigint)
returns table (student_id bigint, full_name text, admission_no text, section_name text, credits numeric, backlogs int, pending text[], reasons text[],
               proposed text, outcome text, note text, deadline date, time_flag text, applied boolean, recheck text, entry text)
language sql stable security definer set search_path = '' as $$
  select p.student_id, s.full_name, s.admission_no, sec.name, p.credits, p.backlogs, p.pending, p.reasons, p.proposed, p.outcome, p.note, p.deadline, p.time_flag,
         p.applied, p.recheck, case when e.kind = 'lateral' then 'Lateral entry, semester ' || e.entry_semester when e.kind = 'transfer' then 'Transfer, semester ' || e.entry_semester end
  from acad.promotion_proposal p join acad.promotion_run r on r.id = p.run_id and r.school_id = public.current_school_id()
  join public.student s on s.id = p.student_id left join public.section sec on sec.id = p.from_section_id
  left join acad.student_entry e on e.student_id = p.student_id
  where p.run_id = p_run and app.grad_reader()
  order by sec.name, s.full_name;
$$;
revoke all on function public.promotion_run_rows(bigint) from public, anon;
grant execute on function public.promotion_run_rows(bigint) to authenticated;

-- a student's (or their parent's) confirmed outcome, latest first
create or replace function public.my_promotion_outcome(p_student bigint)
returns table (outcome text, from_year text, to_year text, class_name text, credits numeric, backlogs int, pending text[], reasons text[],
               deadline date, time_flag text, recheck text)
language sql stable security definer set search_path = '' as $$
  select p.outcome, fy.name, ty.name, c.name, p.credits, p.backlogs, p.pending, p.reasons, p.deadline, p.time_flag, p.recheck
  from acad.promotion_proposal p join acad.promotion_run r on r.id = p.run_id
  join public.academic_year fy on fy.id = r.from_year_id join public.academic_year ty on ty.id = r.to_year_id
  left join public.student_enrollment e on e.student_id = p.student_id and e.academic_year_id = r.to_year_id
  left join public.section sec on sec.id = e.section_id left join public.class c on c.id = sec.class_id
  where p.student_id = p_student and p.applied and r.school_id = public.current_school_id()
    and (app.owns_student(p_student) or app.grad_reader() or public.staff_sees_student(p_student))
  order by ty.start_date desc limit 1;
$$;
revoke all on function public.my_promotion_outcome(bigint) from public, anon;
grant execute on function public.my_promotion_outcome(bigint) to authenticated;

-- ---- re-check provisional students when their results change ------------------------------------
create or replace function app.promotion_recheck(p_students bigint[]) returns int
language plpgsql security definer set search_path = '' as $$
declare y record; n int := 0; k int;
begin
  for y in select r.from_year_id, array_agg(distinct p.student_id) ids
           from acad.promotion_proposal p join acad.promotion_run r on r.id = p.run_id
           where p.student_id = any(p_students) and p.outcome = 'provisional' and p.applied
           group by r.from_year_id loop
    with s as (select * from app.promotion_standing(y.ids, y.from_year_id))
    update acad.promotion_proposal pp
       set credits = s.credits, backlogs = s.backlogs, pending = s.pending, reasons = s.reasons, time_flag = s.time_flag,
           outcome = case when cardinality(s.pending) = 0 and s.proposed in ('promote', 'atkt') then s.proposed else pp.outcome end,
           recheck = case when cardinality(s.pending) > 0 then null when s.proposed in ('promote', 'atkt') then 'cleared' else 'now_fails' end,
           rechecked_at = now()
      from s, acad.promotion_run r
     where pp.student_id = s.student_id and pp.run_id = r.id and r.from_year_id = y.from_year_id and pp.outcome = 'provisional' and pp.applied;
    get diagnostics k = row_count; n := n + k;
  end loop;
  return n;
end $$;
revoke all on function app.promotion_recheck(bigint[]) from public, anon, authenticated;

create or replace function public.recheck_promotion(p_run bigint) returns int
language plpgsql security definer set search_path = '' as $$
declare v bigint[];
begin
  if not app.grad_admin() then raise exception 'Only the office, the head or the Controller of Examinations re-check promotions'; end if;
  select array_agg(p.student_id) into v from acad.promotion_proposal p join acad.promotion_run r on r.id = p.run_id and r.school_id = public.current_school_id()
   where p.run_id = p_run and p.outcome = 'provisional' and p.applied;
  if v is null then return 0; end if;
  return app.promotion_recheck(v);
end $$;
revoke all on function public.recheck_promotion(bigint) from public, anon;
grant execute on function public.recheck_promotion(bigint) to authenticated;

create or replace function app.promotion_results_changed() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v bigint[];
begin
  select array_agg(distinct n.student_id) into v from nt n
   where exists (select 1 from acad.promotion_proposal p where p.student_id = n.student_id and p.outcome = 'provisional' and p.applied);
  if v is not null then perform app.promotion_recheck(v); end if;
  return null;
end $$;
revoke all on function app.promotion_results_changed() from public, anon, authenticated;
drop trigger if exists zz_promotion_recheck_ins on exam.course_result;
create trigger zz_promotion_recheck_ins after insert on exam.course_result referencing new table as nt for each statement execute function app.promotion_results_changed();
drop trigger if exists zz_promotion_recheck_upd on exam.course_result;
create trigger zz_promotion_recheck_upd after update on exam.course_result referencing new table as nt for each statement execute function app.promotion_results_changed();
drop trigger if exists zz_promotion_recheck_reval on exam.reval_request;
create trigger zz_promotion_recheck_reval after update on exam.reval_request referencing new table as nt for each statement execute function app.promotion_results_changed();
drop trigger if exists zz_promotion_recheck_supp on exam.supp_registration;
create trigger zz_promotion_recheck_supp after update on exam.supp_registration referencing new table as nt for each statement execute function app.promotion_results_changed();
commit;
notify pgrst, 'reload schema';
