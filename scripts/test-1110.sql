-- Self-test for 1110 (no dues at any time). Rolled back.
begin;
create function pg_temp.act(u uuid) returns void language plpgsql as $f$ begin
  perform set_config('app.m_staff', '', true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal2', 'session_id', gen_random_uuid())::text, true); end $f$;
-- the shared functions answer exactly as before while there is no request (old text kept beside the new)
create temp table before_rows as select s.id as school, h.home, app._clr_rows(array[s.id], array['none','library','hostel','mess','transport','fees','exams','placement'], h.home) as j
  from public.school s cross join (values ('campustwin'), ('ops'), ('finance'), ('placement')) h(home) where public.is_higher_ed(s.id);
do $$
declare bad int; begin
  select count(*) into bad from before_rows b
   where b.j -> 'rows' is distinct from coalesce((select jsonb_agg(jsonb_build_object(
          'id', i.id, 'run_id', i.run_id, 'school_id', i.school_id, 'student_id', s.id, 'name', s.full_name,
          'admission_no', coalesce(s.university_reg_no, s.admission_no), 'dept', d.name, 'source', d.source,
          'status', i.status, 'amount', coalesce(i.amount, i.auto_amount), 'note', coalesce(i.note, i.auto_note),
          'auto_amount', i.auto_amount, 'auto_note', i.auto_note, 'manual', i.decided_at is not null, 'by', i.decided_in, 'at', i.decided_at) order by s.full_name, d.sort)
        from acad.clearance_item i join acad.clearance_run r on r.id = i.run_id and r.status = 'open' join acad.clearance_dept d on d.id = i.dept_id and d.active join public.student s on s.id = i.student_id
       where i.school_id = b.school and app._clr_home(d.source, d.school_id) = b.home), '[]'::jsonb)
      or jsonb_array_length(b.j -> 'runs') <> (select count(*) from acad.clearance_run r where r.school_id = b.school and r.status = 'open');
  if bad > 0 and not exists (select 1 from acad.no_dues_request) then raise exception 'FAIL: the products list changed without a request'; end if;
end $$;
do $$
declare u record; v_adm uuid; v_stu uuid; v_school bigint; v_sid bigint; v_run bigint; v_item bigint; j jsonb; c record; o uuid; tried int := 0; ids bigint[]; v_batch_before int; n int;
begin
  for u in select distinct m.user_id, s.school_id from public.person_membership m join public.staff s on s.id = m.staff_id where m.user_id is not null and public.is_higher_ed(s.school_id) loop
    perform pg_temp.act(u.user_id);
    if public.current_school_id() is distinct from u.school_id or not coalesce(app.grad_admin(), false) or not coalesce(app.not_device(), false) then continue; end if;
    for o in select p.id from public.profile p join public.student s on s.id = p.student_id where s.school_id = u.school_id and p.role = 'student' limit 20 loop
      perform pg_temp.act(o);
      if app.me_student() is not null and public.current_school_id() = u.school_id and not exists (select 1 from acad.no_dues_request r where r.student_id = app.me_student()) then v_stu := o; v_sid := app.me_student(); exit; end if;
    end loop;
    if v_stu is not null then v_adm := u.user_id; v_school := u.school_id; exit; end if;
  end loop;
  if v_stu is null then raise exception 'SKIP: no college student to test with'; end if;
  perform pg_temp.act(v_adm); perform app.seed_clearance_depts(v_school);
  -- one department marked by hand and one that follows the data
  insert into acad.clearance_dept (school_id, code, name, source, active) values (v_school, 'selftest', 'Self-test desk', 'none', true);
  update acad.clearance_dept set active = false where school_id = v_school and code <> 'selftest' and source not in ('exams', 'library');
  delete from ops.library_issue where student_id = v_sid;
  update acad.clearance_dept set active = false where school_id = v_school and source = 'exams' and exists (select 1 from app._clearance_dues(array[v_sid]) d where d.source = 'exams');

  begin v_run := public.no_dues_ask('leaving'); raise exception 'FAIL: staff asked'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform pg_temp.act(v_stu);
  begin v_run := public.no_dues_ask('nonsense'); raise exception 'FAIL: wrong purpose'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  v_run := public.no_dues_ask('transfer', 'Moving city');
  begin perform public.no_dues_ask('leaving'); raise exception 'FAIL: two open'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  j := public.my_no_dues() -> 0;
  if j ->> 'state' <> 'open' or not exists (select 1 from jsonb_array_elements(j -> 'items') x where x ->> 'dept' = 'Self-test desk' and x ->> 'status' = 'pending') then raise exception 'FAIL: request %', j; end if;
  select i.id into v_item from acad.no_dues_item i join acad.clearance_dept d on d.id = i.dept_id where i.request_id = v_run and d.code = 'selftest';
  begin perform public.no_dues_mark(array[v_item], 'clear'); raise exception 'FAIL: a student cleared themself'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  if public.no_dues_check(v_run) then raise exception 'FAIL: finished early'; end if;
  begin perform public.no_dues_requests(); raise exception 'FAIL: a student read the list'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;

  -- outsiders
  for o in (select m.user_id from public.person_membership m join public.staff s on s.id = m.staff_id where m.user_id is not null and s.school_id <> v_school limit 3)
    union all (select p.id from public.profile p where p.role = 'student' and p.student_id is distinct from v_sid limit 3) loop
    perform pg_temp.act(o);
    if public.current_school_id() = v_school and coalesce(app.grad_admin(), false) then continue; end if;
    begin perform public.no_dues_withdraw(v_run); raise exception 'FAIL: an outsider withdrew'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
    begin perform public.no_dues_check(v_run); raise exception 'FAIL: an outsider checked'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
    begin perform public.no_dues_mark(array[v_item], 'clear'); raise exception 'FAIL: an outsider marked'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
    if public.my_no_dues() @> jsonb_build_array(jsonb_build_object('id', v_run)) then raise exception 'FAIL: an outsider reads it'; end if;
    tried := tried + 1;
  end loop;
  if tried < 2 then raise exception 'FAIL: only % outsiders', tried; end if;

  perform pg_temp.act(v_adm);
  if not public.no_dues_requests() @> jsonb_build_array(jsonb_build_object('id', v_run, 'state', 'open')) then raise exception 'FAIL: the office does not see it'; end if;
  perform public.no_dues_mark(array[v_item], 'due', 250, 'Key not returned');
  if exists (select 1 from acad.no_dues_certificate where request_id = v_run) then raise exception 'FAIL: certificate with dues'; end if;
  if not exists (select 1 from comms.notification where student_id = v_sid and event_key = 'no_dues') then raise exception 'FAIL: student not told'; end if;
  -- the other products get one list of all requests, never one for each student
  if (select count(*) from jsonb_array_elements(app._clr_rows(array[v_school], array['library'], 'campustwin') -> 'runs') x where (x ->> 'id')::bigint < 0) <> 1 then raise exception 'FAIL: products list'; end if;
  if not exists (select 1 from jsonb_array_elements(app._clr_rows(array[v_school], array['library'], 'campustwin') -> 'rows') x where (x ->> 'run_id')::bigint = -v_school and (x ->> 'student_id')::bigint = v_sid) then raise exception 'FAIL: products rows'; end if;
  -- the path Operations, Finance and Placement use: a request row is below zero
  if not app._clr_items_ok(array[-v_item], array[v_school], array['none'], 'campustwin') or app._clr_items_ok(array[-v_item], array[-5::bigint], array['none'], 'campustwin')
     or app._clr_items_ok(array[-v_item], array[v_school], array['fees'], 'campustwin') or app._clr_items_ok(array[-999999999::bigint], array[v_school], array['none'], 'campustwin')
     or app._clr_items_ok(array[null::bigint], array[v_school], array['none'], 'campustwin') then raise exception 'FAIL: the row check'; end if;
  if app._clr_set(array[-v_item], 'clear', null, null, 'finance') <> 1 then raise exception 'FAIL: marking from a product, count'; end if;
  if (select decided_in from acad.no_dues_item where id = v_item) is distinct from 'finance' then raise exception 'FAIL: marking from a product'; end if;
  select * into c from acad.no_dues_certificate where request_id = v_run;
  if c.id is null or c.number !~ '^ND-\d{4}-\d{5}$' or (select status from acad.no_dues_request where id = v_run) <> 'closed' then raise exception 'FAIL: no certificate'; end if;
  begin perform public.no_dues_mark(array[v_item], 'due', 10); raise exception 'FAIL: marked after the certificate'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  if not (select valid from public.verify_no_dues(c.verify_token)) or exists (select 1 from public.verify_no_dues('x')) then raise exception 'FAIL: check'; end if;
  begin perform public.no_dues_cancel(c.id, ' '); raise exception 'FAIL: cancelled without a reason'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform pg_temp.act(v_stu);
  begin perform public.no_dues_cancel(c.id, 'Not allowed'); raise exception 'FAIL: a student cancelled'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  -- a second request may be made after the first, and withdrawn
  n := public.no_dues_ask('certificate'); perform public.no_dues_withdraw(n);
  if (select x ->> 'state' from jsonb_array_elements(public.my_no_dues()) x where (x ->> 'id')::bigint = n) <> 'withdrawn' then raise exception 'FAIL: withdraw'; end if;
  perform pg_temp.act(v_adm); perform public.no_dues_cancel(c.id, 'Issued in error');
  if (select valid from public.verify_no_dues(c.verify_token)) then raise exception 'FAIL: a cancelled certificate checks'; end if;
  if has_table_privilege('authenticated', 'acad.no_dues_certificate', 'insert') or has_function_privilege('anon', 'public.no_dues_ask(text,text)', 'execute') then raise exception 'FAIL: rights'; end if;
  if (select is_nullable from information_schema.columns where table_schema = 'acad' and table_name = 'clearance_run' and column_name = 'batch_id') <> 'NO' then raise exception 'FAIL: the batch clearance was loosened'; end if;
  raise notice 'test-1110 OK: % outsiders refused', tried;
end $$;
rollback;
