-- Self-test for 1111 (a notice to one student). Rolled back. Run in one school and one college where the test data has them.
begin;
create function pg_temp.act(u uuid) returns void language plpgsql as $f$ begin
  perform set_config('app.m_staff', '', true); perform set_config('app.m_mem', '', true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal2', 'session_id', gen_random_uuid())::text, true); end $f$;
do $$
declare v_he boolean; t record; o record; v_id bigint; v_sid bigint; v_stu uuid; v_par uuid; v_other bigint; v_teacher uuid; v_school bigint; v_me bigint; j jsonb; tried int; runs int := 0; v_public int; n record;
begin
  foreach v_he in array array[false, true] loop
    v_teacher := null;
    for t in select distinct m.user_id, s.school_id, s.id from public.person_membership m join public.staff s on s.id = m.staff_id join public.teacher_allotment ta on ta.staff_id = s.id
              where m.user_id is not null and public.is_higher_ed(s.school_id) = v_he limit 60 loop
      perform pg_temp.act(t.user_id);
      if public.current_school_id() is distinct from t.school_id or app.my_staff_id() is distinct from t.id or coalesce(app.is_admin_scope(), false) or coalesce(app.is_head(), false) then continue; end if;
      -- a student of theirs who can sign in
      select x.sid, x.user_id into v_sid, v_stu from (select m.student_id sid, m.user_id from public.person_membership m where m.user_id is not null and m.role = 'student' and m.school_id = t.school_id and m.student_id in (select app._pn_students())
        order by exists (select 1 from public.guardian_student g join public.person_membership gm on gm.guardian_id = g.guardian_id and gm.user_id is not null where g.student_id = m.student_id) desc limit 1) x;
      if v_sid is null then continue; end if;
      v_teacher := t.user_id; v_school := t.school_id; v_me := t.id; exit;
    end loop;
    if v_teacher is null then raise notice 'no % teacher to test with', case when v_he then 'college' else 'school' end; continue; end if;
    runs := runs + 1;
    select count(*) into v_public from comms.announcement;
    select s.id into v_other from public.student s where s.school_id = v_school and s.status = 'active' and s.id not in (select app._pn_students()) limit 1;
    if v_other is not null then
      begin perform public.private_notice_send(v_other, 'a', 'b'); raise exception 'FAIL: wrote to a student they do not teach'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
    end if;
    begin perform public.private_notice_send(v_sid, ' ', 'b'); raise exception 'FAIL: no title'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
    update public.school set notify_guardians = true where id = v_school;
    v_id := public.private_notice_send(v_sid, 'Self-test title', 'Self-test secret words', false);
    if exists (select 1 from comms.notification x where x.event_key = 'private_notice' and (x.title || x.body) like '%secret words%') then raise exception 'FAIL: the message carries the notice'; end if;
    if exists (select 1 from audit.audit_log a where a.entity = 'Private notice' and a.label ~ 'secret|Self-test') then raise exception 'FAIL: the audit carries the notice'; end if;
    if (select count(*) from comms.announcement) <> v_public then raise exception 'FAIL: it became a public notice'; end if;
    if not public.private_notices() @> jsonb_build_array(jsonb_build_object('id', v_id, 'as', 'sender')) then raise exception 'FAIL: the sender does not see it'; end if;
    -- the student
    perform pg_temp.act(v_stu);
    if not public.private_notices() @> jsonb_build_array(jsonb_build_object('id', v_id, 'as', 'student', 'read', false)) then raise exception 'FAIL: the student does not see it: %', public.private_notices(); end if;
    perform public.private_notice_seen(v_id);
    begin perform public.private_notice_send(v_sid, 'a', 'b'); raise exception 'FAIL: a student sent one'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
    begin perform public.private_notice_take_back(v_id); raise exception 'FAIL: a student took it back'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
    -- a parent: not included now
    select gm.user_id into v_par from public.guardian_student g join public.person_membership gm on gm.guardian_id = g.guardian_id and gm.role = 'guardian' and gm.user_id is not null and gm.school_id = v_school where g.student_id = v_sid limit 1;
    if v_par is not null then perform pg_temp.act(v_par);
      if public.current_school_id() = v_school and app.my_staff_id() is null and public.private_notices() @> jsonb_build_array(jsonb_build_object('id', v_id)) then raise exception 'FAIL: a parent reads one that is only for the student'; end if;
    end if;
    -- everyone else of the same institution and of others: nobody but the head
    tried := 0;
    for o in (select m.user_id, m.role from public.person_membership m where m.user_id is not null and m.school_id = v_school and m.user_id not in (v_teacher, v_stu) order by m.role, m.id limit 60)
       union all (select m.user_id, m.role from public.person_membership m where m.user_id is not null and m.school_id <> v_school order by m.id limit 20) loop
      perform pg_temp.act(o.user_id);
      if public.current_school_id() = v_school and (coalesce(app.is_head(), false) or app.my_staff_id() is not distinct from v_me) then continue; end if;
      if public.private_notices() @> jsonb_build_array(jsonb_build_object('id', v_id)) then raise exception 'FAIL: % reads it', o.role; end if;
      begin perform public.private_notice_take_back(v_id); raise exception 'FAIL: % took it back', o.role; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
      tried := tried + 1;
    end loop;
    if tried < 3 then raise exception 'FAIL: only % others tried', tried; end if;
    -- with the parents, then taken back
    perform pg_temp.act(v_teacher);
    if not public.private_notices() @> jsonb_build_array(jsonb_build_object('id', v_id)) or (select x ->> 'student_read' from jsonb_array_elements(public.private_notices()) x where (x ->> 'id')::bigint = v_id) is null then raise exception 'FAIL: read mark'; end if;
    v_id := public.private_notice_send(v_sid, 'Second', 'For the parents too', true);
    if v_par is not null then perform pg_temp.act(v_par);
      if public.current_school_id() = v_school and app.my_staff_id() is null and app.me_student() is null and exists (select 1 from app.my_owned_students() x where x = v_sid) and not public.private_notices() @> jsonb_build_array(jsonb_build_object('id', v_id, 'as', 'guardian')) then raise exception 'FAIL: the parent does not see it'; end if;
      perform pg_temp.act(v_teacher);
    end if;
    perform public.private_notice_take_back(v_id);
    perform pg_temp.act(v_stu);
    if public.private_notices() @> jsonb_build_array(jsonb_build_object('id', v_id)) then raise exception 'FAIL: still there after it was taken back'; end if;
    raise notice '%: % others refused, parent %', case when v_he then 'college' else 'school' end, tried, v_par is not null;
  end loop;
  if runs = 0 then raise exception 'SKIP: no teacher with a student to test with'; end if;
  if has_table_privilege('authenticated', 'comms.private_notice', 'select') or has_function_privilege('anon', 'public.private_notices()', 'execute') then raise exception 'FAIL: rights'; end if;
  raise notice 'test-1111 OK';
end $$;
rollback;
