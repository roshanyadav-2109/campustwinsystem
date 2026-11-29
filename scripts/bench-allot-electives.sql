-- Timing of allot_electives (0221) on Meridian (11): 5000 generated students in one section, a choice group of five
-- electives (seat limits, one shared, one with a prerequisite), five ranked choices each. Reports the time of a first
-- run and a re-run by raising it (the transaction is rolled back). Run: python scripts/dry-run.py <0221 or empty> scripts/bench-allot-electives.sql
begin;
set local bench.with_list = 'off';
do $$ declare ou uuid := gen_random_uuid(); v_of bigint; s public.semester; v_sec bigint; v_prog bigint; v_no int; v_pcs bigint[] := '{}'; v_c bigint; v_pc bigint; i int;
  t0 timestamptz; t1 timestamptz; t2 timestamptz; j1 jsonb; j2 jsonb; v_base int;
begin
  select * into s from public.semester where school_id = 11 and is_current;
  select e.section_id, c.programme_id, (2 * c.year_no - case when s.kind = 'odd' then 1 else 0 end)::int into v_sec, v_prog, v_no
  from public.student_enrollment e join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id
  where e.academic_year_id = s.academic_year_id and e.status = 'active' and sec.school_id = 11 and c.programme_id is not null and c.year_no is not null limit 1;
  delete from public.semester_registration where semester_id = s.id;
  update public.semester set elective_mode = 'preference', electives_allotted_at = null where id = s.id;
  for i in 1..5 loop
    insert into public.course (school_id, code, name, credits, shared_seat_limit) values (11, 'QABN' || i, 'QA Bench ' || i, 3, case when i = 5 then 900 end) returning id into v_c;
    insert into public.programme_course (school_id, programme_id, course_id, semester_no, elective_group, seat_limit)
    values (11, v_prog, v_c, v_no, 'QA bench', case when i < 5 then 1000 end) returning id into v_pc;
    v_pcs := v_pcs || v_pc;
    if i = 4 then insert into public.course_prerequisite (school_id, course_id, needs_course_id) select 11, v_c, (select course_id from public.programme_course where id = v_pcs[1]); end if;
  end loop;
  select coalesce(max(id), 0) into v_base from public.student;
  insert into public.student (school_id, admission_no, full_name) select 11, 'QABN' || v_base || '-' || g, 'QA Bench ' || g from generate_series(1, 5000) g;
  insert into public.student_enrollment (school_id, student_id, academic_year_id, section_id, status)
  select 11, st.id, s.academic_year_id, v_sec, 'active' from public.student st where st.admission_no like 'QABN' || v_base || '-%';
  if coalesce(current_setting('bench.with_list', true), '') = 'on' then
    insert into public.semester_registration (school_id, semester_id, student_id, programme_id, semester_no, section_id, status)
    select 11, s.id, st.id, v_prog, v_no, v_sec, 'registered' from public.student st where st.admission_no like 'QABN' || v_base || '-%';
  end if;
  insert into public.elective_preference (school_id, semester_id, student_id, programme_course_id, elective_group, rank, first_ranked_at)
  select 11, s.id, st.id, v_pcs[1 + ((k - 1 + st.id) % 5)::int], 'QA bench', k, now() - (random() * interval '5 days')
  from public.student st cross join generate_series(1, 5) k where st.admission_no like 'QABN' || v_base || '-%';

  insert into auth.users (id, email, aud, role) values (ou, 'qa-bn-o@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA Office', 'qa-bn-o@example.com', 'office') returning id into v_of;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (ou, 'staff', 'QA Office', 11, v_of);
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  t0 := clock_timestamp();
  j1 := public.allot_electives(s.id, v_prog, 'cgpa');
  t1 := clock_timestamp();
  j2 := public.allot_electives(s.id, v_prog, 'first_come');
  t2 := clock_timestamp();
  reset role;
  raise exception 'BENCH first run % ms (allotted %, without %), re-run % ms (allotted %, without %)',
    round(extract(epoch from t1 - t0) * 1000), j1 ->> 'allotted', j1 ->> 'unallotted_count', round(extract(epoch from t2 - t1) * 1000), j2 ->> 'allotted', j2 ->> 'unallotted_count';
end $$;
rollback;
