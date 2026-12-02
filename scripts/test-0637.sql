-- Self-test for 0637 (NAAC 2.5.1/2.5.2 metrics, MOOC 40% note, convocation holds). Rolled-back dry run on samples.
do $$
declare v_mgmt uuid; j jsonb; v_stu bigint; v_school bigint; v_id bigint; v_note text; v_conv bigint; n int;
begin
  select pr.id into v_mgmt from public.profile pr join public.staff s on s.id = pr.staff_id where s.email = 'chancellor@westbridge.kv.demo' limit 1;
  if v_mgmt is null then raise exception 'FAIL setup: chancellor'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_mgmt, 'role', 'authenticated')::text, true);
  j := public.naac_exam_metrics();
  if j is null or not (j ? 'avg_days_to_result') or not (j ? 'grievance_requests') then raise exception 'FAIL metrics %', j; end if;
  perform set_config('request.jwt.claims', '', true);
  -- MOOC credits over 40% of this semester's registered credits are approved with a note
  select r.student_id, r.school_id into v_stu, v_school from acad.course_registration r join public.semester s on s.id = r.semester_id and s.is_current
    join public.school sc on sc.id = r.school_id and sc.is_sample where r.status in ('registered', 'approved') limit 1;
  if v_stu is not null then
    insert into acad.external_credit (school_id, student_id, platform, course_name, credits, completed_on, status)
    values (v_school, v_stu, 'SWAYAM', 'QA course', 40, current_date, 'pending') returning id into v_id;
    update acad.external_credit set status = 'approved' where id = v_id;
    select note into v_note from acad.external_credit where id = v_id;
    if coalesce(v_note, '') not like '%40% limit%' then raise exception 'FAIL no 40%% note: %', v_note; end if;
  end if;
  -- a held result keeps the student off the convocation roll
  select c.id into v_conv from acad.convocation c limit 1;
  select st.id into v_stu from public.student st join public.school s on s.id = st.school_id and s.is_sample limit 1;
  if v_conv is not null then
    insert into exam.exam_incident (school_id, session_id, exam_date, starts_at, student_id, description, status)
    select st.school_id, (select id from exam.exam_session where school_id = st.school_id limit 1), current_date, '10:00', st.id, 'QA case', 'open'
      from public.student st where st.id = v_stu and exists (select 1 from exam.exam_session where school_id = st.school_id);
    if found then
      delete from acad.convocation_entry where convocation_id = v_conv and student_id = v_stu;
      begin
        insert into acad.convocation_entry (convocation_id, student_id) values (v_conv, v_stu);
      exception when not_null_violation then null; end;
      get diagnostics n = row_count;
      if exists (select 1 from acad.convocation_entry where convocation_id = v_conv and student_id = v_stu) then raise exception 'FAIL held student on the roll'; end if;
    end if;
  end if;
  raise notice 'test-0637 OK';
end $$;
