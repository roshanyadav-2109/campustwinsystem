-- Self-test for 0828 (slippage flags for every school, from the nightly job). Runs as the job does (no signed-in person),
-- checks every flag carries its year's school, that every school with a current year and a qualifying trend gets its flags,
-- and that signed-in users cannot call it. Rolled back.
begin;
do $$
declare n int; bad int; want int; got int;
begin
  perform set_config('request.jwt.claims', '', true);
  n := public.refresh_slippage_flags();
  select count(*) into bad from exam.slippage_flag f join public.academic_year y on y.id = f.academic_year_id
   where y.is_current and f.school_id is distinct from y.school_id;
  if bad > 0 then raise exception 'FAIL % flags with the wrong school', bad; end if;
  -- independent count of what should be flagged (same rule written out again)
  select count(*) into want from (
    select student_id, subject_id, academic_year_id, sum(delta) s from (
      select t.*, row_number() over (partition by t.student_id, t.subject_id, t.academic_year_id order by t.assessed_on desc, t.assessment_id desc) rn
      from exam.v_student_subject_trend t join public.academic_year y on y.id = t.academic_year_id and y.is_current where t.delta is not null) r
    where rn <= 3 group by student_id, subject_id, section_id, academic_year_id having round(sum(delta), 2) <= -8) w;
  select count(*) into got from exam.slippage_flag f join public.academic_year y on y.id = f.academic_year_id and y.is_current;
  if got <> want then raise exception 'FAIL % flags, expected %', got, want; end if;
  if has_function_privilege('authenticated', 'public.refresh_slippage_flags(integer, numeric)', 'execute') then
    raise exception 'FAIL signed-in users can still run it'; end if;
  raise notice 'test-0828 OK: % flags written (% expected), every one with its school', n, want;
end $$;
rollback;
