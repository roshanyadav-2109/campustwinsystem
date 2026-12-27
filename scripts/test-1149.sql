-- Self-test for 1149 (keeping every column: extra details, rows as received, remembered matching). Rolled back.
begin;
create function pg_temp.act(p_email text, p_slug text) returns void language plpgsql as $$
declare u uuid;
begin
  perform set_config('role', 'postgres', true);
  perform set_config('app.m_staff', '', true); perform set_config('app.m_mem', '', true);
  u := (select id from auth.users where lower(email) = lower(p_email));
  if u is null then raise exception 'FAIL demo login % missing', p_email; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal2', 'app_metadata', json_build_object('demo', true))::text, true);
  perform set_config('request.headers', json_build_object('x-campustwin-school', p_slug)::text, true);
  perform set_config('role', 'authenticated', true);
end $$;
create function pg_temp.no(what text, q text) returns void language plpgsql as $$
begin
  begin execute q; raise exception 'FAIL: %', what; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end; end $$;
grant execute on function pg_temp.act(text, text), pg_temp.no(text, text) to authenticated;

do $$ declare run bigint; j jsonb; n int; adm text; sid bigint; code text; stid bigint; rows jsonb; x bigint; r2 bigint; before int;
begin
  perform set_config('role', 'postgres', true);
  -- a student of the class teacher's own class, and a teacher of the same school
  select s.admission_no, s.id into adm, sid from public.student s where s.school_id = 1 and s.status = 'active' order by s.id limit 1;
  select st.employee_code, st.id into code, stid from public.staff st where st.school_id = 1 and st.employee_code is not null order by st.id limit 1;

  perform pg_temp.act('office@kv.demo', 'snm');
  run := public.ct_import_open('students', 'generic', 'a.csv', 2, '["Admission no","Hobby","Father Aadhaar No","Password","Caste"]'::jsonb, '{"matched":1,"extra":3,"out":1}'::jsonb);
  rows := jsonb_build_array(
    jsonb_build_object('line', 2, 'outcome', 'update', 'raw', jsonb_build_array(adm, 'Chess', '1234 5678 9012', 'secret', 'X'),
      'who', jsonb_build_object('admission_no', adm),
      'extras', jsonb_build_array(jsonb_build_object('heading', 'Hobby', 'value', 'Chess'), jsonb_build_object('heading', 'Father Aadhaar No', 'value', '123456789012'),
                                  jsonb_build_object('heading', 'Password', 'value', 'secret'), jsonb_build_object('heading', 'Caste', 'value', 'X'))),
    jsonb_build_object('line', 3, 'outcome', 'error', 'note', 'Admission no is missing', 'raw', jsonb_build_array('', 'Golf', '', '', '')));
  j := public.ct_import_keep(run, rows);
  if (j ->> 'updated')::int <> 1 or (j ->> 'failed')::int <> 1 or (j ->> 'extras')::int <> 3 then raise exception 'FAIL keep %', j; end if;
  if (select value from public.ct_extra where student_id = sid and heading = 'Father Aadhaar No') <> 'XXXXXXXX9012' then raise exception 'FAIL Aadhaar kept in full'; end if;
  if exists (select 1 from public.ct_import_file where run_id = run and raw::text ~ '56789012|1234 5678|secret') then raise exception 'FAIL kept row holds a secret'; end if;
  if app.ct_safe_value('Adhar No', '1234 5678 9012') <> 'XXXX XXXX 9012' or app.ct_safe_value('Adhaar', '123456789012') <> 'XXXXXXXX9012' or app.ct_safe_value('UIDAI number', '123456789012') <> 'XXXXXXXX9012' then raise exception 'FAIL Aadhaar by another spelling'; end if;
  -- the same file again changes nothing; a correction stays
  j := public.ct_import_keep(run, rows);
  if (j ->> 'extras')::int <> 0 then raise exception 'FAIL same part twice %', j; end if;
  select id into x from public.ct_extra where student_id = sid and heading = 'Hobby';
  perform public.ct_extra_save(x, 'Carrom');
  j := public.ct_import_keep(run, rows);
  if (select value from public.ct_extra where id = x) <> 'Carrom' then raise exception 'FAIL correction overwritten'; end if;
  perform public.ct_extra_save(x, '');
  j := public.ct_import_keep(run, rows);
  if exists (select 1 from public.ct_extra where id = x) then raise exception 'FAIL removed detail came back'; end if;

  run := public.ct_import_open('staff', 'generic', 's.csv', 1, '["Employee code","Blood group","Bank account"]'::jsonb, '{}'::jsonb);
  j := public.ct_import_keep(run, jsonb_build_array(jsonb_build_object('line', 2, 'outcome', 'update', 'raw', jsonb_build_array(code, 'O+', '1'),
        'who', jsonb_build_object('employee_code', code), 'extras', jsonb_build_array(jsonb_build_object('heading', 'Blood group', 'value', 'O+'), jsonb_build_object('heading', 'Bank account', 'value', '1')))));
  if (select count(*) from public.ct_extra where staff_id = stid) <> 2 or not (select restricted from public.ct_extra where staff_id = stid and heading = 'Bank account') then raise exception 'FAIL staff extras %', j; end if;

  perform public.ct_map_save('students', 'generic', '{"hobby":"extra","adm":"admissionNo"}'::jsonb);
  if (select count(*) from public.ct_import_map where kind = 'students') <> 2 then raise exception 'FAIL map'; end if;
  if (public.ct_import_summary() ->> 'students') is null then raise exception 'FAIL summary'; end if;

  -- a part of a large file adds no line of its own to the list
  select count(*) into before from public.ct_import_run;
  run := public.ct_import_open('classes', 'generic', 'c.csv', 1, '["Class","Level"]'::jsonb, '{}'::jsonb);
  j := public.ct_import_part(run, 'classes', '[{"line":2,"class":"Test K9","level":"13"}]'::jsonb, 'generic', 'c.csv');
  if (j ->> 'added')::int <> 1 or (select count(*) from public.ct_import_run) <> before + 1 then raise exception 'FAIL part %', j; end if;
  j := public.ct_import('classes', '[{"line":2,"class":"Test K9","level":"13"}]'::jsonb, true);
  if (select count(*) from public.ct_import_run) <> before + 2 then raise exception 'FAIL ct_import no longer logs its run'; end if;

  -- who may
  perform pg_temp.act('principal@kv.demo', 'snm');
  if exists (select 1 from public.ct_extra where restricted) then raise exception 'FAIL principal sees restricted details'; end if;
  if not exists (select 1 from public.ct_extra where staff_id = stid and heading = 'Blood group') then raise exception 'FAIL principal cannot see staff detail'; end if;
  perform pg_temp.no('principal corrected a detail', format('select public.ct_extra_save(%s, ''z'')', (select id from public.ct_extra where heading = 'Blood group' and staff_id = stid)));
  perform pg_temp.act('teacher@kv.demo', 'snm');
  if exists (select 1 from public.ct_extra where restricted or staff_id is not null) then raise exception 'FAIL teacher sees restricted or staff details'; end if;
  if exists (select 1 from public.ct_extra where student_id not in (select app.my_scope_students())) then raise exception 'FAIL teacher sees others'; end if;
  if exists (select 1 from public.ct_import_file) then raise exception 'FAIL teacher reads kept rows'; end if;
  perform pg_temp.no('teacher opened a file', 'select public.ct_import_open(''students'',''g'',''f'',1,''[]''::jsonb,''{}''::jsonb)');
  perform pg_temp.no('teacher kept rows', format('select public.ct_import_keep(%s, ''[]''::jsonb)', run));
  perform pg_temp.no('teacher saved matching', 'select public.ct_map_save(''students'',''generic'',''{"a":"out"}''::jsonb)');
  perform pg_temp.no('teacher wrote a detail directly', format('insert into public.ct_extra (student_id, heading, value, imported) values (%s, ''h'', ''v'', ''v'')', sid));
  foreach code in array array['parent@kv.demo', 'student@kv.demo'] loop
    perform pg_temp.act(code, 'snm');
    if exists (select 1 from public.ct_extra) or exists (select 1 from public.ct_import_file) or exists (select 1 from public.ct_import_map) then raise exception 'FAIL % reads import data', code; end if;
    if public.ct_import_summary() <> '{}'::jsonb then raise exception 'FAIL % summary', code; end if;
  end loop;
  -- outsider: another institution's office sees and changes nothing
  perform pg_temp.act('office@meridian.kv.demo', 'meridian');
  if exists (select 1 from public.ct_extra where school_id = 1) or exists (select 1 from public.ct_import_file where school_id = 1) or exists (select 1 from public.ct_import_map where school_id = 1) then
    raise exception 'FAIL outsider reads'; end if;
  perform pg_temp.no('outsider kept rows in another file', format('select public.ct_import_keep(%s, ''[]''::jsonb)', run));
  r2 := public.ct_import_open('students', 'generic', 'o.csv', 1, '["Admission no","Hobby"]'::jsonb, '{}'::jsonb);
  j := public.ct_import_keep(r2, jsonb_build_array(jsonb_build_object('line', 2, 'outcome', 'update', 'raw', '["a","b"]'::jsonb,
        'who', jsonb_build_object('admission_no', adm), 'extras', jsonb_build_array(jsonb_build_object('heading', 'Outsider', 'value', 'x')))));
  perform set_config('role', 'postgres', true);
  if exists (select 1 from public.ct_extra where heading = 'Outsider' and student_id = sid) then raise exception 'FAIL outsider wrote on another school''s student'; end if;
  perform set_config('role', 'anon', true);
  begin perform public.ct_import_summary(); raise exception 'FAIL anon'; exception when insufficient_privilege then null; end;
  perform set_config('role', 'postgres', true);
  raise notice 'test-1149 OK';
end $$;
rollback;
