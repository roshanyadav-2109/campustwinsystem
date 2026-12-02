-- Self-test for 0650 (hostel rules and audit trails). Rolled-back dry run on the Westbridge North demo campus; raises on failure.
do $$
declare v_stu bigint := 3736; v_stu_uid uuid; v_par_uid uuid; v_warden uuid; v_pass bigint; v_ok boolean; v_n int; v_inc bigint; v_school bigint;
begin
  select ps.id, pg.id, s.school_id into v_stu_uid, v_par_uid, v_school from public.student s join public.profile ps on ps.student_id = s.id and ps.role = 'student'
    join public.guardian_student g on g.student_id = s.id join public.profile pg on pg.guardian_id = g.guardian_id where s.id = v_stu limit 1;
  if v_par_uid is null then raise exception 'FAIL setup: demo student or parent login missing'; end if;
  -- the office runs every hostel (a stand-in for the warden)
  select p.id into v_warden from public.profile p join public.staff sf on sf.id = p.staff_id where sf.school_id = v_school and sf.role = 'office' and sf.left_on is null order by p.id limit 1;
  if v_warden is null then raise exception 'FAIL setup: office login missing'; end if;

  -- 1. a girl cannot get a bed in a boys' hostel, even by a direct write
  v_ok := false;
  begin
    insert into ops.hostel_allocation (school_id, room_id, bed_no, student_id, from_date)
    select r.school_id, r.id, 1, v_stu, current_date from ops.hostel_room r join ops.hostel h on h.id = r.hostel_id where h.kind = 'boys' and r.school_id = v_school limit 1;
  exception when others then v_ok := sqlerrm like '%boys hostel%';
  end;
  if not v_ok then raise exception 'FAIL girl allotted to a boys hostel'; end if;
  -- an inactive student gets no new stay
  select s.id into v_n from public.student s where s.school_id = v_school and s.status = 'active'
     and not exists (select 1 from ops.hostel_allocation a where a.student_id = s.id) limit 1;
  update public.student set status = 'transferred' where id = v_n;
  v_ok := false;
  begin
    insert into ops.hostel_allocation (school_id, room_id, bed_no, student_id, from_date)
    select r.school_id, r.id, 1, v_n, current_date
      from ops.hostel_room r join ops.hostel h on h.id = r.hostel_id where h.kind = 'mixed' and r.school_id = v_school
       and not exists (select 1 from ops.hostel_allocation a where a.room_id = r.id) limit 1;
  exception when others then v_ok := sqlerrm like '%not active%';
  end;
  if not v_ok then raise exception 'FAIL inactive student allotted'; end if;

  -- 2. audit triggers exist; discipline records are not deleted by users
  select count(*) into v_n from pg_trigger where tgname = 'trg_log_change' and tgrelid in ('ops.hostel_allocation'::regclass, 'ops.hostel_room'::regclass, 'ops.hostel_pass'::regclass, 'ops.hostel_roll'::regclass, 'public.discipline_incident'::regclass);
  if v_n <> 5 then raise exception 'FAIL audit triggers % of 5', v_n; end if;
  insert into public.discipline_incident (school_id, student_id, occurred_on, category, description, status) values (v_school, v_stu, current_date, 'conduct', 'QA 0650 test', 'open') returning id into v_inc;
  perform set_config('request.jwt.claims', json_build_object('sub', v_warden, 'role', 'authenticated')::text, true);
  v_ok := false;
  begin delete from public.discipline_incident where id = v_inc; exception when others then v_ok := sqlerrm like '%never deleted%'; end;
  perform set_config('request.jwt.claims', '', true);
  if not v_ok then raise exception 'FAIL discipline record deleted (still there: %)', exists (select 1 from public.discipline_incident where id = v_inc); end if;

  -- 3. a school student's home pass waits for a parent's OK
  -- at a college or university the student's own home pass needs no parent
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu_uid, 'role', 'authenticated')::text, true);
  v_pass := public.ask_hostel_pass(v_stu, 'home', 'QA college home', now() + interval '20 days', now() + interval '21 days');
  perform set_config('request.jwt.claims', '', true);
  if (select needs_parent from ops.hostel_pass where id = v_pass) then raise exception 'FAIL higher-ed pass needs a parent'; end if;
  -- (the only demo hostels are on college or university campuses: treat this campus as a school for the test)
  update public.school set university_id = null where id = v_school;
  if public.is_higher_ed(v_school) then raise exception 'FAIL setup: campus still higher-ed'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu_uid, 'role', 'authenticated')::text, true);
  v_pass := public.ask_hostel_pass(v_stu, 'home', 'QA visit home', now() + interval '2 days', now() + interval '4 days');
  perform set_config('request.jwt.claims', '', true);
  if not (select needs_parent from ops.hostel_pass where id = v_pass) then raise exception 'FAIL student home pass does not need a parent'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_warden, 'role', 'authenticated')::text, true);
  v_ok := false;
  begin perform public.hostel_pass_step(v_pass, 'approve'); exception when others then v_ok := sqlerrm like '%parent%'; end;
  if not v_ok then raise exception 'FAIL warden approved without the parent'; end if;
  v_ok := false;
  begin perform public.hostel_pass_step(v_pass, 'parent_ok'); exception when others then v_ok := sqlerrm like '%Only a parent%'; end;
  if not v_ok then raise exception 'FAIL warden gave the parent OK'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_par_uid, 'role', 'authenticated')::text, true);
  perform public.hostel_pass_step(v_pass, 'parent_ok');
  perform set_config('request.jwt.claims', json_build_object('sub', v_warden, 'role', 'authenticated')::text, true);
  perform public.hostel_pass_step(v_pass, 'approve');
  if (select status from ops.hostel_pass where id = v_pass) <> 'approved' then raise exception 'FAIL not approved after the parent OK'; end if;
  -- a parent asking is the OK
  perform set_config('request.jwt.claims', json_build_object('sub', v_par_uid, 'role', 'authenticated')::text, true);
  v_pass := public.ask_hostel_pass(v_stu, 'home', 'QA parent asks', now() + interval '10 days', now() + interval '12 days');
  if (select needs_parent from ops.hostel_pass where id = v_pass) then raise exception 'FAIL parent pass needs a parent'; end if;
  perform set_config('request.jwt.claims', '', true);

  -- 4. overdue alert once
  update ops.hostel_pass set status = 'out', left_at = now() - interval '2 days', out_at = now() - interval '2 days', back_by = now() - interval '3 hours' where id = v_pass;
  if public.ops_hostel_overdue_alerts() < 1 then raise exception 'FAIL overdue pass not reported'; end if;
  if exists (select 1 from ops.hostel_pass where id = v_pass and overdue_told_at is null) then raise exception 'FAIL overdue not stamped'; end if;
  if (select count(*) from cron.job where jobname = 'ops-hostel-overdue') <> 1 then raise exception 'FAIL cron job missing'; end if;

  -- 5. mess: an approved pass never stepped "left" counts as away once it is over
  if position('coalesce(hp.left_at, hp.out_at)' in pg_get_functiondef('public.mess_close_month'::regproc)) = 0 then raise exception 'FAIL mess rebate rule not in place'; end if;
  raise notice 'test-0650 OK';
end $$;
