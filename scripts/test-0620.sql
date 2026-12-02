-- Self-test for 0620 (student status foundation). Rolled-back dry run; raises on failure.
-- Demo School snm (school edition, id 1) and the sample college Meridian (id 11).
do $$
declare v_office uuid; v_head uuid; v_coff uuid; s1 bigint; s2 bigint; s3 bigint; s4 bigint; s_low bigint; s_top bigint; c1 bigint;
  v_year bigint; v_next bigint; v_cyear bigint; j jsonb; v_st text; v_ok boolean; v_sec bigint; v_low_sec bigint; v_top_sec bigint; n int;
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  select p.id into v_office from public.profile p join public.staff st on st.id = p.staff_id where st.school_id = 1 and st.role = 'office' and st.left_on is null limit 1;
  select p.id into v_head from public.profile p join public.staff st on st.id = p.staff_id where st.school_id = 1 and st.role = 'principal' and st.left_on is null limit 1;
  select p.id into v_coff from public.profile p join public.staff st on st.id = p.staff_id where st.school_id = 11 and st.role = 'office' and st.left_on is null limit 1;
  select id into v_year from public.academic_year where school_id = 1 and is_current;
  if v_office is null or v_head is null or v_coff is null or v_year is null then raise exception 'FAIL setup'; end if;
  s4 := (select (array_agg(e.student_id order by e.student_id))[4] from public.student_enrollment e join public.student s on s.id = e.student_id where e.academic_year_id = v_year and e.status = 'active' and s.status = 'active');
  s3 := (select (array_agg(e.student_id order by e.student_id))[3] from public.student_enrollment e join public.student s on s.id = e.student_id where e.academic_year_id = v_year and e.status = 'active' and s.status = 'active');
  s2 := (select (array_agg(e.student_id order by e.student_id))[2] from public.student_enrollment e join public.student s on s.id = e.student_id where e.academic_year_id = v_year and e.status = 'active' and s.status = 'active');
  s1 := (select (array_agg(e.student_id order by e.student_id))[1] from public.student_enrollment e join public.student s on s.id = e.student_id where e.academic_year_id = v_year and e.status = 'active' and s.status = 'active');

  -- 1. office: dropout. Dues (made sure there are some) need a confirmation
  insert into fees.fee_invoice (school_id, student_id, section_id, academic_year_id, title, amount, due_date, status)
  select 1, s1, e.section_id, v_year, 'QA 0620 dues', 500, v_today, 'due' from public.student_enrollment e where e.student_id = s1 and e.academic_year_id = v_year;
  perform set_config('request.jwt.claims', json_build_object('sub', v_office, 'role', 'authenticated')::text, true);
  v_ok := false; begin perform public.student_leave(s1, 'dropout', null, null, false); exception when others then v_ok := sqlerrm like 'Open dues%'; end;
  if not v_ok then raise exception 'FAIL dues not asked for'; end if;
  v_ok := false; begin perform public.student_leave(s1, 'dropout', v_today + 3, null, true); exception when others then v_ok := sqlerrm like '%future%'; end;
  if not v_ok then raise exception 'FAIL future date allowed'; end if;
  v_ok := false; begin perform public.student_leave(s1, 'expelled', null, 'order 1', true); exception when others then v_ok := sqlerrm like 'Only the head%'; end;
  if not v_ok then raise exception 'FAIL office could expel'; end if;
  j := public.student_leave(s1, 'dropout', null, null, true);
  if j ->> 'status' <> 'discontinued' or jsonb_array_length(j -> 'dues') < 1 then raise exception 'FAIL leave result %', j; end if;
  if (select status || '/' || left_reason || '/' || (left_on = v_today)::text from public.student where id = s1) <> 'discontinued/dropout/true' then raise exception 'FAIL student row'; end if;
  if (select status from public.student_enrollment where student_id = s1 and academic_year_id = v_year) <> 'transferred' then raise exception 'FAIL class place not closed'; end if;
  if not exists (select 1 from public.student_exit where student_id = s1 and kind = 'left' and to_status = 'discontinued' and reason = 'dropout' and jsonb_array_length(dues) >= 1 and by_user = v_office) then raise exception 'FAIL exit row'; end if;
  v_ok := false; begin perform public.student_leave(s1, 'dropout', null, null, true); exception when others then v_ok := sqlerrm like '%not on the rolls%'; end;
  if not v_ok then raise exception 'FAIL left twice'; end if;
  -- 2. return
  j := public.student_return(s1, 'came back');
  if (select status || coalesce(left_reason, '-') || coalesce(left_on::text, '-') from public.student where id = s1) <> 'active--' then raise exception 'FAIL return fields'; end if;
  if (select status from public.student_enrollment where student_id = s1 and academic_year_id = v_year) <> 'active' then raise exception 'FAIL class place not reopened'; end if;
  if not exists (select 1 from public.student_exit where student_id = s1 and kind = 'returned' and note = 'came back') then raise exception 'FAIL returned row'; end if;
  -- 3. isolation: a Meridian student is unknown here
  select id into c1 from public.student where school_id = 11 and status = 'active' limit 1;
  v_ok := false; begin perform public.student_leave(c1, 'dropout', null, null, true); exception when others then v_ok := sqlerrm like 'Unknown student%'; end;
  if not v_ok then raise exception 'FAIL other institution reachable'; end if;
  -- 4. head expels; office cannot undo; head can
  perform set_config('request.jwt.claims', json_build_object('sub', v_head, 'role', 'authenticated')::text, true);
  j := public.student_leave(s2, 'expelled', null, 'Order 7/2025', true);
  if (select status from public.student where id = s2) <> 'expelled' then raise exception 'FAIL expel'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_office, 'role', 'authenticated')::text, true);
  v_ok := false; begin perform public.student_return(s2); exception when others then v_ok := sqlerrm like 'Only the head%'; end;
  if not v_ok then raise exception 'FAIL office undid an expulsion'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_head, 'role', 'authenticated')::text, true);
  perform public.student_return(s2);
  -- 5. suspension now, then end
  perform set_config('request.jwt.claims', json_build_object('sub', v_office, 'role', 'authenticated')::text, true);
  j := public.student_suspend(s3, v_today, v_today + 3, 'Fight, order 3');
  if (select status from public.student where id = s3) <> 'suspended' then raise exception 'FAIL suspend'; end if;
  if (select status from public.student_enrollment where student_id = s3 and academic_year_id = v_year) <> 'active' then raise exception 'FAIL suspension closed the class place'; end if;
  if not exists (select 1 from public.student_exit where student_id = s3 and kind = 'suspended' and note = 'Fight, order 3') then raise exception 'FAIL suspended row'; end if;
  perform public.student_suspend_end(s3, 'lifted');
  if (select status || coalesce(suspended_until::text, '-') from public.student where id = s3) <> 'active-' then raise exception 'FAIL suspension end'; end if;
  -- future suspension waits for the daily job
  perform public.student_suspend(s3, v_today + 2, v_today + 4, 'later');
  if (select status from public.student where id = s3) <> 'active' then raise exception 'FAIL future suspension started early'; end if;
  perform set_config('request.jwt.claims', '', true);
  perform public.student_status_daily();
  if (select status from public.student where id = s3) <> 'active' then raise exception 'FAIL daily job started a future suspension'; end if;
  -- 6. deceased: no dues confirmation needed, ID card revoked
  insert into public.id_card (school_id, student_id, academic_year_id, verify_token) values (1, s4, v_year, 'qa0620' || s4);
  perform set_config('request.jwt.claims', json_build_object('sub', v_office, 'role', 'authenticated')::text, true);
  perform public.student_leave(s4, 'deceased', v_today - 1, null, false);
  if (select status || left_reason from public.student where id = s4) <> 'deceaseddeceased' then raise exception 'FAIL deceased'; end if;
  if (select status from public.id_card where student_id = s4 and verify_token = 'qa0620' || s4) <> 'revoked' then raise exception 'FAIL ID card not revoked'; end if;
  -- 7. promotion: graduated only from the final class
  insert into public.academic_year (school_id, name, start_date, end_date, is_current) values (1, 'QA-2026-27', '2026-04-01', '2027-03-31', false) returning id into v_next;
  select e.student_id, e.section_id into s_low, v_low_sec from public.student_enrollment e join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id join public.student s on s.id = e.student_id
   where e.academic_year_id = v_year and e.status = 'active' and s.status = 'active' and c.school_id = 1 and c.level = (select min(level) from public.class where school_id = 1) limit 1;
  select e.student_id, e.section_id into s_top, v_top_sec from public.student_enrollment e join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id join public.student s on s.id = e.student_id
   where e.academic_year_id = v_year and e.status = 'active' and s.status = 'active' and c.school_id = 1 and c.level = (select max(level) from public.class where school_id = 1) limit 1;
  v_ok := false; begin perform public.commit_promotion(v_year, v_next, jsonb_build_array(jsonb_build_object('student_id', s_low, 'outcome', 'graduated'))); exception when others then v_ok := sqlerrm like '%final class%'; end;
  if not v_ok then raise exception 'FAIL graduated allowed from the lowest class'; end if;
  -- the principal must have approved a recommendation (school rule): approve one for this student
  insert into acad.promotion_recommendation (school_id, student_id, from_year_id, to_year_id, section_id, outcome, status) values (1, s_top, v_year, v_next, v_top_sec, 'graduated', 'approved');
  perform public.commit_promotion(v_year, v_next, jsonb_build_array(jsonb_build_object('student_id', s_top, 'outcome', 'graduated')));
  if (select status || left_reason from public.student where id = s_top) <> 'alumnipassed_out' then raise exception 'FAIL pass out'; end if;
  if (select status from public.student_enrollment where student_id = s_top and academic_year_id = v_year) <> 'active' then raise exception 'FAIL pass-out closed the finished year'; end if;
  if not exists (select 1 from public.student_exit where student_id = s_top and kind = 'graduated') then raise exception 'FAIL graduated row'; end if;
  -- 8. college: Promotion "graduated" refused, completed_pending works
  select id into v_cyear from public.academic_year where school_id = 11 and is_current;
  perform set_config('request.jwt.claims', json_build_object('sub', v_coff, 'role', 'authenticated')::text, true);
  select e.student_id into c1 from public.student_enrollment e join public.student s on s.id = e.student_id where e.academic_year_id = v_cyear and e.status = 'active' and s.status = 'active' limit 1;
  insert into public.academic_year (school_id, name, start_date, end_date, is_current) values (11, 'QA-2027-28', '2027-04-01', '2028-03-31', false) returning id into v_next;
  v_ok := false; begin perform public.commit_promotion(v_cyear, v_next, jsonb_build_array(jsonb_build_object('student_id', c1, 'outcome', 'graduated'))); exception when others then v_ok := sqlerrm like 'Colleges and universities graduate%'; end;
  if not v_ok then raise exception 'FAIL college could graduate in Promotion'; end if;
  j := public.student_mark_completed(array[c1], 'backlogs in 2 courses');
  if (j ->> 'marked')::int <> 1 or (select status from public.student where id = c1) <> 'completed_pending' then raise exception 'FAIL completed_pending %', j; end if;
  if (select status from public.student_enrollment where student_id = c1 and academic_year_id = v_cyear) <> 'transferred' then raise exception 'FAIL completed did not close the class place'; end if;
  if not app.on_rolls_or_passed_out(c1, v_cyear) then raise exception 'FAIL backlog registration closed for completed_pending'; end if;
  if not exists (select 1 from public.student_exit where student_id = c1 and kind = 'completed_pending' and note = 'backlogs in 2 courses') then raise exception 'FAIL completed row'; end if;
  -- school cannot use completed_pending
  perform set_config('request.jwt.claims', json_build_object('sub', v_office, 'role', 'authenticated')::text, true);
  v_ok := false; begin perform public.student_mark_completed(array[s3]); exception when others then v_ok := sqlerrm like 'Only colleges%'; end;
  if not v_ok then raise exception 'FAIL school marked completed'; end if;
  -- 9. a direct status change (any path) is still logged, with a reason filled in
  perform set_config('request.jwt.claims', '', true);
  update public.student set status = 'transferred' where id = s3;
  if (select left_reason from public.student where id = s3) <> 'transfer' or not exists (select 1 from public.student_exit where student_id = s3 and kind = 'left' and reason = 'transfer') then raise exception 'FAIL direct path not logged'; end if;
  -- 10. read access: office sees the log, anon-like nobody cannot write
  perform set_config('request.jwt.claims', json_build_object('sub', v_office, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.student_exit where school_id = 1;
  if n < 5 then raise exception 'FAIL office cannot read the log (%)', n; end if;
  v_ok := false; begin insert into public.student_exit (school_id, student_id, kind, from_status, to_status, on_date) values (1, s3, 'left', 'active', 'transferred', v_today); exception when others then v_ok := true; end;
  if not v_ok then raise exception 'FAIL direct insert allowed'; end if;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  raise notice 'test-0620 OK';
end $$;
