-- Self-test for 0573 (CampusTwin students -> Placement). Rolled back; raises on failure. Runs without a signed-in person,
-- exactly like the pg_cron dispatcher.
do $$
declare v_acc uuid; v_plc uuid; v_n int; v_n2 int; v_stu bigint; v_sem bigint; v_other bigint; v_r jsonb; v_eligible int;
begin
  select o.account_id into v_acc from public.school s join core.organisation o on o.id = s.org_id where s.id = 14;
  select org_id into v_plc from plc.demo_site limit 1;
  if core.account_of_org(v_plc) <> v_acc then raise exception 'SETUP: run scripts/demo-link-combo.mjs first'; end if;
  perform set_config('request.jwt.claims', '', true);
  delete from core.link_setting where account_id = v_acc and link_key = 'campustwin_placement_students';
  delete from plc.student where org_id = v_plc and source_product = 'campustwin';
  select x into v_stu from public.link_placement_eligible(15, '{}'::jsonb) x order by x limit 1;
  select count(*) into v_eligible from core.account_schools(v_acc) s cross join lateral public.link_placement_eligible(s, '{}'::jsonb) x;
  if v_stu is null or v_eligible = 0 then raise exception 'SETUP: no final-year student at Westbridge'; end if;

  -- off: nothing flows, CampusTwin works alone
  if core.link_placement_send(v_acc) <> 0 then raise exception 'FAIL: sent while off'; end if;
  update public.student set phone = phone where id = v_stu;
  if exists (select 1 from core.link_event where account_id = v_acc and kind = 'students.changed' and created_at = now()) then raise exception 'FAIL: event while off'; end if;

  -- on: backfill flows once (sent twice, dispatched twice)
  insert into core.link_setting (account_id, link_key, enabled) values (v_acc, 'campustwin_placement_students', true);
  if core.link_placement_send(v_acc) < 1 then raise exception 'FAIL: nothing sent'; end if;
  perform core.link_dispatch(200);
  perform core.link_placement_send(v_acc);
  perform core.link_dispatch(200);
  select count(*) into v_n from plc.student where org_id = v_plc and source_product = 'campustwin';
  if v_n <> v_eligible then raise exception 'FAIL: % placement students for % eligible', v_n, v_eligible; end if;
  if (select count(*) from (select source_ref from plc.student where org_id = v_plc and source_product = 'campustwin' group by 1 having count(*) > 1) z) > 0 then
    raise exception 'FAIL: duplicates';
  end if;
  if coalesce(current_setting('request.jwt.claims', true), '') <> '' then raise exception 'FAIL: handler left claims set'; end if;
  if (select verified_via from plc.student where org_id = v_plc and source_ref = v_stu::text) <> 'institution_record' then raise exception 'FAIL: not marked as institution record'; end if;

  -- result publish: CGPA, backlogs and terms follow
  select id into v_sem from public.semester where school_id = 15 order by id limit 1;
  delete from exam.semester_result where semester_id = v_sem and student_id = v_stu;
  insert into exam.semester_result (school_id, semester_id, student_id, semester_no, credits_registered, credits_earned, sgpa, cgpa, backlogs, published_at)
  values (15, v_sem, v_stu, 1, 22, 20, 8.4, 8.25, 1, now());
  perform core.link_dispatch(200);
  select to_jsonb(s) into v_r from plc.student s where org_id = v_plc and source_ref = v_stu::text;
  if (v_r ->> 'cgpa')::numeric <> 8.25 or (v_r ->> 'active_backlogs')::int <> 1 then raise exception 'FAIL: results did not follow: %', v_r; end if;
  if not exists (select 1 from plc.academic_term t where t.student_id = (v_r ->> 'id')::bigint and t.term = 1 and t.sgpa = 8.4 and t.backlogs = 1) then
    raise exception 'FAIL: term not stored';
  end if;
  -- withheld results do not flow
  update exam.semester_result set withheld_reason = 'QA', cgpa = 9.9 where semester_id = v_sem and student_id = v_stu;
  perform core.link_dispatch(200);
  if (select cgpa from plc.student where org_id = v_plc and source_ref = v_stu::text) = 9.9 then raise exception 'FAIL: withheld result flowed'; end if;

  -- status: left -> opted out; a placed student keeps "placed"
  update public.student set status = 'transferred' where id = v_stu;
  perform core.link_dispatch(200);
  if (select status from plc.student where org_id = v_plc and source_ref = v_stu::text) <> 'opted_out' then raise exception 'FAIL: left not applied'; end if;
  select x into v_other from public.link_placement_eligible(15, '{}'::jsonb) x where x <> v_stu order by x limit 1;
  update plc.student set status = 'placed' where org_id = v_plc and source_ref = v_other::text;
  update public.student set status = 'alumni' where id = v_other;
  perform core.link_dispatch(200);
  if (select status from plc.student where org_id = v_plc and source_ref = v_other::text) <> 'placed' then raise exception 'FAIL: placed overwritten'; end if;

  -- settings: one programme only
  update core.link_setting set settings = jsonb_build_object('years', 'final', 'programmes', jsonb_build_array(-1)) where account_id = v_acc and link_key = 'campustwin_placement_students';
  select count(*) into v_n from plc.student where org_id = v_plc;
  perform core.link_placement_send(v_acc); perform core.link_dispatch(200);
  if (select count(*) from plc.student where org_id = v_plc) <> v_n then raise exception 'FAIL: programme filter ignored'; end if;

  -- isolation: another institution's students never reach this Placement org
  update public.student set phone = phone where school_id = 1 and id = (select min(id) from public.student where school_id = 1);
  if exists (select 1 from core.link_event e where e.school_id = 1 and e.kind = 'students.changed' and e.created_at = now()) then raise exception 'FAIL: foreign school emitted'; end if;

  -- roles: the read functions are not open to signed-in people
  if has_function_privilege('authenticated', 'public.link_placement_rows(bigint, bigint[], jsonb)', 'execute')
     or has_function_privilege('authenticated', 'plc.link_take_students(uuid, jsonb)', 'execute') then raise exception 'FAIL: internal functions exposed'; end if;

  -- off: status changes stop flowing
  update core.link_setting set enabled = false, settings = '{}' where account_id = v_acc and link_key = 'campustwin_placement_students';
  update public.student set status = 'active' where id = v_stu;
  perform core.link_dispatch(200);
  if (select status from plc.student where org_id = v_plc and source_ref = v_stu::text) <> 'opted_out' then raise exception 'FAIL: flowed while off'; end if;
  raise notice 'test-0573 OK';
end $$;
