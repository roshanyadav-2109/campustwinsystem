-- Self-test for 0664 (placement conditions). Rolled back; raises on failure. Makes its own placement organisation, head, company,
-- drive and job (the Placement demo institution it used before was removed on 7 Dec).
do $$
declare v_org uuid := gen_random_uuid(); v_head uuid := gen_random_uuid(); v_sid bigint; v_job bigint; v_co bigint; v_app bigint; v_off bigint;
        ok boolean; n int; e record; v_drive bigint; v_other bigint;
begin
  insert into auth.users (id, email, aud, role, email_confirmed_at, raw_app_meta_data) values (v_head, 'qa-0664-head-' || v_head || '@example.com', 'authenticated', 'authenticated', now(), '{}');
  insert into core.organisation (id, name) values (v_org, 'Sample - placement 0664 ' || left(v_org::text, 8));
  insert into core.subscription (org_id, product_code, status) values (v_org, 'placement', 'active');
  insert into plc.settings (org_id) values (v_org);
  insert into plc.role_grant (org_id, user_id, role, scope) values (v_org, v_head, 'tpo_head', '{}');
  insert into plc.company (org_id, name, status) values (v_org, 'QA 0664 Co', 'active') returning id into v_co;
  insert into plc.drive (org_id, company_id, title, status) values (v_org, v_co, 'QA 0664 drive', 'registration_open') returning id into v_drive;
  insert into plc.job (org_id, company_id, drive_id, title, status) values (v_org, v_co, v_drive, 'QA 0664 role', 'open') returning id into v_job;
  -- another student with an open application on the drive (for step 8)
  insert into plc.student (org_id, roll_number, full_name, programme, batch_year, cgpa, active_backlogs, history_backlogs, status)
    values (v_org, 'QA0664R9', 'QA Other', 'B.Tech', 2027, 8.00, 0, 0, 'active') returning id into v_other;
  insert into plc.application (org_id, job_id, student_id, source) values (v_org, v_job, v_other, 'office');

  -- 1. a CampusTwin student arrives; a student correction is approved; the next published result replaces it
  perform plc.link_take_students(v_org, '[{"source_ref":"QA-0664-1","status":"active","roll_number":"QA0664R1","full_name":"QA Student","campus":"Main","programme":"B.Tech","batch_year":"2027","cgpa":"7.00","active_backlogs":"0","history_backlogs":"0"}]');
  select id into v_sid from plc.student where org_id = v_org and source_ref = 'QA-0664-1';
  if v_sid is null then raise exception 'FAIL setup: student not imported'; end if;
  update plc.student set cgpa = 9.1, edited_by_student = array['cgpa'] where id = v_sid;
  perform plc.link_take_students(v_org, '[{"source_ref":"QA-0664-1","status":"active","roll_number":"QA0664R1","full_name":"QA Student","campus":"Main","programme":"B.Tech","batch_year":"2027","cgpa":"7.40","active_backlogs":"1","history_backlogs":"1"}]');
  if (select cgpa from plc.student where id = v_sid) <> 7.40 or (select active_backlogs from plc.student where id = v_sid) <> 1 then
    raise exception 'FAIL published result did not replace the old correction'; end if;
  -- an office sheet import still keeps the approved correction
  update plc.student set cgpa = 9.1 where id = v_sid;
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform plc._stu_import_core(v_org, null, '[{"roll_number":"QA0664R1","full_name":"QA Student","cgpa":"6.00"}]', true);
  if (select cgpa from plc.student where id = v_sid) <> 9.1 then raise exception 'FAIL sheet import replaced an approved correction'; end if;
  perform set_config('request.jwt.claims', '', true);

  -- 2. the student leaves (TC): "left", not "opted out"; then reappears from another campus: same record, active
  perform plc.link_take_students(v_org, '[{"source_ref":"QA-0664-1","status":"transferred"}]');
  if (select status from plc.student where id = v_sid) <> 'left' then raise exception 'FAIL left not used'; end if;
  perform plc.link_take_students(v_org, '[{"source_ref":"QA-0664-2","status":"active","roll_number":"QA0664R1","full_name":"QA Student","campus":"North","programme":"B.Tech","batch_year":"2027","cgpa":"7.50"}]');
  if (select status || '/' || source_ref || '/' || campus from plc.student where id = v_sid) <> 'active/QA-0664-2/North' then
    raise exception 'FAIL campus move made a new record (%)', (select status || '/' || source_ref || '/' || campus from plc.student where id = v_sid); end if;
  if (select count(*) from plc.student where org_id = v_org and roll_number = 'QA0664R1') <> 1 then raise exception 'FAIL duplicate record'; end if;

  -- 3. reports leave out students who left
  update plc.student set status = 'left' where id = v_sid;
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  if exists (select 1 from plc._d_pop(v_org, 2027) p where p.id = v_sid) then raise exception 'FAIL a student who left is in the batch'; end if;
  perform set_config('request.jwt.claims', '', true);
  update plc.student set status = 'active' where id = v_sid;

  -- 4. an allow override does not lift debarred; it still lifts a marks rule
  delete from plc.eligibility where job_id = v_job;
  insert into plc.eligibility (org_id, job_id, rules) values (v_org, v_job, '{"min_cgpa": 9.5}');
  insert into plc.eligibility_override (org_id, job_id, student_id, kind, reason) values (v_org, v_job, v_sid, 'allow', 'QA override');
  select * into e from plc._c_eval(v_org, '{"min_cgpa": 9.5}', v_job, v_sid);
  if not e.ok then raise exception 'FAIL allow did not lift the CGPA rule %', e.failed_rules; end if;
  insert into plc.application (org_id, job_id, student_id, source) values (v_org, v_job, v_sid, 'office') returning id into v_app;
  perform plc._d_set_student_status(v_org, v_sid, 'debarred', 'QA debar');
  select * into e from plc._c_eval(v_org, '{"min_cgpa": 9.5}', v_job, v_sid);
  if e.ok then raise exception 'FAIL allow lifted a debarment'; end if;

  -- 5. debarred: open application withdrawn; no on-campus offer, off-campus still allowed
  if (select status from plc.application where id = v_app) <> 'withdrawn' then raise exception 'FAIL application kept after debarment'; end if;
  begin
    perform plc._d_insert_offer(v_org, v_sid, v_co, null, v_job, null, 'offer', 'QA role', 500000, '{}'::jsonb, null, null, null, null, 'office', 'QA');
    ok := false;
  exception when others then ok := sqlerrm like '%debarred%'; end;
  if not ok then raise exception 'FAIL on-campus offer for a debarred student'; end if;
  v_off := plc._d_insert_offer(v_org, v_sid, v_co, null, null, null, 'offer', 'QA off campus', 400000, '{}'::jsonb, null, null, null, null, 'off_campus', 'QA');

  -- 6. one outcome per student: accepted job + entrepreneur counts as placed only
  perform set_config('request.jwt.claims', '', true);
  update plc.student set status = 'placed' where id = v_sid;
  update plc.offer set status = 'accepted' where id = v_off;
  insert into plc.outcome (org_id, student_id, kind, recorded_by) values (v_org, v_sid, 'entrepreneur', v_head);
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  select * into e from plc._d_student_outcomes(v_org, 2027) x where x.id = v_sid;
  if not e.placed or e.entrepreneur then raise exception 'FAIL counted twice (placed %, entrepreneur %)', e.placed, e.entrepreneur; end if;

  -- 7. joined marked by mistake: the office sets it back to accepted, with a reason
  perform set_config('request.jwt.claims', json_build_object('sub', v_head, 'role', 'authenticated')::text, true);
  perform plc.offer_set_status(v_off, 'joined', null, null);
  begin perform plc.offer_set_status(v_off, 'accepted', null, null); ok := false; exception when others then ok := true; end;
  if not ok then raise exception 'FAIL undo without a reason'; end if;
  perform plc.offer_set_status(v_off, 'accepted', 'QA marked by mistake', null);
  if (select status from plc.offer where id = v_off) <> 'accepted' then raise exception 'FAIL joined not undone'; end if;

  -- 8. a cancelled drive withdraws its open applications
  select count(*) into n from plc.application a join plc.job j on j.id = a.job_id where j.drive_id = v_drive and a.status in ('registered', 'shortlisted');
  if n = 0 then raise exception 'FAIL setup: drive has no open applications'; end if;
  perform plc.drive_set_status(v_drive, 'cancelled', 'QA company withdrew');
  select count(*) into n from plc.application a join plc.job j on j.id = a.job_id where j.drive_id = v_drive and a.status in ('registered', 'shortlisted');
  if n <> 0 then raise exception 'FAIL % applications still open on a cancelled drive', n; end if;
  perform set_config('request.jwt.claims', '', true);
  raise notice 'test-0664 OK';
end $$;
