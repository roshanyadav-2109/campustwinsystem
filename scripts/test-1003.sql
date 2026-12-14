-- Self-test for 1003 (quote acceptance and billing). Rolled back; raises on failure.
--  A. closed to clients; the new permissions;
--  B. send: a link for the contact; who may send; older links replaced;
--  C. the customer: peek, one-time code (wrong code, right code), view -> viewed, no margin in what they see, accept -> customer + invoice;
--  D. invoice: proforma until our GSTIN is set, then a tax invoice with CGST + SGST (same state) or IGST;
--  E. payments: cheque refused after the latest allowed date / without it, deposit, clear (receipt), bounce with a charge, re-payment,
--     transfer confirm, TDS, over-payment refused, PO, online (test) once only;
--  F. go-live: rule, who may, creates the school + academic year + main admin login, lead won; restriction flag;
--  G. changes asked / declined; staff-recorded acceptance.
do $t$
declare
  eo text := 'qa-1003-owner@example.com'; eb text := 'qa-1003-bill@example.com'; en text := 'qa-1003-onb@example.com'; es text := 'qa-1003-sales@example.com';
  ex text := 'qa-1003-x@example.com'; contact text := 'principal-qa1003@example.edu';
  r jsonb; v_lead bigint; v_q bigint; v_tok text; v_code text; v_sec text; v_c bigint; v_inv bigint; v_p1 bigint; v_p2 bigint; v_p3 bigint; v_po bigint;
  m bigint; v_order text; n int; v_slug text := 'qa1003-' || substr(md5(random()::text), 1, 8); v_q2 bigint; v_tok2 text; v_sec2 text; v_lead2 bigint;
  inputs jsonb := '{"years": 1, "payment_plan": "yearly", "discount_pct": 0, "include_setup": true, "campuses": [{"name": "Main", "students": 1000, "growth_pct": 0}]}';
