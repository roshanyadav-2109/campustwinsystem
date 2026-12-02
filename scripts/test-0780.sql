-- Self-test for 0780 public.import_student_parents, as the demo school's office login.
-- Run through scripts/dry-run.py with the migration (rolled back). Any failure raises 'FAIL ...'.
do $$
declare
  v_school bigint;
  s_with bigint; s_without bigint; s_other bigint; g_old bigint;
  j jsonb; v text; n int;
begin
  select id into v_school from public.school where slug = 'snm';
  -- a demo student with a parent, a fresh demo student without one, and a student of another institution
  select gs.student_id, gs.guardian_id into s_with, g_old from public.guardian_student gs where gs.school_id = v_school and gs.is_primary order by gs.student_id limit 1;
  insert into public.student (school_id, full_name, admission_no) values (v_school, 'Test 0780 child', 'T0780-NEW') returning id into s_without;
  select id into s_other from public.student where school_id <> v_school order by id limit 1;
  if s_with is null or s_other is null then raise exception 'SETUP: demo data missing'; end if;

  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', '4ff11e18-4eb3-4dcf-a142-27e3e072968c', 'role', 'authenticated')::text, true);

  j := public.import_student_parents(jsonb_build_array(
    jsonb_build_object('student_id', s_with, 'full_name', 'Test 0780 Parent', 'relation', '', 'phone', '+91 99999 07800', 'email', ''),
    jsonb_build_object('student_id', s_without, 'full_name', 'Test 0780 New Parent', 'relation', 'Mother', 'phone', '', 'email', 'T0780@Example.com'),
    jsonb_build_object('student_id', s_other, 'full_name', 'Must not land', 'relation', '', 'phone', '', 'email', '')
  ));
  if (j->>'updated')::int <> 1 or (j->>'added')::int <> 1 then raise exception 'FAIL counts %', j; end if;

  select full_name || '|' || coalesce(phone, '') into v from public.guardian where id = g_old;
  if v <> 'Test 0780 Parent|+91 99999 07800' then raise exception 'FAIL update %', v; end if;
  select g.full_name || '|' || coalesce(g.relation, '') || '|' || coalesce(g.email, '') || '|' || gs.is_primary into v
    from public.guardian_student gs join public.guardian g on g.id = gs.guardian_id where gs.student_id = s_without;
  if v <> 'Test 0780 New Parent|Mother|t0780@example.com|true' then raise exception 'FAIL insert %', v; end if;

  perform set_config('role', 'postgres', true);
  select count(*) into n from public.guardian where full_name = 'Must not land';
  if n <> 0 then raise exception 'FAIL other institution written'; end if;
  raise notice 'TEST 0780 OK';
end $$;
