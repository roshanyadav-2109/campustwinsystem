-- Self-test for 0710 (mark the rest present, decide several approvals at once).
-- Rolled-back dry run on the HR demo organisation only; raises on failure.
do $$
declare v_org uuid := '4cb5b2e4-deea-4063-80a2-fc9fe8baa6d6';
        v_head uuid; v_head_emp bigint; v_mgr uuid; v_mgr_emp bigint; v_teacher uuid;
        v_day date := date '2026-11-30'; v_off date := date '2026-11-29';
        v_absent bigint; n int; n2 int; ok boolean; r jsonb;
        v_mine bigint; v_notmine bigint; v_other bigint;
begin
  select g.user_id into v_head from hr.role_grant g where g.org_id = v_org and g.role = 'hr_head' limit 1;
  select id into v_head_emp from hr.employee where org_id = v_org and user_id = v_head;
  select id, user_id into v_mgr_emp, v_mgr from hr.employee where org_id = v_org and code = 'E008';
  select user_id into v_teacher from hr.employee where org_id = v_org and code = 'E010';
  if v_head is null or v_mgr is null or v_teacher is null then raise exception 'FAIL setup'; end if;

  -- ---------------------------------------------------------------- mark_rest_present
  delete from hr.attendance where org_id = v_org and day in (v_day, v_off);
  select id into v_absent from hr.employee where org_id = v_org and status <> 'left' and id is distinct from v_head_emp order by id limit 1;
  insert into hr.attendance (org_id, employee_id, day, status, source) values (v_org, v_absent, v_day, 'absent', 'manual');

  perform set_config('request.jwt.claims', json_build_object('sub', v_head, 'role', 'authenticated')::text, true);
  n := hr.mark_rest_present(v_org, v_day);
  if n < 1 then raise exception 'FAIL nobody marked (%)', n; end if;
  if (select status from hr.attendance where employee_id = v_absent and day = v_day) <> 'absent' then raise exception 'FAIL overwrote an existing mark'; end if;
  if v_head_emp is not null and exists (select 1 from hr.attendance where employee_id = v_head_emp and day = v_day) then raise exception 'FAIL marked the HR person themself'; end if;
  if exists (select 1 from hr.attendance a join hr.day_plan(v_org, v_day, v_day, null) p on p.employee_id = a.employee_id
             where a.org_id = v_org and a.day = v_day and a.source = 'manual' and a.status = 'present' and p.plan <> 'work') then
    raise exception 'FAIL marked someone on a holiday or week-off'; end if;
  if exists (select 1 from hr.attendance a join hr.leave_request l on l.employee_id = a.employee_id and l.status = 'approved' and v_day between l.from_date and l.to_date
             where a.org_id = v_org and a.day = v_day and a.status = 'present') then raise exception 'FAIL marked someone on leave'; end if;
  n2 := hr.mark_rest_present(v_org, v_day);
  if n2 <> 0 then raise exception 'FAIL second run marked % more', n2; end if;
  -- a week-off day: nobody whose plan is a week-off gets marked
  perform hr.mark_rest_present(v_org, v_off);
  if exists (select 1 from hr.attendance a join hr.day_plan(v_org, v_off, v_off, null) p on p.employee_id = a.employee_id
             where a.org_id = v_org and a.day = v_off and p.plan <> 'work') then raise exception 'FAIL marked on a week-off'; end if;
  begin perform hr.mark_rest_present(v_org, hr.today() + 1); ok := false; exception when others then ok := true; end;
  if not ok then raise exception 'FAIL future day accepted'; end if;

  -- not HR: refused
  perform set_config('request.jwt.claims', json_build_object('sub', v_teacher, 'role', 'authenticated')::text, true);
  begin perform hr.mark_rest_present(v_org, v_day); ok := false; exception when others then ok := true; end;
  if not ok then raise exception 'FAIL employee could mark the rest present'; end if;
  -- another organisation: refused
  perform set_config('request.jwt.claims', json_build_object('sub', v_head, 'role', 'authenticated')::text, true);
  begin perform hr.mark_rest_present(gen_random_uuid(), v_day); ok := false; exception when others then ok := true; end;
  if not ok then raise exception 'FAIL another organisation accepted'; end if;

  -- ---------------------------------------------------------------- decide_many
  select l.id into v_mine from hr.leave_request l join hr.employee e on e.id = l.employee_id
   where l.org_id = v_org and l.status = 'pending' and e.manager_id = v_mgr_emp order by l.id limit 1;
  select l.id into v_notmine from hr.leave_request l join hr.employee e on e.id = l.employee_id
   where l.org_id = v_org and l.status = 'pending' and e.manager_id is distinct from v_mgr_emp and e.id <> v_mgr_emp order by l.id limit 1;
  select id into v_other from hr.leave_request where org_id <> v_org and status = 'pending' order by id limit 1;
  if v_mine is null or v_notmine is null then raise exception 'FAIL setup: demo has no pending leave to decide'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_mgr, 'role', 'authenticated')::text, true);
  r := hr.decide_many(jsonb_build_array(
         jsonb_build_object('kind', 'leave', 'id', v_mine),
         jsonb_build_object('kind', 'leave', 'id', v_notmine),
         jsonb_build_object('kind', 'leave', 'id', coalesce(v_other, -1)),
         jsonb_build_object('kind', 'nonsense', 'id', v_mine)), true, 'QA bulk');
  if (r ->> 'done')::int <> 1 or jsonb_array_length(r -> 'failed') <> 3 then raise exception 'FAIL mixed batch: %', r; end if;
  if (select status from hr.leave_request where id = v_mine) <> 'approved' then raise exception 'FAIL own team leave not approved'; end if;
  if (select status from hr.leave_request where id = v_notmine) <> 'pending' then raise exception 'FAIL decided outside the team'; end if;
  if v_other is not null and (select status from hr.leave_request where id = v_other) <> 'pending' then raise exception 'FAIL decided another organisation'; end if;

  -- an employee cannot decide anything
  perform set_config('request.jwt.claims', json_build_object('sub', v_teacher, 'role', 'authenticated')::text, true);
  r := hr.decide_many(jsonb_build_array(jsonb_build_object('kind', 'leave', 'id', v_notmine)), false, null);
  if (r ->> 'done')::int <> 0 then raise exception 'FAIL employee decided a request'; end if;
  -- limits
  begin perform hr.decide_many('[]'::jsonb, true, null); ok := false; exception when others then ok := true; end;
  if not ok then raise exception 'FAIL empty batch accepted'; end if;
  begin perform hr.decide_many((select jsonb_agg(jsonb_build_object('kind', 'leave', 'id', g)) from generate_series(1, 101) g), true, null); ok := false; exception when others then ok := true; end;
  if not ok then raise exception 'FAIL batch over 100 accepted'; end if;
  perform set_config('request.jwt.claims', '', true);
  begin perform hr.decide_many(jsonb_build_array(jsonb_build_object('kind', 'leave', 'id', v_notmine)), true, null); ok := false; exception when others then ok := true; end;
  if not ok then raise exception 'FAIL signed-out call accepted'; end if;

  -- grants
  if has_function_privilege('anon', 'hr.decide_many(jsonb, boolean, text)', 'execute') or has_function_privilege('anon', 'hr.mark_rest_present(uuid, date)', 'execute') then
    raise exception 'FAIL anon can run the new functions'; end if;
  raise notice 'test-0710 passed: % marked present', n;
end $$;
