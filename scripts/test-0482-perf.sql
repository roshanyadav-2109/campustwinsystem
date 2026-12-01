-- WARNING (1 Dec 2026): each run writes about 200,000 rows and rolls back. On the 2 GB LIVE disk this grows WAL and
-- index bloat; three runs in a row put LIVE into read-only mode for about 10 minutes. Run at most once, then
-- REINDEX TABLE public.course_result (and clearance_item, student, student_enrollment, elective_preference).
-- Timing for the write paths on one batch of 5,000 students with 40 results each, as the office, each call under the 8 s
-- statement limit: recording a condition for everyone, opening the clearance (5,000 x 6 rows and the automatic dues),
-- marking a department for everyone, building the convocation roll. Rolled back; fails when a call takes over 6 s.
-- Run: python scripts/dry-run.py supabase/migrations/0486_graduation_review.sql scripts/test-0482-perf.sql
begin;
-- refuses to run unless asked: put  select set_config('ctb.allow_bulk', 'on', false);  in front (see the warning above)
do $$ begin if current_setting('ctb.allow_bulk', true) is distinct from 'on' then raise exception 'Bulk timing script: switched off by default (LIVE disk)'; end if; end $$;
do $$ declare ou uuid := gen_random_uuid(); v_o bigint; v_prog bigint; v_cls bigint; v_sec bigint; v_year bigint; v_s1 bigint; v_batch bigint;
  t0 timestamptz; ms numeric; n int; e int; cs bigint[];
begin
  perform set_config('audit.quiet', 'on', true);
  select id into v_year from public.academic_year where school_id = 14 and is_current;
  select id into v_s1 from public.semester where academic_year_id = v_year and kind = 'odd';
  insert into public.programme (school_id, code, name, years, semesters) values (14, 'QPERF', 'QA Perf', 4, 8) returning id into v_prog;
  with ins as (insert into public.course (school_id, code, name, kind, credits)
               select 14, 'QP' || g, 'QA perf course ' || g, case when g % 5 = 0 then 'elective' else 'core' end, 4 from generate_series(1, 40) g returning id)
  select array_agg(id) into cs from ins;
  insert into public.programme_course (school_id, programme_id, course_id, semester_no) select 14, v_prog, c, 1 + (k - 1) % 8 from unnest(cs) with ordinality u(c, k);
  insert into public.class (school_id, name, level, stage, programme_id, year_no) values (14, 'QA Perf Year 4', 96, 'senior', v_prog, 4) returning id into v_cls;
  insert into public.section (school_id, class_id, name) values (14, v_cls, 'P') returning id into v_sec;
  insert into public.student (school_id, admission_no, full_name, status) select 14, 'QP-' || g, 'QA Perf ' || g, 'active' from generate_series(1, 5000) g;
  insert into public.student_enrollment (school_id, student_id, academic_year_id, section_id, status)
  select 14, id, v_year, v_sec, 'active' from public.student where school_id = 14 and admission_no like 'QP-%';
  insert into public.course_result (school_id, semester_id, student_id, course_id, attempt, credits, grade, point, passed, counts)
  select 14, v_s1, st.id, c, 1, 4, case when (st.id + c) % 37 = 0 then 'F' else 'A' end, case when (st.id + c) % 37 = 0 then 0 else 8 end, (st.id + c) % 37 <> 0, true
  from public.student st cross join unnest(cs) c where st.school_id = 14 and st.admission_no like 'QP-%';
  insert into public.graduation_rule (school_id, programme_id, total_credits, min_cgpa) values (14, v_prog, 160, 5);
  insert into public.graduation_rule_category (school_id, programme_id, name, match, kinds, min_credits) values (14, v_prog, 'Core', 'kinds', '{core}', 128), (14, v_prog, 'Elective', 'kinds', '{elective}', 32);
  insert into public.graduation_rule_extra (school_id, programme_id, label) values (14, v_prog, 'Project');
  insert into public.graduation_batch (school_id, programme_id, class_id, academic_year_id, name) values (14, v_prog, v_cls, v_year, 'QA perf') returning id into v_batch;
  analyze public.course_result; analyze public.student_enrollment; analyze public.student;

  insert into auth.users (id, email, aud, role) values (ou, 'qa-grad-perf@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (14, 'QA Perf Office', 'qa-grad-perf@example.com', 'office') returning id into v_o;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (ou, 'staff', 'QA Perf Office', 14, v_o);
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  declare v_ext bigint; v_run bigint; v_conv bigint; ids bigint[]; t text := ''; m numeric; v_items bigint[]; j jsonb;
  begin
    select id into v_ext from public.graduation_rule_extra where programme_id = v_prog;
    reset role; ids := app.grad_batch_students(v_batch); set local role authenticated;
    t0 := clock_timestamp(); perform public.set_grad_extra(v_ext, ids, true, null); m := extract(epoch from clock_timestamp() - t0) * 1000; t := t || ' extra=' || round(m); if m > 6000 then raise exception 'FAIL %', t; end if;
    t0 := clock_timestamp(); v_run := public.open_clearance(v_batch); m := extract(epoch from clock_timestamp() - t0) * 1000; t := t || ' open_clearance=' || round(m); if m > 6000 then raise exception 'FAIL %', t; end if;
    select array_agg(i.id) into v_items from public.clearance_item i join public.clearance_dept d on d.id = i.dept_id where i.run_id = v_run and d.source = 'none';
    t0 := clock_timestamp(); perform public.mark_clearance(v_items, 'clear'); m := extract(epoch from clock_timestamp() - t0) * 1000; t := t || ' mark(' || cardinality(v_items) || ')=' || round(m); if m > 6000 then raise exception 'FAIL %', t; end if;
    t0 := clock_timestamp(); perform count(*) from public.clearance_board(v_run); m := extract(epoch from clock_timestamp() - t0) * 1000; t := t || ' board=' || round(m); if m > 6000 then raise exception 'FAIL %', t; end if;
    t0 := clock_timestamp(); perform public.refresh_clearance(v_run); m := extract(epoch from clock_timestamp() - t0) * 1000; t := t || ' refresh=' || round(m);
    insert into public.convocation (title, held_on) values ('QA perf convocation', current_date + 30) returning id into v_conv;
    t0 := clock_timestamp(); perform count(*) from public.degree_audit(v_batch); m := extract(epoch from clock_timestamp() - t0) * 1000; t := t || ' audit=' || round(m);
    t0 := clock_timestamp(); j := public.build_convocation_roll(v_conv, v_batch); m := extract(epoch from clock_timestamp() - t0) * 1000; t := t || ' build_roll=' || round(m) || ' ' || j::text; 
    reset role;
    t := t || ' eligible=' || (select count(*) from app.degree_audit_rows(ids) where eligible) || ' allclear=' || (select count(*) from (select student_id from public.clearance_item where run_id = v_run group by student_id having bool_and(status = 'clear')) z);
    raise exception 'TIMING%', t;
  end;
end $$;
rollback;
