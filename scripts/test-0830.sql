-- Self-test for 0830 (holding back a semester result). An office person of the school holds back a real published result and
-- releases it again: both work (before 0830 both failed on a column that does not exist), and every semester gets a name such
-- as "Odd semester 2026-27". Rolled back.
begin;
do $$
declare of uuid := gen_random_uuid(); v_staff bigint; r record; v_reason text; n int;
begin
  select into n count(*) from public.semester s join public.academic_year y on y.id = s.academic_year_id
   where (initcap(s.kind) || ' semester ' || y.name) is null;
  if n > 0 then raise exception 'FAIL % semester(s) would get no name', n; end if;
  -- a published result: a real one, or one written here for a real student in a real semester of the same school
  select sr.semester_id, sr.student_id, sr.school_id into r from exam.semester_result sr where sr.withheld_reason is null limit 1;
  if not found then
    select s.id semester_id, st.id student_id, s.school_id into r
      from public.semester s join public.student st on st.school_id = s.school_id and st.status = 'active' limit 1;
    if not found then raise notice 'test-0830 SKIP: no semester with a student'; return; end if;
    insert into exam.semester_result (school_id, semester_id, student_id, credits_registered, credits_earned)
    values (r.school_id, r.semester_id, r.student_id, 20, 20);
  end if;
  insert into auth.users (id, email, aud, role) values (of, 'qa-0830-office@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (r.school_id, 'QA 0830', 'qa-0830-office@example.com', 'office') returning id into v_staff;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (of, 'staff', 'QA 0830', r.school_id, v_staff);
  perform set_config('request.jwt.claims', json_build_object('sub', of, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.withhold_result(r.semester_id, r.student_id, 'Fees overdue');
  reset role;
  select withheld_reason into v_reason from exam.semester_result where semester_id = r.semester_id and student_id = r.student_id;
  if v_reason is distinct from 'Fees overdue' then raise exception 'FAIL not held back: %', v_reason; end if;
  set local role authenticated;
  perform public.withhold_result(r.semester_id, r.student_id, null);
  reset role;
  select withheld_reason into v_reason from exam.semester_result where semester_id = r.semester_id and student_id = r.student_id;
  if v_reason is not null then raise exception 'FAIL not released: %', v_reason; end if;
  raise notice 'test-0830 OK: a result held back and released; every semester has a name';
end $$;
rollback;
