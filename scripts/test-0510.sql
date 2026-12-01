-- Self-test for 0510 (public.ct_import). Rolled back. Uses the KV demo school (snm) and Meridian (college) demo logins.
--  * preview writes nothing; commit writes good rows only; a second commit of the same file changes nothing ("same")
--  * row-level errors: missing / unknown values, duplicates in the file, level clashes, taken beds, released marks, paid balances
--  * who may: office yes; teacher, parent, student no; college office cannot import school classes and vice versa
--  * isolation: another institution's admission numbers are "not found"; a parent cannot read the run log
begin;
create function pg_temp.act(p_email text, p_slug text) returns void language plpgsql as $$
declare u uuid;
begin
  perform set_config('role', 'postgres', true);
  u := (select id from auth.users where lower(email) = lower(p_email));
  if u is null then raise exception 'FAIL demo login % missing', p_email; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal2', 'app_metadata', json_build_object('demo', true))::text, true);
  perform set_config('request.headers', json_build_object('x-campustwin-school', p_slug)::text, true);
  perform set_config('role', 'authenticated', true);
end $$;
grant execute on function pg_temp.act(text, text) to authenticated;
create function pg_temp.acts(j jsonb) returns text language sql as $$
  select string_agg(x ->> 'action', ',' order by (x ->> 'line')::int) from jsonb_array_elements(j -> 'rows') x $$;
grant execute on function pg_temp.acts(jsonb) to authenticated;
create function pg_temp.errs(j jsonb, l int) returns text language sql as $$
  select string_agg(e, ' | ') from jsonb_array_elements(j -> 'rows') x, jsonb_array_elements_text(x -> 'errors') e where (x ->> 'line')::int = l $$;
grant execute on function pg_temp.errs(jsonb, int) to authenticated;

