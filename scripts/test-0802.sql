-- Self-test for 0802 (Start the new year). Rolled back by scripts/dry-run.py; raises 'FAIL ...' on a failure.
-- The switch is proved here only (never on the demo institutions for real): Westbridge North (a university campus with
-- semesters) is switched to a test 2027-28 and undone by a test support officer; the Demo School (snm) checks the school path.
do $$
declare
  v_new bigint; v_old bigint; j jsonb; r jsonb; n int; v_sem_old bigint; v_off bigint; v_snm_new bigint; v_pend int;
  c_office jsonb := json_build_object('sub', 'b2f123d7-cd73-4377-9578-c2148e35200b', 'role', 'authenticated')::jsonb;  -- a real (non-demo) office login
  c_demo jsonb := json_build_object('sub', 'b2f123d7-cd73-4377-9578-c2148e35200b', 'role', 'authenticated', 'email', 'office@westbridge.kv.demo')::jsonb;
  c_teacher jsonb := json_build_object('sub', 'ce89e71a-b4b7-456c-b05c-0b998c1decfb', 'role', 'authenticated')::jsonb;   -- a student
begin
  select id into v_old from public.academic_year where school_id = 14 and is_current;
  select id into v_sem_old from public.semester where school_id = 14 and is_current;
  insert into public.academic_year (school_id, name, start_date, end_date, is_current) values (14, '2027-28 (test 0802)', date '2027-07-01', date '2028-06-30', false)
  returning id into v_new;

  -- 1. the checklist: promotion not done blocks; no semesters yet is a warning
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', c_office::text, true);
  j := public.year_switch_check();
  if j ->> 'state' <> 'ready' or (j -> 'to' ->> 'id')::bigint <> v_new or (j -> 'from' ->> 'id')::bigint <> v_old then raise exception 'FAIL check pair %', j - 'facts'; end if;
  if not (j -> 'blocks') ? 'promotion' then raise exception 'FAIL promotion should block %', j -> 'blocks'; end if;
  if not (j -> 'warnings') ? 'semesters' or not (j -> 'warnings') ? 'fees' then raise exception 'FAIL warnings %', j -> 'warnings'; end if;
  v_pend := (j -> 'facts' -> 'promotion' ->> 'pending')::int;
  if v_pend <= 0 then raise exception 'FAIL pending %', j -> 'facts' -> 'promotion'; end if;
  begin perform public.year_switch_start(v_old, v_new, true); raise exception 'FAIL switched with promotion pending';
  exception when others then if sqlerrm not like 'Finish promotion first%' then raise; end if; end;

  -- a student cannot see the checklist or switch
  perform set_config('request.jwt.claims', c_teacher::text, true);
  if public.year_switch_check() is not null then raise exception 'FAIL student sees the checklist'; end if;
  begin perform public.year_switch_start(v_old, v_new, true); raise exception 'FAIL student switched';
  exception when others then if sqlerrm not like 'Only the office or the head%' then raise; end if; end;

  -- 2. promotion done for every non-final programme year (as the Promotion page would record it)
  perform set_config('role', 'postgres', true);
  insert into acad.promotion (school_id, student_id, from_year_id, to_year_id, from_section_id, to_section_id, outcome)
  select 14, e.student_id, v_old, v_new, e.section_id, e.section_id, 'retained'
    from public.student_enrollment e join public.student st on st.id = e.student_id and st.status = 'active'
   where e.school_id = 14 and e.academic_year_id = v_old
     and not exists (select 1 from acad.promotion p where p.student_id = e.student_id and p.to_year_id = v_new);
  get diagnostics n = row_count;
  if n > 2000 then raise exception 'SETUP: too many rows %', n; end if;
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', c_office::text, true);
  j := public.year_switch_check();
  if jsonb_array_length(j -> 'blocks') <> 0 then raise exception 'FAIL still blocked %', j -> 'facts' -> 'promotion'; end if;

  -- 3. warnings need "Start anyway"; a demo login can never switch
  begin perform public.year_switch_start(v_old, v_new, false); raise exception 'FAIL switched past warnings';
  exception when others then if sqlerrm not like 'Some things are not ready%' then raise; end if; end;
  perform set_config('request.jwt.claims', c_demo::text, true);
  begin perform public.year_switch_start(v_old, v_new, true); raise exception 'FAIL demo switched';
  exception when others then if sqlerrm not like 'This is a demo account%' then raise; end if; end;

  -- 4. Start anyway: atomic switch, semesters copied one year on, the first made current, logged
  perform set_config('request.jwt.claims', c_office::text, true);
  r := public.year_switch_start(v_old, v_new, true);
  perform set_config('role', 'postgres', true);
  if (select count(*) from public.academic_year where school_id = 14 and is_current) <> 1
     or not (select is_current from public.academic_year where id = v_new) then raise exception 'FAIL year flags'; end if;
  if (select count(*) from public.semester where academic_year_id = v_new) <> (select count(*) from public.semester where academic_year_id = v_old) then
    raise exception 'FAIL semesters not copied'; end if;
  if (select s.academic_year_id from public.semester s where s.school_id = 14 and s.is_current) <> v_new then raise exception 'FAIL current semester not in the new year'; end if;
  if (select min(starts_on) from public.semester where academic_year_id = v_new) <> (select min(starts_on) from public.semester where academic_year_id = v_old)
       + ((select start_date from public.academic_year where id = v_new) - (select start_date from public.academic_year where id = v_old)) then
    raise exception 'FAIL semester dates not moved on by the years'' gap'; end if;
  if not exists (select 1 from public.year_switch w where w.id = (r ->> 'switch_id')::bigint and w.forced and w.from_semester_id = v_sem_old) then raise exception 'FAIL not logged %', r; end if;

  -- 5. everyone simply sees the new year; old-year data stays readable
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', c_office::text, true);
  if app.current_year_id() <> v_new then raise exception 'FAIL office current year'; end if;
  select count(*) into n from public.student_enrollment where academic_year_id = v_old;
  if n = 0 then raise exception 'FAIL old year enrolments not readable'; end if;
  perform set_config('request.jwt.claims', c_teacher::text, true);
  if app.current_year_id() <> v_new then raise exception 'FAIL student current year'; end if;

  -- 6. no second switch by accident (stale screen sends the same pair)
  perform set_config('request.jwt.claims', c_office::text, true);
  begin perform public.year_switch_start(v_old, v_new, true); raise exception 'FAIL switched twice';
  exception when others then if sqlerrm not like 'The current year has already changed%' then raise; end if; end;
  j := public.year_switch_check();
  if j ->> 'state' <> 'no_next_year' or (j -> 'last_switch' ->> 'id')::bigint <> (r ->> 'switch_id')::bigint then raise exception 'FAIL after-switch state %', j; end if;

  -- 7. undo: not the office; CampusTwin Support the same day
  begin perform public.year_switch_undo((r ->> 'switch_id')::bigint, 'Test undo by office'); raise exception 'FAIL office undid';
  exception when others then if sqlerrm not like 'Only CampusTwin Support%' then raise; end if; end;
  perform set_config('role', 'postgres', true);
  insert into public.support_officer (email, full_name, active) values ('t0802@support.example', 'Test 0802 Officer', true) returning id into v_off;
  insert into public.support_assignment (officer_id, school_id) values (v_off, 14);
  insert into public.support_grant (school_id, officer_id, can_write, expires_at) values (14, v_off, true, now() + interval '1 hour');
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', gen_random_uuid(), 'role', 'authenticated', 'email', 't0802@support.example')::text, true);
  perform set_config('request.headers', json_build_object('x-campustwin-school', 'westbridge-north')::text, true);
  if not app.is_support_writer() then raise exception 'SETUP: support session not recognised'; end if;
  perform public.year_switch_undo((r ->> 'switch_id')::bigint, 'Test 0802: switched by mistake');
  perform set_config('role', 'postgres', true);
  if not (select is_current from public.academic_year where id = v_old) or (select is_current from public.academic_year where id = v_new) then raise exception 'FAIL undo flags'; end if;
  if (select id from public.semester where school_id = 14 and is_current) <> v_sem_old then raise exception 'FAIL undo semester'; end if;
  if (select undone_at from public.year_switch where id = (r ->> 'switch_id')::bigint) is null then raise exception 'FAIL undo not logged'; end if;
  perform set_config('request.headers', '{}', true);

  -- 8. the school path (Demo School): pending equals what the Promotion page's class ticks leave undone
  insert into public.academic_year (school_id, name, start_date, end_date, is_current)
  select 1, '2099-00 (test 0802)', y.start_date + 365, y.end_date + 365, false from public.academic_year y where y.school_id = 1 and y.is_current
  returning id into v_snm_new;
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', '4ff11e18-4eb3-4dcf-a142-27e3e072968c', 'role', 'authenticated')::text, true);
  j := public.year_switch_check();
  if (j -> 'to' ->> 'id')::bigint <> v_snm_new or (j ->> 'state') <> 'ready' then raise exception 'FAIL snm pair %', j - 'facts'; end if;
  select coalesce(sum(greatest(students - promoted, 0)), 0) into n
    from public.promotable_classes((j -> 'from' ->> 'id')::bigint, v_snm_new);
  if (j -> 'facts' -> 'promotion' ->> 'pending')::int <> n then raise exception 'FAIL snm pending % vs page %', j -> 'facts' -> 'promotion' ->> 'pending', n; end if;
  if (j -> 'facts' ->> 'higher_ed')::boolean or (j -> 'facts' -> 'semesters') is not null and (j -> 'facts' -> 'semesters') <> 'null'::jsonb then raise exception 'FAIL school has no semesters %', j -> 'facts' -> 'semesters'; end if;
  perform set_config('role', 'postgres', true);
  raise notice 'TEST 0802 OK pending_he=% snm_pending=% warnings=%', v_pend, n, j -> 'warnings';
end $$;
