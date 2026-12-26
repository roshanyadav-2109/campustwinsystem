-- Self-test for 1086 (own instalment dates for one student). One rolled-back transaction on the sandbox.
begin;

create function pg_temp.as_user(u uuid) returns void language plpgsql security definer as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'email', (select email from auth.users where id = u),
    'aal', 'aal2', 'session_id', gen_random_uuid(), 'amr', json_build_array(json_build_object('method', 'totp')))::text, true);
  perform set_config('app.m_csi', '', true); perform set_config('app.m_mem', '', true);
end $$;
create function pg_temp.refused(p_sql text, p_like text, p_what text) returns void language plpgsql as $$
begin
  begin execute p_sql; exception when others then
    if sqlerrm like p_like then return; end if;
    raise exception 'FAIL %: refused with "%"', p_what, sqlerrm;
  end;
  raise exception 'FAIL %: was allowed', p_what;
end $$;
create function pg_temp.parts(a numeric, d date, b numeric, e date) returns text language sql as $$
  select jsonb_build_array(jsonb_build_object('date', d, 'amount', a), jsonb_build_object('date', e, 'amount', b))::text
$$;
grant execute on all functions in schema pg_temp to authenticated;

do $$
declare
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  office14 uuid := 'b2f123d7-cd73-4377-9578-c2148e35200b'; other uuid := '242db996-d55e-4f7e-be65-5ab0b3f9d80b';
  org14 uuid := '904816c0-1f29-406b-8643-3d6dec22bf3c'; org345 uuid := 'fd052208-b480-4728-841a-e209d52c08d7';
  st14 uuid; s14 bigint := 3736; v_year bigint; v_inv bigint; s1 bigint; j jsonb; v_head bigint; v_payer bigint; d1 bigint; v_orig date;
