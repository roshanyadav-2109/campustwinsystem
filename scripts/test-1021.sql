-- Self-test for 1021 (invoice schedule, renewals, student-growth true-up). Rolled back by the runner; raises on failure.
do $t$
declare
  eo text := 'qa-1021-owner@example.com'; eb text := 'qa-1021-bill@example.com'; es text := 'qa-1021-sales@example.com';
  m bigint; r jsonb; s jsonb; v_lead bigint; v_q bigint; v_c bigint; v_c2 bigint; sc bigint; v_pps1 numeric; v_pps2 numeric; v_y1 numeric; v_tu bigint; n int;
  inputs jsonb := '{"years": 3, "payment_plan": "quarterly", "discount_pct": 0, "include_setup": true, "campuses": [{"name": "Main", "students": 900, "growth_pct": 0}]}';
begin
  if has_function_privilege('authenticated', 'core.billing_schedule(text,bigint)', 'execute') or has_table_privilege('authenticated', 'billing.trueup', 'select')
     or has_function_privilege('anon', 'billing.count_due()', 'execute') then raise exception '1021 A1 open to clients'; end if;
  insert into public.platform_owner (email) values (eo);
  insert into console.member (email, full_name) values (eb, 'QA Billing') returning id into m; insert into console.member_role values (m, 'billing'); perform console._sync(m);
  insert into console.member (email, full_name) values (es, 'QA Sales') returning id into m; insert into console.member_role values (m, 'sales'); perform console._sync(m);

  r := core.sales_lead_create(eo, jsonb_build_object('institution', 'QA 1021 College', 'type', 'college', 'state', 'Rajasthan', 'city', 'Jaipur',
         'contact_email', 'p-qa1021@example.edu', 'contact_name', 'Dr QA', 'avg_fee', '100000'));
  v_lead := (r->>'id')::bigint;
  v_q := (core.sales_quote_save(eo, v_lead, inputs, current_date + 20)->>'id')::bigint;
  perform core.sales_quote_send(eo, v_q, null);
  v_c := (core.sales_quote_status(eo, v_q, 'accepted', 'Dr QA|Principal|')->>'customer_id')::bigint;
  if v_c is null then raise exception '1021 B0 accept'; end if;
  select (result#>>'{yearly,0,price_per_student}')::numeric, (result#>>'{yearly,1,price_per_student}')::numeric, (result#>>'{yearly,0,amount}')::numeric
    into v_pps1, v_pps2, v_y1 from sales.quote where id = v_q;
  if (select (result#>>'{yearly,1,volume_pct}')::numeric from sales.quote where id = v_q) <> 0 then raise exception '1021 B00 the rate card''s bands changed: fix the test'; end if;
  insert into public.school (name, slug, is_sample, institution_type) values ('QA 1021 College', 'qa-1021-' || substr(md5(random()::text), 1, 8), true, 'college') returning id into sc;
  update billing.customer set live_at = now(), live_by = eo, school_id = sc where id = v_c;

  -- B. contract terms and the schedule
  if (core.billing_contract_set(es, v_c, '{"count_md": "08-31"}')) ? 'ok' then raise exception '1021 B1 sales changed the contract'; end if;
  if (core.billing_contract_set(eb, v_c, '{"count_md": "13-01"}')) ? 'ok' then raise exception '1021 B2 bad count date'; end if;
  r := core.billing_contract_set(eb, v_c, jsonb_build_object('contract_start', (current_date - 380)::text, 'allowance_pct', '0', 'count_md', '08-31', 'count_every', 'year'));
  if not (r ? 'ok') then raise exception '1021 B3 contract: %', r; end if;
  if (core.billing_schedule(es, v_c)) ? 'ok' then raise exception '1021 B4 sales sees the schedule'; end if;
  s := core.billing_schedule(eb, v_c);
  if jsonb_array_length(s->'schedule') <> 12 then raise exception '1021 B5 3 years x 4 quarters: %', jsonb_array_length(s->'schedule'); end if;
  if (s->'schedule'->0->>'state') <> 'invoiced' or (s->'schedule'->1->>'state') <> 'to issue' or (s->'schedule'->4->>'state') <> 'to issue' or (s->'schedule'->5->>'state') <> 'later' then
    raise exception '1021 B6 states: %', s->'schedule'; end if;
  if (s->'contract'->>'year_now')::int <> 2 or (s->'contract'->>'renewal_on')::date <> (current_date - 380 + interval '3 years')::date then raise exception '1021 B7 contract: %', s->'contract'; end if;

  -- C. issuing periods
  if (core.billing_period_issue(eb, v_c, 1, 1)) ? 'ok' then raise exception '1021 C1 period 1 twice'; end if;
  if (core.billing_period_issue(eb, v_c, 2, 2)) ? 'ok' then raise exception '1021 C2 too early'; end if;
  if (core.billing_period_issue(es, v_c, 1, 2)) ? 'ok' then raise exception '1021 C3 sales issued'; end if;
  r := core.billing_period_issue(eb, v_c, 1, 2);
  if not (r ? 'ok') or (select taxable from billing.invoice where id = (r->>'invoice_id')::bigint) <> round(v_y1 / 4) then raise exception '1021 C4 year 1 quarter: % %', r, v_y1; end if;
  if (core.billing_period_issue(eb, v_c, 1, 2)) ? 'ok' then raise exception '1021 C5 issued twice'; end if;

  -- D. the count: in year 2 before its invoice, the year's invoice takes it (no true-up); then a better band applies
  insert into public.student (admission_no, full_name, school_id) select 'Q1021-' || g, 'QA student ' || g, sc from generate_series(1, 1100) g;
  insert into public.student (admission_no, full_name, school_id, status) select 'Q1021-L' || g, 'QA left ' || g, sc, 'transferred' from generate_series(1, 30) g;
  r := core.billing_count_now(eb, v_c);
  if (r->>'total')::int <> 1100 or r->>'trueup' is not null then raise exception '1021 D1 count: %', r; end if;
  r := core.billing_period_issue(eb, v_c, 2, 1);
  if not (r ? 'ok') then raise exception '1021 D2 year 2: %', r; end if;
  s := (select basis from billing.period_invoice where customer_id = v_c and year_no = 2 and period_no = 1);
  if (s->>'students')::int <> 1100 or (s->>'band_pct')::numeric <> 3 or (s->>'pps')::numeric <> round(v_pps2 * 0.97) then raise exception '1021 D3 year 2 basis: % (pps1 %)', s, v_pps1; end if;

  -- E. growth inside year 2: true-up over the billed count + allowance, told first, then invoiced after the notice
  insert into public.student (admission_no, full_name, school_id) select 'Q1021-N' || g, 'QA new ' || g, sc from generate_series(1, 150) g;
  perform core.billing_contract_set(eb, v_c, jsonb_build_object('contract_start', (current_date - 380)::text, 'allowance_pct', '10', 'count_md', '08-31', 'count_every', 'year'));
  delete from billing.student_count where customer_id = v_c;   -- a fresh count today
  r := core.billing_count_now(eb, v_c);
  v_tu := (r->>'trueup')::bigint;
  if v_tu is null then raise exception '1021 E1 no true-up: %', r; end if;
  if (select extra from billing.trueup where id = v_tu) <> 40 or (select months_left from billing.trueup where id = v_tu) <> 12
     or (select amount from billing.trueup where id = v_tu) <> round(40 * round(v_pps2 * 0.97)) then raise exception '1021 E2 true-up: %', (select to_jsonb(t) from billing.trueup t where id = v_tu); end if;
  if (core.billing_trueup_issue(eb, v_tu)) ? 'ok' then raise exception '1021 E3 invoiced before the heads-up'; end if;
  if (core.billing_trueup_told(eb, v_tu, '')) ? 'ok' then raise exception '1021 E4 told without a note'; end if;
  if not ((core.billing_trueup_told(eb, v_tu, 'Emailed the principal')) ? 'ok') then raise exception '1021 E5 told'; end if;
  if (core.billing_trueup_issue(eb, v_tu)) ? 'ok' then raise exception '1021 E6 invoiced inside the notice days'; end if;
  update billing.trueup set told_at = now() - interval '8 days' where id = v_tu;
  r := core.billing_trueup_issue(eb, v_tu);
  if not (r ? 'ok') or (select taxable from billing.invoice where id = (r->>'invoice_id')::bigint) <> (select amount from billing.trueup where id = v_tu) then raise exception '1021 E7 issue: %', r; end if;
  if (select status from billing.trueup where id = v_tu) <> 'invoiced' then raise exception '1021 E8 status'; end if;

  -- F. lists across customers; renewal reminders; waive
  r := core.billing_renewals(eb);
  if not exists (select 1 from jsonb_array_elements(r->'over') x where (x->>'customer_id')::bigint = v_c and (x->>'counted')::int = 1250 and (x->>'base')::int = 1100) then raise exception '1021 F1 over list: %', r->'over'; end if;
  if not exists (select 1 from jsonb_array_elements(r->'to_issue') x where (x->>'customer_id')::bigint = v_c and (x->>'year')::int = 1 and (x->>'period')::int = 3) then raise exception '1021 F2 to issue'; end if;
  if (core.billing_renewals(es)) ? 'ok' then raise exception '1021 F3 sales sees renewals'; end if;
  perform core.billing_contract_set(eb, v_c, jsonb_build_object('contract_start', (current_date - 380)::text, 'allowance_pct', '10', 'count_md', '08-31', 'count_every', 'year'));
  if not ((core.billing_reminder_done(eb, v_c, 'ren:' || v_c || ':90', 'Called the principal')) ? 'ok') then raise exception '1021 F4 renewal reminder'; end if;
  if (core.billing_reminder_done(eb, v_c, 'ren:' || (v_c + 1) || ':90', 'x')) ? 'ok' then raise exception '1021 F5 another customer''s renewal'; end if;
  if (core.billing_contract_set(eb, v_c, jsonb_build_object('contract_start', (current_date - 10)::text, 'count_md', '08-31'))) ? 'ok' then raise exception '1021 F6 start moved after invoices'; end if;
  insert into public.student (admission_no, full_name, school_id) select 'Q1021-M' || g, 'QA more ' || g, sc from generate_series(1, 200) g;
  update billing.student_count set counted_on = counted_on - 1 where customer_id = v_c;
  r := core.billing_count_now(eb, v_c);
  v_tu := (r->>'trueup')::bigint;
  if v_tu is null or (select earlier from billing.trueup where id = v_tu) <> 40 or (select extra from billing.trueup where id = v_tu) <> 200 then raise exception '1021 F7 second true-up: %', (select to_jsonb(t) from billing.trueup t where id = v_tu); end if;
  if (core.billing_trueup_waive(eb, v_tu, 'no')) ? 'ok' then raise exception '1021 F8 waived without a reason'; end if;
  if not ((core.billing_trueup_waive(eb, v_tu, 'Goodwill: scholarship students')) ? 'ok') then raise exception '1021 F9 waive'; end if;
  n := billing.count_due();
  if not exists (select 1 from console.activity where area = 'billing' and actor_email = eb and action = 'issued true-up invoice') then raise exception '1021 F10 not logged'; end if;
end $t$;