do $$ declare j jsonb; v text; n int; mit text; kv1 text; kv2 text;
begin
  perform set_config('role', 'postgres', true);
  select admission_no into mit from public.student where school_id = 11 order by id limit 1;
  select s.admission_no into kv1 from public.student s join public.student_enrollment e on e.student_id = s.id and e.academic_year_id = (select id from public.academic_year where school_id = 1 and is_current)
   where s.school_id = 1 and s.status = 'active' order by s.id limit 1;
  select s.admission_no into kv2 from public.student s join public.student_enrollment e on e.student_id = s.id and e.academic_year_id = (select id from public.academic_year where school_id = 1 and is_current)
   where s.school_id = 1 and s.status = 'active' order by s.id offset 1 limit 1;

  -- ---------------------------------------------------------------- classes
  perform pg_temp.act('office@kv.demo', 'snm');
  j := public.ct_import('classes', jsonb_build_array(
        jsonb_build_object('line', 2, 'class', 'Test Z1', 'level', '13', 'sections', 'A, B'),
        jsonb_build_object('line', 3, 'class', 'Test Z1', 'level', '13', 'sections', 'C'),
        jsonb_build_object('line', 4, 'class', 'Test Z2', 'level', 'x'),
        jsonb_build_object('line', 5, 'class', 'Test Z3', 'level', '8')), false);
  if pg_temp.acts(j) <> 'new,error,error,error' then raise exception 'FAIL classes preview %', j; end if;
  if pg_temp.errs(j, 3) !~ 'twice' or pg_temp.errs(j, 4) !~ 'whole number' or pg_temp.errs(j, 5) !~ 'already class' then raise exception 'FAIL classes errors %', j; end if;
  if exists (select 1 from public.class where name = 'Test Z1') then raise exception 'FAIL preview wrote a class'; end if;
  j := public.ct_import('classes', jsonb_build_array(jsonb_build_object('line', 2, 'class', 'Test Z1', 'level', '13', 'sections', 'A, B')), true, 'generic', 'c.csv');
  if (j ->> 'added')::int <> 1 or (select count(*) from public.section s join public.class c on c.id = s.class_id where c.name = 'Test Z1') <> 2 then raise exception 'FAIL classes commit %', j; end if;
  j := public.ct_import('classes', jsonb_build_array(jsonb_build_object('line', 2, 'class', 'Test Z1', 'level', '13', 'sections', 'A, B')), true);
  if pg_temp.acts(j) <> 'same' or (select count(*) from public.section s join public.class c on c.id = s.class_id where c.name = 'Test Z1') <> 2 then raise exception 'FAIL classes re-run %', j; end if;
  j := public.ct_import('classes', jsonb_build_array(jsonb_build_object('line', 2, 'class', 'Test Z1', 'level', '13', 'sections', 'A, B, C')), true);
  if pg_temp.acts(j) <> 'update' or (select count(*) from public.section s join public.class c on c.id = s.class_id where c.name = 'Test Z1') <> 3 then raise exception 'FAIL classes add section %', j; end if;
  if (select count(*) from public.ct_import_run where kind = 'classes') < 3 then raise exception 'FAIL run log'; end if;

  -- ---------------------------------------------------------------- subjects
  j := public.ct_import('subjects', jsonb_build_array(jsonb_build_object('line', 2, 'code', 'TZS1', 'name', 'Test subject', 'classes', 'Test Z1'),
                                                       jsonb_build_object('line', 3, 'code', 'TZS2', 'name', 'Other', 'classes', 'Nope')), true);
  if pg_temp.acts(j) <> 'new,error' or not exists (select 1 from public.class_subject cs join public.subject s on s.id = cs.subject_id where s.code = 'TZS1') then raise exception 'FAIL subjects %', j; end if;
  j := public.ct_import('subjects', jsonb_build_array(jsonb_build_object('line', 2, 'code', 'TZS1', 'name', 'Test subject', 'classes', 'Test Z1')), true);
  if pg_temp.acts(j) <> 'same' then raise exception 'FAIL subjects re-run %', j; end if;

  -- ---------------------------------------------------------------- fee heads + opening balances
  j := public.ct_import('fee_heads', jsonb_build_array(jsonb_build_object('line', 2, 'name', 'Test Z fee', 'charge', 'Once', 'tuition', 'no'),
                                                        jsonb_build_object('line', 3, 'name', 'Test Z bad', 'charge', 'weekly')), true);
  if pg_temp.acts(j) <> 'new,error' then raise exception 'FAIL fee heads %', j; end if;
  j := public.ct_import('fee_heads', jsonb_build_array(jsonb_build_object('line', 2, 'name', 'test z FEE', 'charge', 'once', 'tuition', 'no')), true);
  if pg_temp.acts(j) <> 'same' then raise exception 'FAIL fee heads re-run (case-insensitive) %', j; end if;

  j := public.ct_import('opening_balances', jsonb_build_array(jsonb_build_object('line', 2, 'admission_no', kv1, 'amount', '1,500', 'due_date', '15/12/2026'),
                                                               jsonb_build_object('line', 3, 'admission_no', mit, 'amount', '100'),
                                                               jsonb_build_object('line', 4, 'admission_no', kv2, 'amount', '0')), true);
  if pg_temp.acts(j) <> 'new,error,error' or pg_temp.errs(j, 3) !~ 'No student' then raise exception 'FAIL opening balances (other institution must be not found) %', j; end if;
  select count(*) into n from public.fee_invoice f join public.student s on s.id = f.student_id where s.admission_no = kv1 and f.title = 'Opening balance' and f.amount = 1500;
  if n <> 1 then raise exception 'FAIL opening balance invoice %', n; end if;
  j := public.ct_import('opening_balances', jsonb_build_array(jsonb_build_object('line', 2, 'admission_no', kv1, 'amount', '1500', 'due_date', '2026-12-15')), true);
  if pg_temp.acts(j) <> 'same' then raise exception 'FAIL opening balance re-run %', j; end if;
  j := public.ct_import('opening_balances', jsonb_build_array(jsonb_build_object('line', 2, 'admission_no', kv1, 'amount', '1800', 'due_date', '2026-12-15')), true);
  if pg_temp.acts(j) <> 'update' or (select count(*) from public.fee_invoice f join public.student s on s.id = f.student_id where s.admission_no = kv1 and f.title = 'Opening balance') <> 1
     or not exists (select 1 from public.fee_invoice f join public.student s on s.id = f.student_id where s.admission_no = kv1 and f.title = 'Opening balance' and f.amount = 1800) then
    raise exception 'FAIL opening balance change %', j; end if;
  perform set_config('role', 'postgres', true);
  update public.fee_invoice f set paid_amount = 100, status = 'part' from public.student s where s.id = f.student_id and s.admission_no = kv1 and f.title = 'Opening balance';
  perform pg_temp.act('office@kv.demo', 'snm');
  j := public.ct_import('opening_balances', jsonb_build_array(jsonb_build_object('line', 2, 'admission_no', kv1, 'amount', '2000')), false);
  if pg_temp.errs(j, 2) !~ 'already has payments' then raise exception 'FAIL paid opening balance must not change %', j; end if;
  if exists (select 1 from public.fee_payment p join public.student s on s.id = p.student_id where s.admission_no = kv1 and p.created_at > now() - interval '1 minute') then
    raise exception 'FAIL opening balance made a payment'; end if;

  -- ---------------------------------------------------------------- past marks (drafts)
  j := public.ct_import('marks', jsonb_build_array(
        jsonb_build_object('line', 2, 'admission_no', kv1, 'subject_code', 'ENG', 'exam', 'Test Z exam', 'max_marks', '50', 'marks', '41'),
        jsonb_build_object('line', 3, 'admission_no', kv2, 'subject_code', 'ENG', 'exam', 'Test Z exam', 'max_marks', '50', 'marks', 'AB'),
        jsonb_build_object('line', 4, 'admission_no', kv2, 'subject_code', 'ENG', 'exam', 'Test Z exam', 'max_marks', '50', 'marks', '60'),
        jsonb_build_object('line', 5, 'admission_no', kv1, 'subject_code', 'NOPE', 'exam', 'Test Z exam', 'max_marks', '50', 'marks', '1')), true);
  if pg_temp.acts(j) <> 'new,new,error,error' then raise exception 'FAIL marks %', j; end if;
  if exists (select 1 from public.assessment where name = 'Test Z exam' and is_published) then raise exception 'FAIL imported marks were released'; end if;
  j := public.ct_import('marks', jsonb_build_array(
        jsonb_build_object('line', 2, 'admission_no', kv1, 'subject_code', 'ENG', 'exam', 'Test Z exam', 'max_marks', '50', 'marks', '41'),
        jsonb_build_object('line', 3, 'admission_no', kv2, 'subject_code', 'ENG', 'exam', 'Test Z exam', 'max_marks', '50', 'marks', 'ab')), true);
  if pg_temp.acts(j) <> 'same,same' then raise exception 'FAIL marks re-run %', j; end if;
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);
  update public.assessment set is_published = true where name = 'Test Z exam';
  perform pg_temp.act('office@kv.demo', 'snm');
  j := public.ct_import('marks', jsonb_build_array(jsonb_build_object('line', 2, 'admission_no', kv1, 'subject_code', 'ENG', 'exam', 'Test Z exam', 'max_marks', '50', 'marks', '42')), true);
  if pg_temp.errs(j, 2) !~ 'already released' then raise exception 'FAIL released marks changed %', j; end if;

  -- ---------------------------------------------------------------- hostel rooms + allocations
  j := public.ct_import('hostel_rooms', jsonb_build_array(jsonb_build_object('line', 2, 'hostel', 'Test Z House', 'hostel_kind', 'boys', 'room', '101', 'beds', '2', 'floor', '1'),
                                                           jsonb_build_object('line', 3, 'hostel', 'Test Z House', 'room', '102', 'beds', '99')), true);
  if pg_temp.acts(j) <> 'new,error' then raise exception 'FAIL hostel rooms %', j; end if;
  j := public.ct_import('hostel_rooms', jsonb_build_array(jsonb_build_object('line', 2, 'hostel', 'test z house', 'room', '101', 'beds', '2', 'floor', '1')), true);
  if pg_temp.acts(j) <> 'same' then raise exception 'FAIL hostel rooms re-run %', j; end if;
  j := public.ct_import('hostel_allocations', jsonb_build_array(jsonb_build_object('line', 2, 'admission_no', kv1, 'hostel', 'Test Z House', 'room', '101', 'bed', '1'),
                                                                 jsonb_build_object('line', 3, 'admission_no', kv2, 'hostel', 'Test Z House', 'room', '101', 'bed', '1'),
                                                                 jsonb_build_object('line', 4, 'admission_no', kv2, 'hostel', 'Test Z House', 'room', '101', 'bed', '3')), true);
  if pg_temp.acts(j) <> 'new,error,error' then raise exception 'FAIL allocations %', j; end if;
  j := public.ct_import('hostel_allocations', jsonb_build_array(jsonb_build_object('line', 2, 'admission_no', kv1, 'hostel', 'Test Z House', 'room', '101', 'bed', '1')), true);
  if pg_temp.acts(j) <> 'same' or (select count(*) from public.hostel_allocation a join public.student s on s.id = a.student_id where s.admission_no = kv1 and a.to_date is null) <> 1 then
    raise exception 'FAIL allocation re-run %', j; end if;
  j := public.ct_import('hostel_allocations', jsonb_build_array(jsonb_build_object('line', 2, 'admission_no', kv2, 'hostel', 'Test Z House', 'room', '101', 'bed', '1')), false);
  if pg_temp.errs(j, 2) !~ 'taken' then raise exception 'FAIL taken bed %', j; end if;

  -- ---------------------------------------------------------------- routes + riders
  j := public.ct_import('routes', jsonb_build_array(
        jsonb_build_object('line', 2, 'route_code', 'TZR', 'route_name', 'Test Z route', 'annual_fee', '9000', 'stop_no', '1', 'stop_name', 'Gate One', 'latitude', '28.61', 'longitude', '77.21', 'morning_time', '7:40'),
        jsonb_build_object('line', 3, 'route_code', 'TZR', 'stop_no', '2', 'stop_name', 'Market', 'latitude', '28.62', 'longitude', '77.22'),
        jsonb_build_object('line', 4, 'route_code', 'TZR', 'stop_no', '3', 'stop_name', 'No map')), true);
  if pg_temp.acts(j) <> 'new,new,error' then raise exception 'FAIL routes %', j; end if;
  j := public.ct_import('routes', jsonb_build_array(
        jsonb_build_object('line', 2, 'route_code', 'tzr', 'route_name', 'Test Z route', 'annual_fee', '9000', 'stop_no', '1', 'stop_name', 'Gate One', 'latitude', '28.61', 'longitude', '77.21', 'morning_time', '07:40')), true);
  if pg_temp.acts(j) <> 'same' then raise exception 'FAIL routes re-run %', j; end if;
  j := public.ct_import('riders', jsonb_build_array(jsonb_build_object('line', 2, 'admission_no', kv1, 'route_code', 'TZR', 'pickup_stop', 'Market'),
                                                     jsonb_build_object('line', 3, 'admission_no', kv2, 'route_code', 'TZR', 'pickup_stop', 'Nowhere')), true);
  if pg_temp.acts(j) <> 'new,error' and pg_temp.acts(j) <> 'update,error' then raise exception 'FAIL riders %', j; end if;
  j := public.ct_import('riders', jsonb_build_array(jsonb_build_object('line', 2, 'admission_no', kv1, 'route_code', 'TZR', 'pickup_stop', '2', 'drop_stop', 'market')), true);
  if pg_temp.acts(j) <> 'same' then raise exception 'FAIL riders re-run %', j; end if;

  -- ---------------------------------------------------------------- who may
  perform pg_temp.act('teacher@kv.demo', 'snm');
  begin perform public.ct_import('classes', '[{"line":2,"class":"Test Z9","level":"14"}]'::jsonb, true); raise exception 'FAIL teacher imported classes';
  exception when insufficient_privilege then null; end;
  perform pg_temp.act('parent@kv.demo', 'snm');
  begin perform public.ct_import('fee_heads', '[{"line":2,"name":"Hack"}]'::jsonb, true); raise exception 'FAIL parent imported fee heads';
  exception when insufficient_privilege then null; end;
  if exists (select 1 from public.ct_import_run) then raise exception 'FAIL parent reads the import log'; end if;
  perform pg_temp.act('student@kv.demo', 'snm');
  begin perform public.ct_import('marks', '[{"line":2}]'::jsonb, true); raise exception 'FAIL student imported marks';
  exception when insufficient_privilege then null; end;
  perform pg_temp.act('transport@kv.demo', 'snm');
  begin perform public.ct_import('fee_heads', '[{"line":2,"name":"Hack"}]'::jsonb, true); raise exception 'FAIL transport imported fee heads';
  exception when insufficient_privilege then null; end;

  -- ---------------------------------------------------------------- college: programmes, courses, past results; school kinds refused
  perform pg_temp.act('office@meridian.kv.demo', 'meridian');
  begin perform public.ct_import('classes', '[{"line":2,"class":"X","level":"1"}]'::jsonb, false); raise exception 'FAIL college imported classes';
  exception when others then if sqlerrm !~ 'programmes and courses' then raise; end if; end;
  j := public.ct_import('programmes', jsonb_build_array(jsonb_build_object('line', 2, 'code', 'TZP', 'name', 'Test Z programme', 'level', 'UG', 'years', '3', 'semesters', '6',
                                                                            'department_code', 'TZD', 'department_name', 'Test Z department')), true);
  if pg_temp.acts(j) <> 'new' or not exists (select 1 from public.department where code = 'TZD' and school_id = 11) then raise exception 'FAIL programmes %', j; end if;
  j := public.ct_import('courses', jsonb_build_array(jsonb_build_object('line', 2, 'code', 'TZC101', 'name', 'Test Z course', 'credits', '4', 'department_code', 'TZD'),
                                                      jsonb_build_object('line', 3, 'code', 'TZC102', 'name', 'Bad', 'credits', '99')), true);
  if pg_temp.acts(j) <> 'new,error' then raise exception 'FAIL courses %', j; end if;
  j := public.ct_import('courses', jsonb_build_array(jsonb_build_object('line', 2, 'code', 'TZC101', 'name', 'Test Z course', 'credits', '4', 'department_code', 'TZD')), true);
  if pg_temp.acts(j) not in ('update', 'same') then raise exception 'FAIL courses re-run %', j; end if;
  begin perform public.ct_import('results', '[{"line":2}]'::jsonb, false); raise exception 'FAIL office imported results while there is a Controller of Examinations';
  exception when insufficient_privilege then null; end;
  perform pg_temp.act('coe@meridian.kv.demo', 'meridian');
  j := public.ct_import('results', jsonb_build_array(
        jsonb_build_object('line', 2, 'admission_no', mit, 'course_code', 'TZC101', 'academic_year', (select name from public.academic_year where school_id = 11 and is_current), 'term', 'odd', 'grade', 'A', 'grade_point', '9'),
        jsonb_build_object('line', 3, 'admission_no', kv1, 'course_code', 'TZC101', 'academic_year', (select name from public.academic_year where school_id = 11 and is_current), 'term', 'odd', 'grade', 'A', 'grade_point', '9')), true);
  if pg_temp.acts(j) <> 'new,error' then raise exception 'FAIL results %', j; end if;
  j := public.ct_import('results', jsonb_build_array(
        jsonb_build_object('line', 2, 'admission_no', mit, 'course_code', 'TZC101', 'academic_year', (select name from public.academic_year where school_id = 11 and is_current), 'term', 'odd', 'grade', 'A', 'grade_point', '9')), true);
  if pg_temp.acts(j) <> 'same' then raise exception 'FAIL results re-run %', j; end if;
  -- past results are only added, never rewritten; a semester that has not ended is refused
  j := public.ct_import('results', jsonb_build_array(
        jsonb_build_object('line', 2, 'admission_no', mit, 'course_code', 'TZC101', 'academic_year', (select name from public.academic_year where school_id = 11 and is_current), 'term', 'odd', 'grade', 'B', 'grade_point', '7'),
        jsonb_build_object('line', 3, 'admission_no', mit, 'course_code', 'TZC101', 'academic_year', (select name from public.academic_year where school_id = 11 and is_current), 'term', 'even', 'grade', 'B', 'grade_point', '7')), true);
  if pg_temp.acts(j) <> 'error,error' or pg_temp.errs(j, 2) !~ 'already on file' or pg_temp.errs(j, 3) !~ 'not ended' then raise exception 'FAIL results overwrite / open semester %', j; end if;
  perform set_config('role', 'postgres', true);
  if (select grade from public.course_result cr join public.course c on c.id = cr.course_id where c.code = 'TZC101' and c.school_id = 11 limit 1) <> 'A' then raise exception 'FAIL grade rewritten'; end if;
  perform pg_temp.act('erp@meridian.kv.demo', 'meridian');
  begin perform public._ct_import_results('[{"line":2}]'::jsonb, false); raise exception 'FAIL ERP coordinator imported results';
  exception when insufficient_privilege then null; end;
  perform pg_temp.act('student@meridian.kv.demo', 'meridian');
  begin perform public._ct_import_results('[{"line":2}]'::jsonb, true); raise exception 'FAIL student imported results';
  exception when insufficient_privilege then null; end;

  -- anon cannot call it
  perform set_config('role', 'anon', true);
  begin perform public.ct_import('classes', '[]'::jsonb, false); raise exception 'FAIL anon';
  exception when insufficient_privilege then null; end;
  perform set_config('role', 'postgres', true);
  raise notice 'test-0510 OK';
end $$;
rollback;
