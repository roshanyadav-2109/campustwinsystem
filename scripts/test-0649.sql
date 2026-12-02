-- Self-test for 0649 (refund policy slabs and quote). Meridian (11). Rolled back.
do $$
declare v_off uuid; v_pri uuid; v_stu bigint; j jsonb; v_last date := (now() at time zone 'Asia/Kolkata')::date;
begin
  select p.id into v_off from public.profile p join public.staff s on s.id = p.staff_id where s.school_id = 11 and s.role = 'office' order by s.id limit 1;
  select p.id into v_pri from public.profile p join public.staff s on s.id = p.staff_id where s.school_id = 11 and s.role = 'principal' limit 1;
  select i.student_id into v_stu from fees.fee_invoice i where i.school_id = 11 and i.status = 'paid'
    and i.academic_year_id = (select id from public.academic_year where school_id = 11 and is_current) order by i.id limit 1;
  if v_off is null or v_pri is null or v_stu is null then raise exception 'FAIL setup'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_off, 'role', 'authenticated')::text, true);
  begin perform public.fee_refund_policy_set(v_last, null, null, null); raise exception 'FAIL office set the policy';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform set_config('request.jwt.claims', json_build_object('sub', v_pri, 'role', 'authenticated')::text, true);
  perform public.fee_refund_policy_set(v_last, null, null, null);
  perform set_config('request.jwt.claims', json_build_object('sub', v_off, 'role', 'authenticated')::text, true);
  j := public.fee_refund_quote(v_stu, v_last - 20);
  if (j ->> 'percent')::numeric <> 100 or (j ->> 'processing_fee')::numeric > 5000 or (j ->> 'refund')::numeric <= 0 then raise exception 'FAIL 100%% slab %', j; end if;
  if (public.fee_refund_quote(v_stu, v_last - 3) ->> 'percent')::numeric <> 90 then raise exception 'FAIL 90%% slab'; end if;
  if (public.fee_refund_quote(v_stu, v_last + 10) ->> 'percent')::numeric <> 80 then raise exception 'FAIL 80%% slab'; end if;
  if (public.fee_refund_quote(v_stu, v_last + 25) ->> 'percent')::numeric <> 50 then raise exception 'FAIL 50%% slab'; end if;
  j := public.fee_refund_quote(v_stu, v_last + 40);
  if (j ->> 'percent')::numeric <> 0 or (j ->> 'refund')::numeric <> (j ->> 'deposits')::numeric then raise exception 'FAIL 0%% slab %', j; end if;
  perform set_config('request.jwt.claims', '', true);
  raise notice 'test-0649 OK';
end $$;
