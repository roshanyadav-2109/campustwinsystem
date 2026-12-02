-- Self-test for 0648 (cashier collects only; day close and reopen). Meridian (11). Rolled back.
do $$
declare v_off uuid; v_staff bigint; v_pri uuid; i fees.fee_invoice; j jsonb; v_ok boolean;
begin
  select p.id, s.id into v_off, v_staff from public.profile p join public.staff s on s.id = p.staff_id where s.school_id = 11 and s.role = 'office' order by s.id limit 1;
  select p.id into v_pri from public.profile p join public.staff s on s.id = p.staff_id where s.school_id = 11 and s.role = 'principal' limit 1;
  select * into i from fees.fee_invoice where school_id = 11 and status = 'due' and amount - paid_amount > 1000 order by id limit 1;
  if v_off is null or v_pri is null or i.id is null then raise exception 'FAIL setup'; end if;
  delete from fees.cash_day where school_id = 11 and staff_id = v_staff;
  -- the principal marks the office user as "collects only"
  perform set_config('request.jwt.claims', json_build_object('sub', v_off, 'role', 'authenticated')::text, true);
  begin perform public.fee_set_cashier_only(v_staff, true); raise exception 'FAIL office changed roles';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform set_config('request.jwt.claims', json_build_object('sub', v_pri, 'role', 'authenticated')::text, true);
  perform public.fee_set_cashier_only(v_staff, true);

  perform set_config('request.jwt.claims', json_build_object('sub', v_off, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  insert into fees.fee_payment (invoice_id, amount, paid_on, mode) values (i.id, 500, (now() at time zone 'Asia/Kolkata')::date, 'cash');
  execute 'reset role';
  v_ok := false;
  begin perform public.fee_refund(i.id, 100, 'cash', null, null, 'Parent', 'Excess'); exception when others then v_ok := sqlerrm like 'Cashiers collect%'; end;
  if not v_ok then raise exception 'FAIL cashier refunded'; end if;
  -- day close: a difference needs a note; then the counter is shut for this cashier
  j := public.fee_my_day(null);
  if (j ->> 'cash')::numeric < 500 then raise exception 'FAIL my day %', j; end if;
  begin perform public.fee_day_close((now() at time zone 'Asia/Kolkata')::date, (j ->> 'cash')::numeric - 10, null); raise exception 'FAIL difference without note';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  j := public.fee_day_close((now() at time zone 'Asia/Kolkata')::date, (j ->> 'cash')::numeric - 10, 'Rs 10 short, counted twice');
  if (j ->> 'difference')::numeric <> -10 then raise exception 'FAIL difference %', j; end if;
  execute 'set local role authenticated';
  v_ok := false;
  begin insert into fees.fee_payment (invoice_id, amount, paid_on, mode) values (i.id, 10, (now() at time zone 'Asia/Kolkata')::date, 'cash');
  exception when others then v_ok := sqlerrm like '%closed your collection day%'; end;
  execute 'reset role';
  if not v_ok then raise exception 'FAIL payment after close'; end if;
  -- reopened by the principal: collecting works again
  perform set_config('request.jwt.claims', json_build_object('sub', v_pri, 'role', 'authenticated')::text, true);
  perform public.fee_day_reopen((j ->> 'close_id')::bigint, 'Late counter for a parent');
  perform set_config('request.jwt.claims', json_build_object('sub', v_off, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  insert into fees.fee_payment (invoice_id, amount, paid_on, mode) values (i.id, 10, (now() at time zone 'Asia/Kolkata')::date, 'cash');
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  raise notice 'test-0648 OK';
end $$;
