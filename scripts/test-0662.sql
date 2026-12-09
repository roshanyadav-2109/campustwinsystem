-- Self-test for 0662 (rehire, gratuity 4y240d and forfeiture, death nominees, separation loose ends, leave after the
-- last working day). Rolled-back dry run on the HR demo organisation as its HR Head; raises on failure.
-- the product's days are India days (Asia/Kolkata); between 18:30 and 24:00 UTC current_date would be the day before
set local timezone = 'Asia/Kolkata';
do $$
declare v_org uuid := '4cb5b2e4-deea-4063-80a2-fc9fe8baa6d6'; v_head uuid; v_head_emp bigint; e hr.employee; v_op bigint; v_ap bigint; v_app bigint;
        v_off bigint; v_new bigint; g jsonb; v_t date := hr.today(); v_sep bigint; v_lt bigint; v_lr bigint; v_st text; v_e2 hr.employee; ok boolean;
begin
  select g2.user_id into v_head from hr.role_grant g2 where g2.org_id = v_org and g2.role = 'hr_head' limit 1;
  if v_head is null then raise exception 'FAIL setup: no HR Head'; end if;
  select id into v_head_emp from hr.employee where org_id = v_org and user_id = v_head;
  select * into e from hr.employee where org_id = v_org and status = 'active' and email is not null and id is distinct from v_head_emp
     and id not in (select coalesce(manager_id, 0) from hr.employee) order by id limit 1;
  select * into v_e2 from hr.employee where org_id = v_org and status = 'active' and id <> e.id and id is distinct from v_head_emp
     and date_of_joining is not null and id not in (select coalesce(manager_id, 0) from hr.employee) order by id desc limit 1;
  perform set_config('request.jwt.claims', json_build_object('sub', v_head, 'role', 'authenticated')::text, true);

  -- 1. "left" cannot be typed into the service book
  begin perform hr.add_service_event(e.id, 'left', v_t); ok := false; exception when others then ok := sqlerrm like '%Separations%'; end;
  if not ok then raise exception 'FAIL left accepted in the service book'; end if;

  -- 2. rehire: the person leaves, applies again, is hired again as a new record pointing to the old one
  update hr.employee set status = 'left', date_of_leaving = v_t - 40 where id = e.id;
  insert into hr.opening (org_id, title, status) values (v_org, 'QA rehire post', 'open') returning id into v_op;
  insert into hr.applicant (org_id, full_name, email, consent_at, consent_text) values (v_org, e.full_name, e.email, now(), 'QA') returning id into v_ap;
  insert into hr.application (org_id, opening_id, applicant_id, stage) values (v_org, v_op, v_ap, 'offered') returning id into v_app;
  insert into hr.offer (org_id, application_id, number, joining_on, body, issued_on, status) values (v_org, v_app, 'QA/RH/1', v_t, 'QA', v_t, 'accepted') returning id into v_off;
  v_new := hr.hire_candidate(v_off, 'QA-RH-' || e.id, null, null);
  if v_new = e.id or (select previous_employee_id from hr.employee where id = v_new) <> e.id then raise exception 'FAIL rehire did not create a linked record'; end if;
  if not exists (select 1 from hr.service_event where employee_id = v_new and title = 'Rejoined') then raise exception 'FAIL no Rejoined entry'; end if;
  -- hiring someone still employed is still refused
  begin
    insert into hr.applicant (org_id, full_name, email, consent_at, consent_text) values (v_org, v_e2.full_name, v_e2.email, now(), 'QA') returning id into v_ap;
    insert into hr.application (org_id, opening_id, applicant_id, stage) values (v_org, v_op, v_ap, 'offered') returning id into v_app;
    insert into hr.offer (org_id, application_id, number, joining_on, body, issued_on, status) values (v_org, v_app, 'QA/RH/2', v_t, 'QA', v_t, 'accepted') returning id into v_off;
    perform hr.hire_candidate(v_off, 'QA-RH2', null, null); ok := false;
  exception when others then ok := sqlerrm like '%already exists%'; end;
  if v_e2.email is not null and not ok then raise exception 'FAIL an employed person was hired twice'; end if;
  -- continuity: gratuity counts from the first joining
  perform hr.set_service_continuity(v_new, true, 'QA break condoned');
  if (select service_from from hr.employee where id = v_new) is distinct from e.date_of_joining then raise exception 'FAIL continuity not set'; end if;

  -- 3. gratuity: 4 years 250 days counts, 4 years 200 days does not
  perform set_config('request.jwt.claims', '', true);
  update hr.employee set date_of_joining = (v_t - interval '4 years' - interval '250 days')::date, gratuity_applicable = true, service_from = null where id = v_e2.id;
  g := hr.gratuity_amount(v_org, v_e2.id, v_t, 30000);
  if not (g ->> 'eligible')::boolean then raise exception 'FAIL 4y250d not eligible %', g; end if;
  update hr.employee set date_of_joining = (v_t - interval '4 years' - interval '200 days')::date where id = v_e2.id;
  g := hr.gratuity_amount(v_org, v_e2.id, v_t, 30000);
  if (g ->> 'eligible')::boolean then raise exception 'FAIL 4y200d eligible %', g; end if;

  -- 4. forfeiture only on a termination, by the HR Head, with an order
  perform set_config('request.jwt.claims', json_build_object('sub', v_head, 'role', 'authenticated')::text, true);
  select id into v_lt from hr.leave_type where org_id = v_org and active and is_paid and not half_day_allowed is null and code in ('CL', 'EL', 'SL') order by code limit 1;
  insert into hr.leave_request (org_id, employee_id, leave_type_id, from_date, to_date, reason)
  select v_org, v_e2.id, v_lt, d, d, 'QA after leaving' from generate_series(v_t + 15, v_t + 25, interval '1 day') g2(d)
   where extract(isodow from d) between 1 and 5
     -- a working day for this employee (not a holiday of the org's calendar, e.g. 25 Dec): the test must not depend on the date it runs
     and (select coalesce(sum(s.fraction), 0) from hr.leave_span_x(v_org, v_e2.id, false, d::date, d::date, false, array['pending', 'approved'], null) s) > 0
   order by d limit 1 returning id into v_lr;
  if v_lr is null then raise exception 'FAIL setup: no leave request'; end if;
  v_sep := hr.start_separation(v_e2.id, 'termination', v_t, v_t + 5, 'QA misconduct', null, null);
  select status into v_st from hr.leave_request where id = v_lr;
  if v_lr is not null and v_st <> 'cancelled' then raise exception 'FAIL leave after the last day kept (%)', v_st; end if;
  begin
    insert into hr.leave_request (org_id, employee_id, leave_type_id, from_date, to_date, reason) values (v_org, v_e2.id, v_lt, v_t + 6, v_t + 6, 'QA'); ok := false;
  exception when others then ok := sqlerrm like '%last working day%'; end;
  if not ok then raise exception 'FAIL leave beyond the last day accepted'; end if;
  perform hr.set_gratuity_forfeit(v_sep, true, 'QA/ORDER/1');
  if not (select gratuity_forfeit from hr.separation where id = v_sep) then raise exception 'FAIL forfeit not recorded'; end if;
  begin perform hr.set_gratuity_forfeit(v_sep, true, null); ok := false; exception when others then ok := true; end;
  if not ok then raise exception 'FAIL forfeit without an order'; end if;

  perform set_config('request.jwt.claims', '', true);
  if (select sandwich_rule from hr.leave_type where org_id = v_org and code = 'ML') is false then raise exception 'FAIL maternity leave still in working days'; end if;
  raise notice 'test-0662 OK';
end $$;
