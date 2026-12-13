-- Self-test for 1000 (sales: rate card, leads, fee lookups, quotes). Rolled back; raises on failure.
--  A. closed to clients; the starting rate card; versions are frozen; only owners make one; a bad card is refused;
--  B. the price: college % with min / max, school tiers, volume, commitment, growth, campuses, payment plan, discount, set-up, GST, ERP saving, margin;
--  C. leads: a CSM sees only their own, owners all and assign, duplicates, status needs a reason, public intake (consent, limits);
--  D. fee lookup: limits, record, confirm / edit / manual; a quote needs a confirmed fee;
--  E. quotes: numbering and revisions, discount over the CSM limit waits for an owner, approval, sending, accepted, lost, expiry; audit.
do $t$
declare
  eo text := 'qa-1000-owner@example.com'; ea text := 'qa-1000-a@example.com'; eb text := 'qa-1000-b@example.com'; ex text := 'qa-1000-x@example.com';
  oa bigint; ob bigint; r jsonb; c jsonb; res jsonb; l1 bigint; l2 bigint; l3 bigint; q1 bigint; q2 bigint; n int; fl bigint; num text;
  inp jsonb := '{"years":1,"payment_plan":"yearly","campuses":[{"name":"Main","students":1000}],"include_setup":false}'::jsonb;
  card jsonb; cid bigint;
