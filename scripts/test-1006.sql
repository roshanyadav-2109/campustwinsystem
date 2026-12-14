-- Self-test for 1006 (whole rupees on quotes and invoices). Rolled back; raises on failure.
do $t$
declare card jsonb; res jsonb; y jsonb; l jsonb; v_sum numeric;
begin
  select config into card from sales.rate_card where version = 1;
  -- an odd fee and student count that used to give paise (Rs 631.47 per student)
  res := sales.calc(card, '{"type":"college","avg_fee":163781,"years":2,"payment_plan":"quarterly","discount_pct":7.5,"include_setup":true,
                            "campuses":[{"name":"A","students":733,"growth_pct":4.5},{"name":"B","students":419,"growth_pct":0}]}');
  for y in select e from jsonb_array_elements(res->'yearly') e loop
    if (y->>'price_per_student')::numeric <> round((y->>'price_per_student')::numeric) then raise exception '1006 A1 per-student price has paise: %', y; end if;
    v_sum := 0;
    for l in select e from jsonb_array_elements(y->'lines') e loop
      if (l->>'amount')::numeric <> (l->>'students')::numeric * (y->>'price_per_student')::numeric then raise exception '1006 A2 line is not students x price: %', l; end if;
      v_sum := v_sum + (l->>'amount')::numeric;
    end loop;
    if v_sum <> (y->>'amount')::numeric then raise exception '1006 A3 year does not add up: %', y; end if;
  end loop;
  if (res->>'gst')::numeric <> round((res->>'gst')::numeric) or (res->>'subtotal')::numeric <> round((res->>'subtotal')::numeric)
     or (res->>'setup_fee')::numeric <> round((res->>'setup_fee')::numeric) then raise exception '1006 A4 paise in totals: %', res; end if;
  if (res->>'taxable')::numeric <> (res->>'subtotal')::numeric + (res->>'setup_fee')::numeric
     or (res->>'total')::numeric <> (res->>'taxable')::numeric + (res->>'gst')::numeric then raise exception '1006 A5 totals do not add up: %', res; end if;
  if (res->>'base_price')::numeric <> round((res->>'base_price')::numeric) then raise exception '1006 A6 base price has paise'; end if;
  -- the GST split: CGST + SGST = GST, all whole
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'billing' and p.proname = '_split'
               and p.prosrc like '%, 2)%') then raise exception '1006 B1 _split still rounds to paise'; end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'billing' and p.proname = '_make_invoice'
               and p.prosrc like '%round(v_y1 / 4, 2)%') then raise exception '1006 B2 _make_invoice still rounds to paise'; end if;
  raise notice '1006 ok';
end $t$;