begin
  -- A
  if has_function_privilege('authenticated', 'core.sales_qlink_view(text,text,text,text)', 'execute') or has_function_privilege('anon', 'core.billing_payment_add(text,bigint,jsonb)', 'execute')
     or has_table_privilege('authenticated', 'billing.invoice', 'select') or has_table_privilege('anon', 'sales.quote_link', 'select') then raise exception '1003 A1 open to clients'; end if;
  if (select count(*) from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname = 'billing' and c.relkind = 'r' and not c.relrowsecurity) > 0 then raise exception '1003 A2 no row security'; end if;
  if not exists (select 1 from console.role_perm where role = 'billing' and perm = 'money.manage') or not exists (select 1 from console.role_perm where role = 'onboarding' and perm = 'golive')
     or exists (select 1 from console.role_perm where role = 'onboarding' and perm like 'money.%') or exists (select 1 from console.role_perm where role in ('sales', 'csm', 'readonly', 'support') and perm in ('money.manage', 'money.view', 'golive'))
     then raise exception '1003 A3 matrix'; end if;
  insert into public.platform_owner (email) values (eo);
  insert into console.member (email, full_name) values (eb, 'QA Billing') returning id into m; insert into console.member_role values (m, 'billing'); perform console._sync(m);
  insert into console.member (email, full_name) values (en, 'QA Onboarding') returning id into m; insert into console.member_role values (m, 'onboarding'); perform console._sync(m);
  insert into console.member (email, full_name) values (es, 'QA Sales') returning id into m; insert into console.member_role values (m, 'sales'); perform console._sync(m);
  -- company not ready: invoices start as proforma
  update billing.setting set value = '{"legal_name": "QA Co", "payment_days": 15}'::jsonb where key = 'company';

  -- B
  r := core.sales_lead_create(eo, jsonb_build_object('institution', 'QA 1003 College', 'type', 'college', 'state', 'Rajasthan', 'city', 'Jaipur', 'contact_email', contact,
         'contact_name', 'Dr QA', 'avg_fee', '100000'));
  v_lead := (r->>'id')::bigint;
  r := core.sales_quote_save(eo, v_lead, inputs, current_date + 20);
  v_q := (r->>'id')::bigint;
  if (core.sales_quote_send(es, v_q, null)) ? 'ok' then raise exception '1003 B1 another salesperson sent someone else''s quote'; end if;
  if (core.sales_quote_send(eo, v_q, array['not an email'])) ? 'ok' then raise exception '1003 B2 bad email accepted'; end if;
  r := core.sales_quote_send(eo, v_q, null);
  if not (r ? 'ok') or (select status from sales.quote where id = v_q) <> 'sent' or r->'emails'->>0 <> contact then raise exception '1003 B3 send: %', r; end if;
  v_tok := r->>'token';
  r := core.sales_quote_send(eo, v_q, null);   -- a new link replaces the first
  if core.sales_qlink_peek(v_tok)->>'state' <> 'replaced' then raise exception '1003 B4 old link still works'; end if;
  v_tok := r->>'token';
  if (select status from sales.lead where id = v_lead) <> 'quote_sent' then raise exception '1003 B5 lead status'; end if;

  -- C
  r := core.sales_qlink_peek(v_tok);
  if r->>'state' <> 'ok' or r->>'institution' <> 'QA 1003 College' or r::text like '%' || contact || '%' then raise exception '1003 C1 peek: %', r; end if;
  if (core.sales_qlink_code(v_tok, ex, '1.1.1.1')) ? 'ok' then raise exception '1003 C2 code for another email'; end if;
  r := core.sales_qlink_code(v_tok, contact, '1.1.1.1'); v_code := r->>'code';
  if v_code !~ '^[0-9]{6}$' then raise exception '1003 C3 code: %', r; end if;
  if (core.sales_qlink_verify(v_tok, contact, case when v_code = '000000' then '111111' else '000000' end, null, null)) ? 'ok' then raise exception '1003 C4 wrong code passed'; end if;
  r := core.sales_qlink_verify(v_tok, contact, v_code, '1.1.1.1', 'QA');
  v_sec := r->>'secret';
  if v_sec is null then raise exception '1003 C5 verify: %', r; end if;
  if (core.sales_qlink_verify(v_tok, contact, v_code, null, null)) ? 'ok' then raise exception '1003 C6 code used twice'; end if;
  if (core.sales_qlink_view(v_tok, 'nope', null, null)) ? 'ok' then raise exception '1003 C7 view without proof'; end if;
  r := core.sales_qlink_view(v_tok, v_sec, '1.1.1.1', 'QA');
  if not (r ? 'ok') or (select status from sales.quote where id = v_q) <> 'viewed' then raise exception '1003 C8 view: %', r; end if;
  if r::text ~* '"margin"|cost_per_student|"avg_fee"|limit_csm' then raise exception '1003 C9 internal numbers shown to the customer'; end if;
  if (core.sales_qlink_respond(v_tok, v_sec, 'accept', '{"name": "Dr QA", "designation": "Principal"}', null, null)) ? 'ok' then raise exception '1003 C10 accepted without the terms tick'; end if;
  r := core.sales_qlink_respond(v_tok, v_sec, 'accept', '{"name": "Dr QA", "designation": "Principal", "terms": true}', '1.1.1.1', 'QA');
  if not (r ? 'ok') then raise exception '1003 C11 accept: %', r; end if;
  v_c := (r->>'customer_id')::bigint; v_inv := (r->>'invoice_id')::bigint;
  if (select status from sales.quote where id = v_q) <> 'accepted' or not exists (select 1 from sales.quote_response where quote_id = v_q and kind = 'accepted' and ip = '1.1.1.1' and name = 'Dr QA') then
    raise exception '1003 C12 e-acceptance record'; end if;
  if (core.sales_qlink_respond(v_tok, v_sec, 'decline', '{"note": "no thanks"}', null, null)) ? 'ok' then raise exception '1003 C13 answered twice'; end if;

  -- D
  if (select kind from billing.invoice where id = v_inv) <> 'proforma' or (select number from billing.invoice where id = v_inv) !~ '^PI/[0-9]{4}-[0-9]{2}/[0-9]{4}$' then raise exception '1003 D1 not proforma'; end if;
  if (select total from billing.invoice where id = v_inv) <> (select taxable + round(taxable * 0.18) from billing.invoice where id = v_inv) then raise exception '1003 D2 total'; end if;
  if (core.billing_invoice_finalise(eb, v_inv)) ? 'ok' then raise exception '1003 D3 tax invoice without our GSTIN'; end if;
  if (core.billing_settings_set(es, '{"legal_name": "X"}', null)) ? 'ok' then raise exception '1003 D4 sales changed company details'; end if;
  if (core.billing_settings_set(eb, '{"legal_name": "QA Co", "gstin": "27AAAAA0000A1Z5", "state_code": "08"}', null)) ? 'ok' then raise exception '1003 D5 GSTIN state mismatch'; end if;
  r := core.billing_settings_set(eb, '{"legal_name": "QA Co", "gstin": "08AAAAA0000A1Z5", "state_code": "08", "payment_days": "15"}', null);
  if not (r ? 'ok') or not (r->>'ready')::boolean then raise exception '1003 D6 settings: %', r; end if;
  r := core.billing_invoice_finalise(eb, v_inv);
  if not (r ? 'ok') or (select kind from billing.invoice where id = v_inv) <> 'tax' or (r->>'number') !~ '^CT/' then raise exception '1003 D7 finalise: %', r; end if;
  if (select cgst + sgst from billing.invoice where id = v_inv) <> (select gst from billing.invoice where id = v_inv) or (select igst from billing.invoice where id = v_inv) <> 0
     or (select intra from billing.invoice where id = v_inv) is not true then raise exception '1003 D8 same state must be CGST + SGST'; end if;
  r := core.billing_customer_details(eb, v_c, '{"legal_name": "QA Trust", "state_code": "27"}');
  if not (r ? 'ok') then raise exception '1003 D9 details: %', r; end if;
  -- (a tax invoice keeps what it was issued with; a new proforma would follow the new state)

  -- E
  if (core.billing_payment_add(es, v_inv, '{"method": "cheque"}')) ? 'ok' then raise exception '1003 E1 sales recorded a payment'; end if;
  if (core.billing_payment_add(en, v_inv, '{"method": "cheque"}')) ? 'ok' then raise exception '1003 E2 onboarding recorded a payment'; end if;
  r := core.billing_payment_add(eb, v_inv, jsonb_build_object('method', 'cheque', 'amount', 1000, 'instrument_no', '123456', 'bank', 'SBI', 'instrument_date', current_date + 10, 'received_by', 'QA'));
  if r ? 'ok' then raise exception '1003 E3 post-dated cheque taken without a latest allowed date'; end if;
  if (core.billing_allowed_date(es, v_c, current_date + 30)) ? 'ok' then raise exception '1003 E4 sales set the date'; end if;
  r := core.billing_allowed_date(en, v_c, current_date + 30);
  if not (r ? 'ok') then raise exception '1003 E5 onboarding sets the date'; end if;
  r := core.billing_payment_add(eb, v_inv, jsonb_build_object('method', 'cheque', 'amount', 1000, 'instrument_no', '123456', 'bank', 'SBI', 'instrument_date', current_date + 31, 'received_by', 'QA'));
  if r ? 'ok' or r->>'error' not like 'Refused%' then raise exception '1003 E6 after the latest date not refused: %', r; end if;
  if (core.billing_payment_add(eb, v_inv, jsonb_build_object('method', 'cheque', 'amount', 99999999, 'instrument_no', '123456', 'bank', 'SBI', 'instrument_date', current_date, 'received_by', 'QA'))) ? 'ok' then
    raise exception '1003 E7 over-payment'; end if;
  r := core.billing_payment_add(eb, v_inv, jsonb_build_object('method', 'cheque', 'amount', 1000, 'tds', 100, 'instrument_no', '123456', 'bank', 'SBI', 'instrument_date', current_date + 5, 'received_by', 'QA'));
  v_p1 := (r->>'id')::bigint;
  if v_p1 is null then raise exception '1003 E8 post-dated within the date: %', r; end if;
  if (core.billing_payment_step(eb, v_p1, 'deposit', '{}')) ? 'ok' then raise exception '1003 E9 deposited before its date'; end if;
  r := core.billing_payment_add(eb, v_inv, jsonb_build_object('method', 'dd', 'amount', 2000, 'instrument_no', 'DD7788', 'bank', 'HDFC', 'instrument_date', current_date, 'received_by', 'QA'));
  v_p2 := (r->>'id')::bigint;
  if not ((core.billing_payment_step(eb, v_p2, 'deposit', '{}')) ? 'ok') then raise exception '1003 E10 deposit'; end if;
  r := core.billing_payment_step(eb, v_p2, 'clear', '{}');
  if (r->>'receipt_no') !~ '^RC/' or (select status from billing.payment where id = v_p2) <> 'cleared' then raise exception '1003 E11 clear + receipt: %', r; end if;
  r := core.billing_payment_add(eb, v_inv, jsonb_build_object('method', 'cheque', 'amount', 500, 'instrument_no', '654321', 'bank', 'ICICI', 'instrument_date', current_date, 'received_by', 'QA'));
  v_p3 := (r->>'id')::bigint;
  if (core.billing_payment_step(eb, v_p3, 'bounce', '{"reason": ""}')) ? 'ok' then raise exception '1003 E12 bounce without a reason'; end if;
  r := core.billing_payment_step(eb, v_p3, 'bounce', '{"reason": "Insufficient funds", "charge": "590"}');
  if not (r ? 'ok') or (select charges from billing.invoice where id = v_inv) <> 590 then raise exception '1003 E13 bounce charge: %', r; end if;
  if not exists (select 1 from jsonb_array_elements(core.billing_pending(eb)->'rows') x where x->>'kind' = 'bounced' and x->>'ref' = 'pay:' || v_p3) then raise exception '1003 E14 bounced not pending'; end if;
  if not exists (select 1 from jsonb_array_elements(core.billing_pending(en)->'rows') x where x->>'kind' = 'post-dated' and x->>'ref' = 'pay:' || v_p1) then raise exception '1003 E15 post-dated not pending'; end if;
  r := core.billing_payment_add(eb, v_inv, jsonb_build_object('method', 'transfer', 'amount', 500, 'utr', 'UTIB0000123456', 'transfer_date', current_date, 'replaces', v_p3));
  if not (r ? 'ok') then raise exception '1003 E16 transfer as re-payment: %', r; end if;
  if exists (select 1 from jsonb_array_elements(core.billing_pending(eb)->'rows') x where x->>'kind' = 'bounced' and x->>'ref' = 'pay:' || v_p3) then raise exception '1003 E17 repaid still bounced'; end if;
  if not ((core.billing_payment_step(eb, (r->>'id')::bigint, 'confirm', '{}')) ? 'ok') then raise exception '1003 E18 confirm transfer'; end if;
  r := core.billing_po_add(eb, v_inv, jsonb_build_object('po_number', 'PO/QA/1', 'po_date', current_date, 'amount', 1000, 'terms_days', 30));
  v_po := (r->>'id')::bigint;
  r := core.billing_po_decide(eb, v_po, true, null);
  if not (r ? 'ok') or (select due_date from billing.invoice where id = v_inv) <> current_date + 30 then raise exception '1003 E19 PO terms: % % %', r, (select due_date from billing.invoice where id = v_inv), current_date; end if;
  -- online (test gateway) through the link: recorded once
  r := core.billing_online_start(v_tok, v_sec, v_inv, 'test');
  v_order := r->>'public_id';
  if v_order is null then raise exception '1003 E20 online start: %', r; end if;
  if (core.billing_online_complete(v_order, 'test_x', (r->>'amount')::numeric - 1)) ? 'ok' then raise exception '1003 E21 wrong amount recorded'; end if;
  r := core.billing_online_start(v_tok, v_sec, v_inv, 'test'); v_order := r->>'public_id';
  if not ((core.billing_online_complete(v_order, 'test_' || v_order, (r->>'amount')::numeric)) ? 'ok') then raise exception '1003 E22 online complete'; end if;
  if not ((core.billing_online_complete(v_order, 'test_' || v_order, (r->>'amount')::numeric))->>'again')::boolean then raise exception '1003 E23 not once only'; end if;
  if (select count(*) from billing.payment where invoice_id = v_inv and method = 'test') <> 1 then raise exception '1003 E24 test payments'; end if;
  -- the post-dated cheque is still waiting, so the invoice is not paid yet
  if (select status from billing.invoice where id = v_inv) <> 'open' or (billing._money(v_inv)->>'outstanding')::numeric <> 0 then raise exception '1003 E25 money: %', billing._money(v_inv); end if;

  -- F
  if not ((billing._ready(v_c))->>'ready')::boolean then raise exception '1003 F1 not ready after online payment'; end if;
  if (core.billing_golive(eb, v_c, jsonb_build_object('web_address', v_slug))) ? 'ok' then raise exception '1003 F2 billing started an account'; end if;
  if (core.billing_golive(en, v_c, jsonb_build_object('web_address', (select slug from public.school order by id limit 1)))) ? 'ok' then raise exception '1003 F3 reserved/taken address'; end if;
  r := core.billing_golive(en, v_c, jsonb_build_object('web_address', v_slug, 'plan', 'standard'));
  if not (r ? 'ok') then raise exception '1003 F4 go-live: %', r; end if;
  if not exists (select 1 from public.school s where s.slug = v_slug and s.institution_type = 'college' and s.plan = 'standard')
     or not exists (select 1 from public.academic_year y join public.school s on s.id = y.school_id where s.slug = v_slug and y.is_current)
     or not exists (select 1 from public.staff t join public.school s on s.id = t.school_id where s.slug = v_slug and t.email = contact and t.role = 'principal')
     then raise exception '1003 F5 institution / year / main admin not made'; end if;
  if (select status from sales.lead where id = v_lead) <> 'won' or (select live_at from billing.customer where id = v_c) is null or (select account_id from billing.customer where id = v_c) is null then
    raise exception '1003 F6 lead won / live / account'; end if;
  if (core.billing_golive(en, v_c, jsonb_build_object('web_address', v_slug || 'x'))) ? 'ok' then raise exception '1003 F7 live twice'; end if;
  if (core.billing_restrict(en, v_c, true, 'overdue')) ? 'ok' then raise exception '1003 F8 onboarding restricted'; end if;
  r := core.billing_restrict(eb, v_c, true, 'Cheque bounced, unpaid');
  if not (r ? 'ok') or not (select restricted from billing.customer where id = v_c) then raise exception '1003 F9 restrict: %', r; end if;
  if not exists (select 1 from console.activity where area = 'billing' and action = 'restricted access') then raise exception '1003 F10 activity log'; end if;

  -- G: changes asked, a declined one, and an acceptance recorded by staff
  r := core.sales_lead_create(eo, jsonb_build_object('institution', 'QA 1003 School', 'type', 'school', 'state', 'Delhi', 'contact_email', 'head-qa1003@example.org', 'avg_fee', '50000'));
  v_lead2 := (r->>'id')::bigint;
  v_q2 := (core.sales_quote_save(eo, v_lead2, inputs, current_date + 10))->>'id';
  v_tok2 := (core.sales_quote_send(eo, v_q2, null))->>'token';
  v_code := (core.sales_qlink_code(v_tok2, 'head-qa1003@example.org', null))->>'code';
  v_sec2 := (core.sales_qlink_verify(v_tok2, 'head-qa1003@example.org', v_code, null, null))->>'secret';
  if (core.sales_qlink_respond(v_tok2, v_sec2, 'changes', '{"note": ""}', null, null)) ? 'ok' then raise exception '1003 G1 changes without a note'; end if;
  r := core.sales_qlink_respond(v_tok2, v_sec2, 'changes', '{"note": "Please quote 2 years"}', null, null);
  if not (r ? 'ok') or (select status from sales.quote where id = v_q2) <> 'changes_requested' then raise exception '1003 G2 changes: %', r; end if;
  if not exists (select 1 from sales.lead_event where lead_id = v_lead2 and body like '%CHANGES ASKED%') then raise exception '1003 G3 CSM not told'; end if;
  -- staff records a paper acceptance of v2
  v_q2 := (core.sales_quote_save(eo, v_lead2, inputs, current_date + 10, (select number from sales.quote where id = v_q2)))->>'id';
  perform core.sales_quote_send(eo, v_q2, null);
  if (core.sales_quote_status(eo, v_q2, 'accepted', 'x')) ? 'ok' then raise exception '1003 G4 recorded acceptance without who'; end if;
  r := core.sales_quote_status(eo, v_q2, 'accepted', 'Ms Head|Principal|signed copy received');
  if not (r ? 'ok') or (select kind from billing.invoice where id = (r->>'invoice_id')::bigint) <> 'tax'
     or (select igst from billing.invoice where id = (r->>'invoice_id')::bigint) = 0 then raise exception '1003 G5 staff acceptance / IGST across states: %', r; end if;
  if core.sales_qlink_peek(v_tok2)->>'state' <> 'replaced' then raise exception '1003 G6 v1 link still open'; end if;
  raise notice '1003 self-test passed';
end $t$;
