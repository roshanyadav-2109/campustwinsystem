-- Self-test for 1150 (the rest of the student and staff form from an import; shared parents). Rolled back.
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

do $$ declare j jsonb; a bigint; b bigint; rows jsonb; n int; many jsonb; t0 timestamptz; who text;
begin
  perform pg_temp.act('office@kv.demo', 'snm');
  insert into public.student (admission_no, full_name, gender) values ('TZ-A', 'Test Zed One', 'female') returning id into a;
  insert into public.student (admission_no, full_name, gender) values ('TZ-B', 'Test Zed Two', 'male') returning id into b;
  rows := jsonb_build_array(
    jsonb_build_object('line', 2, 'admission_no', 'TZ-A',
      'profile', jsonb_build_object('city', 'Jaipur', 'blood_group', 'B+', 'height_cm', '120', 'father_name', 'Ravi Zed'),
      'identity', jsonb_build_object('category', 'obc', 'aadhaar_last4', '9012'),
      'parents', jsonb_build_array(jsonb_build_object('relation', 'Father', 'full_name', 'Ravi Zed', 'phone', '9000000001', 'occupation', 'Farmer'),
                                   jsonb_build_object('relation', 'Mother', 'full_name', 'Sita Zed', 'phone', '9000000001'))),
    jsonb_build_object('line', 3, 'admission_no', 'TZ-B',
      'parents', jsonb_build_array(jsonb_build_object('relation', 'Father', 'full_name', 'ravi zed', 'phone', '9000000001'))));
  j := public.ct_import_students_more(rows);
  if not (j -> 0 ->> 'changed')::boolean or j -> 0 -> 'unsaved' <> '[]'::jsonb then raise exception 'FAIL first run %', j; end if;
  if (select count(*) from public.guardian_student where student_id = a) <> 2 then raise exception 'FAIL father and mother'; end if;
  if (select count(distinct g.id) from public.guardian g join public.guardian_student gs on gs.guardian_id = g.id where gs.student_id in (a, b)) <> 2 then raise exception 'FAIL brothers and sisters do not share the father'; end if;
  if (select count(*) from public.guardian_student where student_id = a and is_primary) <> 1 then raise exception 'FAIL one primary parent'; end if;
  if (select city from public.student_profile where student_id = a) <> 'Jaipur' or (select category from public.student_identity where student_id = a) <> 'obc' then raise exception 'FAIL profile or identity'; end if;
  -- the same again changes nothing; blank cells wipe nothing
  j := public.ct_import_students_more(rows);
  if (j -> 0 ->> 'changed')::boolean or (j -> 1 ->> 'changed')::boolean then raise exception 'FAIL second run changed %', j; end if;
  j := public.ct_import_students_more(jsonb_build_array(jsonb_build_object('line', 2, 'admission_no', 'tz-a', 'profile', jsonb_build_object('house', 'Red'),
        'parents', jsonb_build_array(jsonb_build_object('relation', 'Father', 'full_name', 'Ravi Zed')))));
  if (select city || ' ' || house from public.student_profile where student_id = a) <> 'Jaipur Red' then raise exception 'FAIL blank wiped profile'; end if;
  if (select g.phone || ' ' || g.occupation from public.guardian g join public.guardian_student gs on gs.guardian_id = g.id where gs.student_id = a and g.relation = 'Father') <> '9000000001 Farmer' then raise exception 'FAIL blank wiped parent'; end if;
  -- another father in the file: the one on file keeps his name and phone, and the file's one is handed back
  j := public.ct_import_students_more(jsonb_build_array(jsonb_build_object('line', 2, 'admission_no', 'TZ-A', 'parents', jsonb_build_array(jsonb_build_object('relation', 'Father', 'full_name', 'Suresh Other', 'phone', '9000000077')))));
  if not (j -> 0 -> 'unsaved') @> '["parent.father"]'::jsonb or exists (select 1 from public.guardian where phone = '9000000077') then raise exception 'FAIL another father %', j; end if;
  j := public.ct_import_students_more(jsonb_build_array(jsonb_build_object('line', 2, 'admission_no', 'TZ-A', 'parents', jsonb_build_array(jsonb_build_object('relation', 'Father', 'full_name', 'Mr. Ravi  Zed', 'phone', '9000000001')))));
  if jsonb_array_length(j -> 0 -> 'unsaved') <> 0 then raise exception 'FAIL a title made another person %', j; end if;
  -- a value the database refuses is handed back, not lost and not fatal
  j := public.ct_import_students_more(jsonb_build_array(jsonb_build_object('line', 2, 'admission_no', 'TZ-B', 'profile', jsonb_build_object('pincode', 'abc'), 'identity', jsonb_build_object('pen', '1'))));
  if not (j -> 0 -> 'unsaved') @> '["profile","identity"]'::jsonb then raise exception 'FAIL unsaved %', j; end if;
  j := public.ct_import_staff_more(jsonb_build_array(jsonb_build_object('employee_code', (select employee_code from public.staff where employee_code is not null order by id limit 1), 'qualification', 'pg', 'appointment', 'contract', 'joined_on', '01/04/2020')));
  if not exists (select 1 from public.staff where qualification = 'pg' and appointment = 'contract' and joined_on = date '2020-04-01') then raise exception 'FAIL staff more %', j; end if;
  j := public.ct_import_staff_more(jsonb_build_array(jsonb_build_object('employee_code', (select employee_code from public.staff where employee_code is not null order by id limit 1), 'qualification', 'pg')));
  if (j ->> 'changed')::int <> 0 then raise exception 'FAIL staff re-run %', j; end if;

  -- 500 students in one part, well inside the 8 second limit
  insert into public.student (admission_no, full_name, gender) select 'TZM-' || i, 'Test Zed ' || i, 'female' from generate_series(1, 500) i;
  select jsonb_agg(jsonb_build_object('line', i + 1, 'admission_no', 'TZM-' || i, 'profile', jsonb_build_object('city', 'Kota'), 'identity', jsonb_build_object('category', 'sc'),
          'parents', jsonb_build_array(jsonb_build_object('relation', 'Father', 'full_name', 'Father ' || i, 'phone', (9100000000 + i)::text),
                                       jsonb_build_object('relation', 'Mother', 'full_name', 'Mother ' || i, 'phone', (9200000000 + i)::text))))
    into many from generate_series(1, 500) i;
  t0 := clock_timestamp();
  perform public.ct_import_students_more(many);
  if clock_timestamp() - t0 > interval '6 seconds' then raise exception 'FAIL 500 students took %', clock_timestamp() - t0; end if;
  raise notice '500 students: %', clock_timestamp() - t0;

  foreach who in array array['teacher@kv.demo', 'parent@kv.demo', 'student@kv.demo'] loop
    perform pg_temp.act(who, 'snm');
    perform pg_temp.no(who || ' wrote student details', 'select public.ct_import_students_more(''[]''::jsonb)');
    perform pg_temp.no(who || ' wrote staff details', 'select public.ct_import_staff_more(''[]''::jsonb)');
  end loop;
  perform pg_temp.act('office@meridian.kv.demo', 'meridian');
  j := public.ct_import_students_more(jsonb_build_array(jsonb_build_object('line', 2, 'admission_no', 'TZ-A', 'profile', jsonb_build_object('city', 'Elsewhere'))));
  if (j -> 0 ->> 'found')::boolean then raise exception 'FAIL outsider found another school''s student'; end if;
  perform set_config('role', 'postgres', true);
  raise notice 'test-1150 OK';
end $$;
rollback;