begin
  select m.user_id into st14 from public.person_membership m where m.school_id = 14 and m.student_id = s14 and m.role = 'student' limit 1;
  delete from fees.cash_day where school_id = 14 and staff_id = 317 and day = v_today;
  insert into fin.role_grant (org_id, user_id, role) values (org14, office14, 'accountant') on conflict do nothing;
  select academic_year_id into v_year from fees.fee_invoice where student_id = s14 limit 1;
  v_orig := v_today - 40;
  insert into fees.fee_invoice (school_id, student_id, academic_year_id, title, amount, due_date) values (14, s14, v_year, 'Self-test 1086', 9000, v_orig) returning id into v_inv;
  insert into fees.fee_late_rule (school_id, enabled, grace_days, kind, amount) values (14, true, 0, 'per_week', 50)
    on conflict (school_id) do update set enabled = true, grace_days = 0, kind = 'per_week', amount = 50, max_amount = null, applies_from = null;

  set local role authenticated;
  perform pg_temp.as_user(st14);
  perform pg_temp.refused(format('select fin.own_inst_set(%L, %L, %s, %L, %L, %L)', org14, 'ct', v_inv, pg_temp.parts(4000, v_today + 10, 5000, v_today + 40), 'reason', 'Officer'),
    'You cannot set instalment dates', 'the student setting own dates');
  perform pg_temp.refused(format('select fin.own_inst_search(%L, %L)', org14, 'aa'), 'You cannot set%', 'the student searching');
  perform pg_temp.as_user(other);
  perform pg_temp.refused(format('select fin.own_inst_set(%L, %L, %s, %L, %L, %L)', org14, 'ct', v_inv, pg_temp.parts(4000, v_today + 10, 5000, v_today + 40), 'reason', 'Officer'),
    'You cannot set instalment dates', 'another institution');
  perform pg_temp.refused(format('select fin.own_inst_set(%L, %L, %s, %L, %L, %L)', org345, 'ct', v_inv, pg_temp.parts(4000, v_today + 10, 5000, v_today + 40), 'reason', 'Officer'),
    'That due could not be found%', 'a due of another institution under my books');
  perform pg_temp.as_user(office14);
  perform pg_temp.refused(format('select fin.own_inst_set(%L, %L, %s, %L, %L, %L)', org14, 'ct', v_inv, pg_temp.parts(4000, v_today + 10, 4999.99, v_today + 40), 'reason', 'Officer'),
    'The parts add up to%', 'parts that do not add up');
  perform pg_temp.refused(format('select fin.own_inst_set(%L, %L, %s, %L, %L, %L)', org14, 'ct', v_inv, pg_temp.parts(4000, v_today - 1, 5000, v_today + 40), 'reason', 'Officer'),
    'Each date must be today%', 'a past date');
  perform pg_temp.refused(format('select fin.own_inst_set(%L, %L, %s, %L, %L, %L)', org14, 'ct', v_inv, pg_temp.parts(4000, v_today + 40, 5000, v_today + 40), 'reason', 'Officer'),
    'Each part needs a later date%', 'dates out of order');
  perform pg_temp.refused(format('select fin.own_inst_set(%L, %L, %s, %L, %L, %L)', org14, 'ct', v_inv, pg_temp.parts(4000, v_today + 10, 5000, v_today + 40), 'reason', ''),
    'Write who approved it', 'nobody approved');
  s1 := fin.own_inst_set(org14, 'ct', v_inv, pg_temp.parts(4000, v_today + 10, 5000, v_today + 40)::jsonb, 'Father lost his job', 'Finance officer');
  if fin.own_inst_set(org14, 'ct', v_inv, pg_temp.parts(4000, v_today + 10, 5000, v_today + 40)::jsonb, 'Father lost his job', 'Finance officer') <> s1 then
    raise exception 'FAIL double press made a second schedule'; end if;

  reset role;
  if (select due_date from fees.fee_invoice where id = v_inv) <> v_today + 10 then raise exception 'FAIL due date did not follow'; end if;
  if (select amount from fees.fee_invoice where id = v_inv) <> 9000 then raise exception 'FAIL amount changed'; end if;
  perform set_config('request.jwt.claims', '{}', true); perform set_config('app.m_csi', '', true);
  perform public.apply_late_fees(14);
  if exists (select 1 from fees.fee_invoice_line where invoice_id = v_inv and kind = 'late_fee') then raise exception 'FAIL late fee on the old date'; end if;
  if fees.bill_due_now('ct', v_inv, null) <> 4000 then raise exception 'FAIL reminder amount %', fees.bill_due_now('ct', v_inv, null); end if;
  if fees.bill_overdue('ct', v_inv, null, 9000, v_today + 11) <> 4000 or fees.bill_overdue('ct', v_inv, null, 9000, v_today + 41) <> 9000 then raise exception 'FAIL overdue sums'; end if;
  set local role authenticated;

  perform pg_temp.as_user(st14);
  j := public.my_fee_schedules(s14) -> v_inv::text;
  if jsonb_array_length(j) <> 2 or (j -> 0 ->> 'paid')::numeric <> 0 then raise exception 'FAIL student view %', j; end if;

  -- paying the first part (and a bit) moves the date on to the second
  perform pg_temp.as_user(office14);
  perform public.fee_pay_bills(s14, 4500, 'cash', v_today, null, null, jsonb_build_array(jsonb_build_object('invoice_id', v_inv, 'amount', 4500)));
  perform pg_temp.as_user(st14);
  j := public.my_fee_schedules(s14) -> v_inv::text;
  if (j -> 0 ->> 'paid')::numeric <> 4000 or (j -> 1 ->> 'paid')::numeric <> 500 then raise exception 'FAIL paid split %', j; end if;
  reset role;
  if (select due_date from fees.fee_invoice where id = v_inv) <> v_today + 40 then raise exception 'FAIL date did not move on'; end if;
  if fees.bill_due_now('ct', v_inv, null) <> 4500 then raise exception 'FAIL next part %', fees.bill_due_now('ct', v_inv, null); end if;
  -- a late fee already charged stays when a later pass would make it smaller
  insert into fees.fee_invoice_line (invoice_id, amount, kind, label, school_id) values (v_inv, 100, 'late_fee', 'Late fee', 14);
  update fees.fee_invoice set due_date = v_today - 1 where id = v_inv;
  perform set_config('request.jwt.claims', '{}', true); perform set_config('app.m_csi', '', true);
  perform public.apply_late_fees(14);
  if (select amount from fees.fee_invoice_line where invoice_id = v_inv and kind = 'late_fee') <> 100 then raise exception 'FAIL late fee reduced'; end if;
  set local role authenticated;
  perform pg_temp.as_user(office14);
  perform fin.own_inst_end(org14, s1, 'Back to the usual date');
  reset role;
  if (select due_date from fees.fee_invoice where id = v_inv) <> v_orig then raise exception 'FAIL original date not back'; end if;

  -- where Finance keeps the fees
  insert into fees.cutover (school_id, source, org_id, switched_at) values (345, 'fin', org345, now())
    on conflict (school_id) do update set source = 'fin', org_id = org345, switched_at = now();
  perform set_config('fin.wok', org345::text, true);
  select id into v_payer from fin.payer where org_id = org345 and campus_student_id = 192541;
  insert into fin.fee_head (org_id, name, kind, account_id) values (org345, 'Self-test head', 'fee', (select id from fin.account where org_id = org345 and code = '4100')) returning id into v_head;
  insert into fin.fee_demand (org_id, payer_id, label, demand_date, due_date, gross) values (org345, v_payer, 'Self-test 1086', v_today - 20, v_today - 5, 1000.01) returning id into d1;
  insert into fin.fee_demand_line (org_id, demand_id, payer_id, head_id, due_date, gross) values (org345, d1, v_payer, v_head, v_today - 5, 1000.01);
  set local role authenticated;
  perform pg_temp.as_user(other);
  if not fin.own_inst_search(org345, (select name from fin.payer where id = v_payer)) @> jsonb_build_array(jsonb_build_object('ref', d1)) then raise exception 'FAIL search'; end if;
  perform fin.own_inst_set(org345, 'fin', d1, pg_temp.parts(500, v_today, 500.01, v_today + 30)::jsonb, 'Asked in writing', 'Principal office');
  reset role;
  if (select due_date from fin.fee_demand where id = d1) <> v_today or (select due_date from fin.fee_demand_line where demand_id = d1) <> v_today then
    raise exception 'FAIL Finance date did not follow'; end if;
  raise notice '1086 passed';
end $$;

rollback;
