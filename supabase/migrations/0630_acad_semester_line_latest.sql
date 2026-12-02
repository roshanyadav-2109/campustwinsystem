-- 0630 Academics conditions (02-academics.md, M/Q): a supplementary, improvement or repeat pass now updates the semester line.
--
-- Before: publish_supplementary and correct_supp_result wrote the new attempt but never touched exam.semester_result, so
-- credits earned, backlogs and CGPA stayed as after the first attempt, and Placement (0573, fed by semester_result
-- changes) was never told that a backlog was cleared.
--
-- Now:
--  * exam.semester_line_latest (BEFORE INSERT/UPDATE on exam.semester_result): credits earned and backlogs of a semester
--    are worked out from its own courses (first-attempt rows, not withdrawn) where a course counts as cleared when ANY
--    attempt of it passed. With no later attempts this gives exactly what publishing wrote before. SGPA stays the
--    semester's own (first attempt, as printed on that grade card); CGPA already follows the latest counted attempt.
--  * exam.after_later_attempt (AFTER INSERT/UPDATE, per statement, on exam.course_result): for attempts after the
--    first, touches the semester line(s) of the course's first attempt (firing the trigger above, and with it the
--    Placement link trigger) and refreshes CGPA for those students. Covers publish_supplementary, close_supplementary,
--    correct_supp_result, repeat results and imports without redefining any of them.
begin;

create or replace function exam.semester_line_latest() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_bl int; v_earned numeric;
begin
  select count(*) filter (where not l.cleared), coalesce(sum(l.credits) filter (where l.cleared), 0)
    into v_bl, v_earned
  from (select f.course_id, max(f.credits) credits,
               exists (select 1 from exam.course_result x where x.student_id = new.student_id and x.course_id = f.course_id and x.passed) cleared
        from exam.course_result f
        where f.student_id = new.student_id and f.semester_id = new.semester_id and f.attempt = 1 and f.grade <> 'W'
        group by f.course_id) l;
  -- only when the semester has first-attempt rows (an import may write the line before its courses)
  if exists (select 1 from exam.course_result f where f.student_id = new.student_id and f.semester_id = new.semester_id and f.attempt = 1) then
    new.backlogs := v_bl;
    new.credits_earned := v_earned;
  end if;
  return new;
end $$;
revoke all on function exam.semester_line_latest() from public, anon, authenticated;

drop trigger if exists trg_semester_line_latest on exam.semester_result;
create trigger trg_semester_line_latest before insert or update on exam.semester_result
  for each row execute function exam.semester_line_latest();

create or replace function exam.after_later_attempt() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_ids bigint[];
begin
  with later as (select distinct n.student_id, n.course_id from new_rows n where n.attempt > 1),
  lines as (
    select distinct f.student_id, f.semester_id from later l
    join exam.course_result f on f.student_id = l.student_id and f.course_id = l.course_id and f.attempt = 1),
  upd as (
    update exam.semester_result sr set credits_earned = sr.credits_earned
    from lines where sr.student_id = lines.student_id and sr.semester_id = lines.semester_id
    returning sr.student_id)
  select coalesce(array_agg(distinct student_id), '{}') into v_ids from upd;
  if cardinality(v_ids) > 0 then perform public.refresh_cgpa(v_ids); end if;
  return null;
end $$;
revoke all on function exam.after_later_attempt() from public, anon, authenticated;

drop trigger if exists trg_after_later_attempt_ins on exam.course_result;
create trigger trg_after_later_attempt_ins after insert on exam.course_result
  referencing new table as new_rows for each statement execute function exam.after_later_attempt();
drop trigger if exists trg_after_later_attempt_upd on exam.course_result;
create trigger trg_after_later_attempt_upd after update on exam.course_result
  referencing new table as new_rows for each statement execute function exam.after_later_attempt();

-- lines already published with a later pass: bring them up to date once (tiny today; set-based)
update exam.semester_result sr set credits_earned = sr.credits_earned
 where exists (select 1 from exam.course_result f join exam.course_result x on x.student_id = f.student_id and x.course_id = f.course_id and x.attempt > 1
               where f.student_id = sr.student_id and f.semester_id = sr.semester_id and f.attempt = 1);

commit;
notify pgrst, 'reload schema';
