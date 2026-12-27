-- Self-test for 1151 (students who have left, earlier years' classes). Rolled back.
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
create function pg_temp.acts(j jsonb) returns text language sql as $$
  select string_agg(x ->> 'action', ',' order by (x ->> 'line')::int) from jsonb_array_elements(j) x $$;
grant execute on function pg_temp.act(text, text), pg_temp.no(text, text), pg_temp.acts(jsonb) to authenticated;

do $$ declare j jsonb; rows jsonb; active text; cl text; se text; yr text; old text; n int; who text; msgs bigint;
begin
  perform set_config('role', 'postgres', true);
  select admission_no into active from public.student where school_id = 1 and status = 'active' order by id limit 1;
  select c.name, s.name into cl, se from public.section s join public.class c on c.id = s.class_id where c.school_id = 1 order by s.id limit 1;
  select name, (extract(year from start_date)::int - 6)::text || '-' || lpad(((extract(year from start_date)::int - 5) % 100)::text, 2, '0') into yr, old
    from public.academic_year where school_id = 1 and is_current;

  perform pg_temp.act('office@kv.demo', 'snm');
  rows := jsonb_build_array(
    jsonb_build_object('line', 2, 'admission_no', 'TZL-1', 'full_name', 'Left One', 'gender', 'female', 'left_on', '31/03/2024', 'reason', 'TC issued'),
    jsonb_build_object('line', 3, 'admission_no', active, 'full_name', 'Should not change', 'reason', 'Dropped'),
    jsonb_build_object('line', 4, 'admission_no', 'TZL-2', 'full_name', 'Left Two', 'left_on', 'nonsense', 'gender', 'F'));
  j := public.ct_import_left(rows, false);
  if pg_temp.acts(j) <> 'new,error,error' or exists (select 1 from public.student where admission_no = 'TZL-1') then raise exception 'FAIL left preview %', j; end if;
  j := public.ct_import_left(rows, true);
  if not exists (select 1 from public.student where admission_no = 'TZL-1' and status = 'transferred' and left_reason = 'transfer' and left_on = date '2024-03-31') then raise exception 'FAIL left %', j; end if;
  j := public.ct_import_left(rows, true);
  if pg_temp.acts(j) <> 'same,error,error' then raise exception 'FAIL left re-run %', j; end if;
  perform set_config('role', 'postgres', true);
  if exists (select 1 from public.person_membership m join public.student s on s.id = m.student_id where s.admission_no = 'TZL-1') then raise exception 'FAIL a login was made'; end if;
  perform pg_temp.act('office@kv.demo', 'snm');

  rows := jsonb_build_array(
    jsonb_build_object('line', 2, 'admission_no', 'TZL-1', 'academic_year', old, 'class', cl, 'section', se, 'roll_no', '4'),
    jsonb_build_object('line', 3, 'admission_no', active, 'academic_year', yr, 'class', cl, 'section', se),
    jsonb_build_object('line', 4, 'admission_no', 'TZL-1', 'academic_year', 'long ago', 'class', cl, 'section', se));
  j := public.ct_import_past_classes(rows, false);
  if pg_temp.acts(j) <> 'new,error,error' then raise exception 'FAIL past preview %', j; end if;
  j := public.ct_import_past_classes(rows, true);
  if pg_temp.acts(j) <> 'new,error,error' then raise exception 'FAIL past commit %', j; end if;
  select count(*) into n from public.student_enrollment e join public.student s on s.id = e.student_id where s.admission_no = 'TZL-1' and e.roll_no = 4 and e.status = 'promoted';
  if n <> 1 or (select count(*) from public.academic_year where is_current) <> 1 then raise exception 'FAIL past class %', n; end if;
  j := public.ct_import_past_classes(rows, true);
  if pg_temp.acts(j) <> 'same,error,error' then raise exception 'FAIL past re-run %', j; end if;

  foreach who in array array['teacher@kv.demo', 'parent@kv.demo', 'student@kv.demo'] loop
    perform pg_temp.act(who, 'snm');
    perform pg_temp.no(who || ' added a left student', 'select public.ct_import_left(''[]''::jsonb, true)');
    perform pg_temp.no(who || ' added a past class', 'select public.ct_import_past_classes(''[]''::jsonb, true)');
  end loop;
  perform pg_temp.act('office@meridian.kv.demo', 'meridian');
  j := public.ct_import_past_classes(jsonb_build_array(jsonb_build_object('line', 2, 'admission_no', 'TZL-1', 'academic_year', old, 'class', cl, 'section', se)), false);
  if pg_temp.acts(j) <> 'error' then raise exception 'FAIL outsider %', j; end if;
  perform set_config('role', 'postgres', true);
  raise notice 'test-1151 OK';
end $$;
rollback;