begin
  insert into public.platform_owner (email) values (eo) on conflict do nothing;
  insert into public.support_officer (email, full_name) values (ea, 'QA A'), (eb, 'QA B');
  select id into oa from public.support_officer where email = ea; select id into ob from public.support_officer where email = eb;

  -- A
  if has_table_privilege('anon', 'sales.lead', 'select') or has_table_privilege('authenticated', 'sales.lead', 'select') or has_table_privilege('authenticated', 'sales.quote', 'select') then
    raise exception '1000 A1 sales tables open to clients'; end if;
  if has_function_privilege('authenticated', 'core.sales_lead_list(text,text,bigint,text,boolean,text)', 'execute') or has_function_privilege('anon', 'core.sales_quote_save(text,bigint,jsonb,date,text,bigint)', 'execute') then
    raise exception '1000 A2 sales functions open to clients'; end if;
  if (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'sales' and c.relkind = 'r' and not c.relrowsecurity) > 0 then raise exception '1000 A3 a sales table without row security'; end if;
  select config into card from sales.rate_card where version = 1;
  if card is null or (card#>>'{college,pct}')::numeric <> 0.4 or (card#>>'{college,min}')::numeric <> 300 or (card#>>'{college,max}')::numeric <> 1500 or (card#>>'{school,base_month}')::numeric <> 30 or (card->>'gst_pct')::numeric <> 18 then
    raise exception '1000 A4 starting rate card wrong'; end if;
  begin update sales.rate_card set note = 'x' where version = 1; raise exception '1000 A5 rate card edited'; exception when others then if sqlerrm like '1000 A5%' then raise; end if; end;
  if (core.sales_card_create(ea, card, current_date + 1, 'x')) ? 'ok' then raise exception '1000 A6 a CSM made a rate card'; end if;
  if (core.sales_card_create(eo, jsonb_set(card, '{college,max}', '100'), current_date + 1, 'x')) ? 'ok' then raise exception '1000 A7 max below min accepted'; end if;
  if (core.sales_card_create(eo, card - 'volume_bands', current_date + 1, 'x')) ? 'ok' then raise exception '1000 A8 missing bands accepted'; end if;
  if (core.sales_card_create(eo, card, current_date - 1, 'x')) ? 'ok' then raise exception '1000 A9 past date accepted'; end if;
  r := core.sales_card_create(eo, jsonb_set(card, '{college,pct}', '0.5'), current_date + 10, 'QA version');
  if not (r ? 'ok') or (r->>'version')::int <> (select max(version) from sales.rate_card) or (r->>'version')::int < 2 then raise exception '1000 A10 new version: %', r; end if;
  if (sales._current_card()).version <> 1 then raise exception '1000 A11 a future card is already current'; end if;
  if not exists (select 1 from sales.audit where area = 'rate_card' and by_email = eo) then raise exception '1000 A12 no audit row'; end if;
  if core.sales_me(ex) ? 'role' then raise exception '1000 A13 stranger is staff'; end if;
  if not (core.sales_card_list(ex) ? 'error') then raise exception '1000 A14 stranger reads the rate card'; end if;

  -- B
  res := sales.calc(card, inp || '{"type":"college","avg_fee":250000}');      -- 0.4% = 1000; 1000 students: band 3% -> 970
  if (res#>>'{yearly,0,price_per_student}')::numeric <> 970 or (res->>'subtotal')::numeric <> 970000 or (res->>'gst')::numeric <> 174600 or (res->>'total')::numeric <> 1144600 then raise exception '1000 B1 college: %', res; end if;
  res := sales.calc(card, inp || '{"type":"college","avg_fee":50000,"campuses":[{"name":"M","students":100}]}');  -- 200 -> min 300
  if (res->>'base_price')::numeric <> 300 then raise exception '1000 B2 minimum: %', res; end if;
  res := sales.calc(card, inp || '{"type":"college","avg_fee":1000000,"campuses":[{"name":"M","students":100}]}'); -- 4000 -> max 1500
  if (res->>'base_price')::numeric <> 1500 then raise exception '1000 B3 maximum: %', res; end if;
  res := sales.calc(card, inp || '{"type":"school","avg_fee":100000,"campuses":[{"name":"M","students":100}]}');   -- 30*12 * Standard 1.0
  if (res->>'base_price')::numeric <> 360 or res->>'tier' <> 'Standard' then raise exception '1000 B4 school standard: %', res; end if;
  res := sales.calc(card, inp || '{"type":"school","avg_fee":40000,"campuses":[{"name":"M","students":100}]}');
  if (res->>'base_price')::numeric <> 288 or res->>'tier' <> 'Budget' then raise exception '1000 B5 school budget: %', res; end if;
  res := sales.calc(card, inp || '{"type":"school","avg_fee":500000,"campuses":[{"name":"M","students":100}]}');
  if (res->>'base_price')::numeric <> 468 or res->>'tier' <> 'Premium' then raise exception '1000 B6 school premium: %', res; end if;
  -- years, growth, two campuses: 3 years -> 7% off; students 100 + 200, growth 10%
  res := sales.calc(card, '{"type":"college","avg_fee":50000,"years":3,"payment_plan":"yearly","campuses":[{"name":"A","students":100,"growth_pct":10},{"name":"B","students":200,"growth_pct":10}]}');
  if jsonb_array_length(res->'yearly') <> 3 or (res#>>'{yearly,1,students}')::numeric <> 330 or (res#>>'{yearly,2,students}')::numeric <> 363
     or (res#>>'{yearly,0,price_per_student}')::numeric <> 279 then raise exception '1000 B7 years: %', res; end if;     -- 300 * 0.93
  if jsonb_array_length(res#>'{yearly,0,lines}') <> 2 then raise exception '1000 B8 campus lines'; end if;
  -- quarterly +3%, discount 10%
  res := sales.calc(card, inp || '{"type":"college","avg_fee":250000,"payment_plan":"quarterly","discount_pct":10}');
  if (res#>>'{yearly,0,price_per_student}')::numeric <> round(1000 * 0.97 * 1.03 * 0.9, 2) then raise exception '1000 B9 plan + discount: %', res; end if;
  -- yearly increase 5% (card copy) and the price lock
  res := sales.calc(jsonb_set(card, '{yearly_increase_pct}', '5'), '{"type":"college","avg_fee":250000,"years":2,"campuses":[{"name":"M","students":100}]}');
  if (res#>>'{yearly,1,price_per_student}')::numeric <> round(1000 * 0.96 * 1.05, 2) then raise exception '1000 B10 increase: %', res; end if;
  res := sales.calc(jsonb_set(card, '{yearly_increase_pct}', '5'), '{"type":"college","avg_fee":250000,"years":2,"lock_price":true,"campuses":[{"name":"M","students":100}]}');
  if (res#>>'{yearly,1,price_per_student}')::numeric <> 960 then raise exception '1000 B11 lock: %', res; end if;
  -- whole course per batch
  res := sales.calc(card, inp || '{"type":"college","avg_fee":250000,"payment_plan":"batch","course_years":4}');
  if (res->>'per_student_whole_course')::numeric <> 3880 then raise exception '1000 B12 batch: %', res; end if;
  -- set-up (1000 students college -> 50,000), ERP saving, margin (cost 120)
  res := sales.calc(card, inp || '{"type":"college","avg_fee":250000,"include_setup":true,"current_erp_spend":1500000}');
  if (res->>'setup_fee')::numeric <> 50000 or (res->>'taxable')::numeric <> 1020000 then raise exception '1000 B13 setup: %', res; end if;
  if (res#>>'{erp,saving}')::numeric <> 530000 then raise exception '1000 B14 saving: %', res; end if;
  if (res#>>'{margin,cost}')::numeric <> 120000 or (res#>>'{margin,margin}')::numeric <> 850000 then raise exception '1000 B15 margin: %', res; end if;
  begin perform sales.calc(card, '{"type":"college","avg_fee":0,"campuses":[{"students":5}]}'); raise exception '1000 B16 no fee accepted';
  exception when others then if sqlerrm like '1000 B16%' then raise; end if; end;
  if not (core.sales_preview(ea, null, '{"type":"college","avg_fee":0,"campuses":[{"students":5}]}') ? 'error') then raise exception '1000 B17 preview error'; end if;
  if not (core.sales_preview(ea, null, inp || '{"type":"college","avg_fee":250000}') ? 'result') then raise exception '1000 B18 preview'; end if;

  -- C
  r := core.sales_lead_create(ea, '{"institution":"QA Alpha College","type":"college","contact_email":"head@qa-alpha.edu.in","students":1000,"owner_officer_id":"999999"}');
  l1 := (r->>'id')::bigint;
  if l1 is null or (select owner_officer_id from sales.lead where id = l1) <> oa then raise exception '1000 C1 CSM lead not theirs: %', r; end if;
  r := core.sales_lead_create(eo, jsonb_build_object('institution', 'QA Beta School', 'type', 'school', 'contact_email', 'x@qa-beta.in', 'owner_officer_id', ob::text));
  l2 := (r->>'id')::bigint;
  r := core.sales_lead_create(eo, '{"institution":"QA Unassigned University","type":"university","contact_email":"y@qa-alpha.edu.in"}');
  l3 := (r->>'id')::bigint;
  if (r->>'dup_count')::int <> 1 then raise exception '1000 C2 domain duplicate not flagged: %', r; end if;
  if (core.sales_lead_get(ea, l1)->'duplicates') is null or jsonb_array_length(core.sales_lead_get(ea, l1)->'duplicates') <> 1
     or (core.sales_lead_get(ea, l1)#>>'{duplicates,0,visible}')::boolean then raise exception '1000 C3 duplicates view'; end if;
  r := core.sales_lead_create(eo, '{"institution":"Q.A. Alpha College!","type":"college"}');
  if (r->>'dup_count')::int < 1 then raise exception '1000 C4 name duplicate'; end if;
  if (core.sales_lead_get(eb, l1)) ? 'ok' then raise exception '1000 C5 CSM B reads CSM A lead'; end if;
  if (core.sales_lead_get(ea, l3)) ? 'ok' then raise exception '1000 C6 CSM reads an unassigned lead'; end if;
  if jsonb_array_length(core.sales_lead_list(ea)->'rows') <> 1 then raise exception '1000 C7 CSM list: %', core.sales_lead_list(ea); end if;
  if jsonb_array_length(core.sales_lead_list(eo)->'rows') < 4 then raise exception '1000 C8 owner list'; end if;
  if jsonb_array_length(core.sales_lead_list(eo, null, 0)->'rows') <> 2 then raise exception '1000 C9 unassigned filter'; end if;
  if jsonb_array_length(core.sales_lead_list(eo, null, null, 'school')->'rows') <> 1 then raise exception '1000 C10 type filter'; end if;
  if (core.sales_lead_assign(ea, l3, oa)) ? 'ok' then raise exception '1000 C11 CSM assigned'; end if;
  if not (core.sales_lead_assign(eo, l3, ob)) ? 'ok' then raise exception '1000 C12 owner assign'; end if;
  if not (core.sales_lead_get(eb, l3)) ? 'ok' then raise exception '1000 C13 assigned lead not visible'; end if;
  if (core.sales_lead_status(ea, l1, 'lost', '')) ? 'ok' then raise exception '1000 C14 lost without reason'; end if;
  r := core.sales_lead_status(ea, l1, 'contacted', null);
  if not (r ? 'ok') or (select status from sales.lead where id = l1) <> 'contacted' then raise exception '1000 C15 status %', r; end if;
  if not (core.sales_lead_note(ea, l1, 'Called the principal')) ? 'ok' then raise exception '1000 C16 note'; end if;
  if (core.sales_lead_note(eb, l1, 'sneaky')) ? 'ok' then raise exception '1000 C17 note by other CSM'; end if;
  perform core.sales_lead_update(ea, l1, '{"institution":"QA Alpha College","type":"college","students":1000,"next_follow_up":"2020-01-01","contact_email":"head@qa-alpha.edu.in"}');
  if jsonb_array_length(core.sales_lead_list(ea, null, null, null, true)->'rows') <> 1 then raise exception '1000 C18 follow-up due'; end if;
  -- public intake
  if (core.sales_intake('{"organisation":"QA Web College","email":"a@qa-web.edu","name":"A","phone":"1"}', 'ip1')) ? 'ok' then raise exception '1000 C19 no consent accepted'; end if;
  r := core.sales_intake('{"organisation":"QA Web College","email":"a@qa-web.edu","name":"A","phone":"+91 98","consent":true,"products":"CampusTwin, HR","students":"1200","type":"college","page":"https://eternity.campustwin.org/"}', 'ip1');
  if not (r ? 'ok') then raise exception '1000 C20 intake: %', r; end if;
  select count(*) into n from sales.lead where id = (r->>'id')::bigint and source = 'demo_form' and consent_at is not null and owner_officer_id is null and students = 1200 and products = array['CampusTwin', 'HR'];
  if n <> 1 then raise exception '1000 C21 intake lead wrong'; end if;
  perform core.sales_intake('{"organisation":"QA Web Two","email":"b@qa-web2.edu","consent":true}', 'ip1');
  perform core.sales_intake('{"organisation":"QA Web Three","email":"c@qa-web3.edu","consent":true}', 'ip1');
  perform core.sales_intake('{"organisation":"QA Web Four","email":"d@qa-web4.edu","consent":true}', 'ip1');
  perform core.sales_intake('{"organisation":"QA Web Five","email":"e@qa-web5.edu","consent":true}', 'ip1');
  if not (core.sales_intake('{"organisation":"QA Web Six","email":"f@qa-web6.edu","consent":true}', 'ip1')) ? 'limited' then raise exception '1000 C22 rate limit'; end if;
  if not ((core.sales_intake('{"organisation":"QA Web Six","email":"f@qa-web6.edu","consent":true}', 'ip2')) ? 'ok') then raise exception '1000 C23 other address blocked'; end if;

  -- D
  if (core.sales_quote_save(ea, l1, inp, null)) ? 'ok' then raise exception '1000 D1 quote without a confirmed fee'; end if;
  if not (core.sales_fee_gate(ea, l1)) ? 'ok' then raise exception '1000 D2 gate'; end if;
  if (core.sales_fee_gate(eb, l1)) ? 'ok' then raise exception '1000 D3 gate for another CSM'; end if;
  r := core.sales_fee_record(ea, l1, '{"value":"250000","confidence":"medium","model":"gemini-test","sources":[{"title":"Fees","url":"https://example.edu/fees"}],"detail":{"programme_fee":1000000,"years":4}}');
  fl := (r->>'id')::bigint;
  if fl is null then raise exception '1000 D4 record: %', r; end if;
  if (select avg_fee from sales.lead where id = l1) is not null then raise exception '1000 D5 a suggestion counts as confirmed'; end if;
  if (core.sales_quote_save(ea, l1, inp, null)) ? 'ok' then raise exception '1000 D6 quote on an unconfirmed suggestion'; end if;
  if (core.sales_fee_confirm(eb, l1, fl, 250000)) ? 'ok' then raise exception '1000 D7 other CSM confirmed'; end if;
  if (core.sales_fee_confirm(ea, l1, fl, 0)) ? 'ok' then raise exception '1000 D8 zero fee'; end if;
  if not (core.sales_fee_confirm(ea, l1, fl, 240000)) ? 'ok' then raise exception '1000 D9 confirm'; end if;
  if (select avg_fee from sales.lead where id = l1) <> 240000 or (select status from sales.fee_lookup where id = fl) <> 'edited' then raise exception '1000 D10 edited fee'; end if;
  r := core.sales_fee_confirm(ea, l1, null, 250000);
  if not (r ? 'ok') or (select status from sales.fee_lookup where lead_id = l1 order by id desc limit 1) <> 'manual' then raise exception '1000 D11 manual %', r; end if;
  perform core.sales_fee_record(ea, l1, '{"error":"no result"}');
  if (select status from sales.fee_lookup where lead_id = l1 order by id desc limit 1) <> 'failed' then raise exception '1000 D12 failure not logged'; end if;
  perform core.sales_fee_record(ea, l1, '{"value":"1"}'); perform core.sales_fee_record(ea, l1, '{"value":"1"}');
  if (core.sales_fee_gate(ea, l1)) ? 'ok' then raise exception '1000 D13 per-lead limit (5 a day)'; end if;
  r := core.sales_intake('{"organisation":"QA Auto Look","email":"z@qa-auto.edu","consent":true}', 'ip3');
  if not (core.sales_fee_gate(null, (r->>'id')::bigint)) ? 'ok' then raise exception '1000 D14 automatic lookup on a new demo lead'; end if;
  if (core.sales_fee_gate(null, l1)) ? 'ok' then raise exception '1000 D15 automatic lookup on a manual lead'; end if;

  -- E
  r := core.sales_quote_save(ea, l1, inp || '{"discount_pct":5,"discount_reason":"Early signing","current_erp_spend":1500000}', current_date + 30);
  q1 := (r->>'id')::bigint; num := r->>'number';
  if not (r ? 'ok') or r->>'status' <> 'draft' or num !~ ('^Q-' || extract(year from current_date)::int || '-[0-9]{4}$') or (r->>'revision')::int <> 1 then raise exception '1000 E1 save: %', r; end if;
  if (select inputs->>'avg_fee' from sales.quote where id = q1)::numeric <> 250000 or (select rate_card_id from sales.quote where id = q1) <> (sales._current_card()).id then raise exception '1000 E2 quote did not keep fee and card'; end if;
  if (core.sales_quote_save(ea, l1, inp || '{"discount_pct":5}', null)) ? 'ok' then raise exception '1000 E3 discount without reason'; end if;
  r := core.sales_quote_save(ea, l1, inp || '{"discount_pct":25,"discount_reason":"Competitor price"}', null, num);
  q2 := (r->>'id')::bigint;
  if r->>'status' <> 'awaiting_approval' or (r->>'revision')::int <> 2 or r->>'number' <> num then raise exception '1000 E4 revision over limit: %', r; end if;
  if (core.sales_quote_status(ea, q2, 'sent')) ? 'ok' then raise exception '1000 E5 sent while awaiting approval'; end if;
  if (core.sales_quote_status(ea, q1, 'sent')) ? 'ok' then raise exception '1000 E6 an older revision was sent'; end if;
  if (core.sales_approval_list(ea)) ? 'ok' then raise exception '1000 E7 CSM sees approvals'; end if;
  if jsonb_array_length(core.sales_approval_list(eo)->'rows') <> 1 then raise exception '1000 E8 owner approvals list'; end if;
  if (core.sales_approval_decide(ea, (select id from sales.approval where quote_id = q2), true, null)) ? 'ok' then raise exception '1000 E9 CSM approved'; end if;
  if (core.sales_approval_decide(eo, (select id from sales.approval where quote_id = q2), false, '')) ? 'ok' then raise exception '1000 E10 refusal without reason'; end if;
  if not (core.sales_approval_decide(eo, (select id from sales.approval where quote_id = q2), true, 'ok')) ? 'ok' then raise exception '1000 E11 approve'; end if;
  if (select status from sales.quote where id = q2) <> 'draft' or (select approval from sales.quote where id = q2) <> 'approved' then raise exception '1000 E12 after approval'; end if;
  r := core.sales_quote_status(ea, q2, 'sent');
  if not (r ? 'ok') or (select status from sales.lead where id = l1) <> 'quote_sent' then raise exception '1000 E13 send %', r; end if;
  if (core.sales_quote_status(ea, q2, 'lost', '')) ? 'ok' then raise exception '1000 E14 lost without reason'; end if;
  -- 1003: an acceptance recorded in the console names who accepted it; the lead is won only when the account goes live
  r := core.sales_quote_status(ea, q2, 'accepted', 'QA Head|Principal');
  if not (r ? 'ok') or (select status from sales.quote where id = q2) <> 'accepted' or not exists (select 1 from billing.customer where quote_id = q2) then raise exception '1000 E15 accept %', r; end if;
  -- owner's own discount: within the owner limit, no approval
  r := core.sales_quote_save(eo, l1, inp || '{"discount_pct":40,"discount_reason":"Owner deal"}', null);
  if r->>'status' <> 'draft' then raise exception '1000 E16 owner discount: %', r; end if;
  -- a refused discount blocks sending
  r := core.sales_quote_save(ea, l1, inp || '{"discount_pct":30,"discount_reason":"try"}', null);
  perform core.sales_approval_decide(eo, (select id from sales.approval where quote_id = (r->>'id')::bigint), false, 'Too deep');
  if (core.sales_quote_status(ea, (r->>'id')::bigint, 'sent')) ? 'ok' then raise exception '1000 E17 refused discount sent'; end if;
  -- expiry
  r := core.sales_quote_save(ea, l1, inp, current_date + 5);
  update sales.quote set valid_until = current_date - 1 where id = (r->>'id')::bigint;
  perform core.sales_quote_list(ea, l1);
  if (select status from sales.quote where id = (r->>'id')::bigint) <> 'expired' then raise exception '1000 E18 expiry'; end if;
  -- a CSM cannot read another CSM's quote
  if (core.sales_quote_get(eb, q1)) ? 'ok' then raise exception '1000 E19 other CSM reads a quote'; end if;
  if not (core.sales_quote_get(ea, q1)) ? 'ok' then raise exception '1000 E20 own quote'; end if;
  -- the old quote kept its card version when a newer one exists
  if (core.sales_quote_get(ea, q1)#>>'{quote,card_version}')::int <> 1 then raise exception '1000 E21 card version'; end if;
  -- audit
  if (core.sales_audit_list(ea)) ? 'ok' then raise exception '1000 E22 CSM reads audit'; end if;
  select count(*) into n from sales.audit where area in ('quote', 'discount', 'approval', 'fee', 'lead');
  if n < 15 then raise exception '1000 E23 audit rows %', n; end if;
  if jsonb_array_length(core.sales_audit_list(eo)->'rows') < 15 then raise exception '1000 E24 audit list'; end if;
  raise notice 'test-1000: ALL PASS';
end $t$;
