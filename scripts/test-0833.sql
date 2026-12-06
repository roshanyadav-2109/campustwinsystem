-- Self-test for 0833 (importing opening balances). The KV demo office imports an opening balance for a real student of the
-- current year: one "Opening balance" bill with one line of that amount. Changed before any payment: the line and the bill
-- follow. The internal mark is cleared afterwards, so a signed-in person still cannot add a non-charge line by hand. Rolled back.
begin;
do $$
declare u uuid; kv text; j jsonb; v_inv bigint; v_amt numeric;
begin
  select id into u from auth.users where lower(email) = 'office@kv.demo';
  if u is null then raise notice 'test-0833 SKIP: no KV demo office login'; return; end if;
  select s.admission_no into kv from public.student s join public.student_enrollment e on e.student_id = s.id
     and e.academic_year_id = (select id from public.academic_year where school_id = 1 and is_current)
   where s.school_id = 1 and s.status = 'active'
     and not exists (select 1 from fees.fee_invoice f where f.student_id = s.id and f.title = 'Opening balance' and f.status <> 'cancelled')
   order by s.id limit 1;
  if kv is null then raise notice 'test-0833 SKIP: no KV student without an opening balance'; return; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal2', 'app_metadata', json_build_object('demo', true))::text, true);
  perform set_config('request.headers', json_build_object('x-campustwin-school', 'snm')::text, true);
  set local role authenticated;
  j := public.ct_import('opening_balances', jsonb_build_array(jsonb_build_object('line', 2, 'admission_no', kv, 'amount', '1500')), true);
  if coalesce(current_setting('fees.internal', true), '') <> '' then raise exception 'FAIL the internal mark was left on'; end if;
  reset role;
  if (j -> 'rows' -> 0 ->> 'action') <> 'new' then raise exception 'FAIL import result %', j; end if;
  select f.id, f.amount into v_inv, v_amt from fees.fee_invoice f join public.student s on s.id = f.student_id
   where s.admission_no = kv and s.school_id = 1 and f.title = 'Opening balance' and f.status <> 'cancelled';
  if v_amt is distinct from 1500 or (select count(*) from fees.fee_invoice_line where invoice_id = v_inv) <> 1 then
    raise exception 'FAIL opening balance bill: amount %, lines %', v_amt, (select count(*) from fees.fee_invoice_line where invoice_id = v_inv); end if;
  set local role authenticated;
  j := public.ct_import('opening_balances', jsonb_build_array(jsonb_build_object('line', 2, 'admission_no', kv, 'amount', '1800')), true);
  reset role;
  if (j -> 'rows' -> 0 ->> 'action') <> 'update' or (select amount from fees.fee_invoice where id = v_inv) <> 1800 then
    raise exception 'FAIL changed opening balance: % bill %', j, (select amount from fees.fee_invoice where id = v_inv); end if;
  set local role authenticated;
  begin
    insert into fees.fee_invoice_line (invoice_id, amount, kind, label) values (v_inv, 10, 'other', 'by hand');
    raise exception 'FAIL a non-charge line was added by hand';
  exception when others then
    if sqlerrm like 'FAIL%' then raise; end if;
  end;
  reset role;
  raise notice 'test-0833 OK: opening balance imported and changed; lines by hand still guarded';
end $$;
rollback;
