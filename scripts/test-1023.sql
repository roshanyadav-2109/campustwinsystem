-- Self-test for 1023 (owner dashboard). Rolled back by the runner; raises on failure.
do $t$
declare
  eo text := 'qa-1023-owner@example.com'; eb text := 'qa-1023-bill@example.com'; m bigint; r jsonb; r0 jsonb; v_lead bigint; v_q bigint; t0 timestamptz;
  inputs jsonb := '{"years": 1, "payment_plan": "yearly", "discount_pct": 0, "include_setup": true, "campuses": [{"name": "Main", "students": 500, "growth_pct": 0}]}';
begin
  if has_function_privilege('authenticated', 'core.console_owner_dashboard(text,date,date)', 'execute') then raise exception '1023 A1 open to clients'; end if;
  if exists (select 1 from console.role_perm where perm = 'owner.dash' and role not in ('owner', 'admin')) then raise exception '1023 A2 matrix'; end if;
  insert into public.platform_owner (email) values (eo);
  insert into console.member (email, full_name) values (eb, 'QA Billing') returning id into m; insert into console.member_role values (m, 'billing'); perform console._sync(m);
  if (core.console_owner_dashboard(eb)) ? 'ok' then raise exception '1023 A3 billing sees the owner dashboard'; end if;
  r0 := core.console_owner_dashboard(eo);
  if not (r0 ? 'ok') or jsonb_array_length(r0->'revenue'->'months') <> 6 then raise exception '1023 B1 dashboard: %', r0; end if;
  if (core.console_owner_dashboard(eo, current_date, current_date - 1)) ? 'ok' then raise exception '1023 B2 reversed period'; end if;
  r := core.sales_lead_create(eo, jsonb_build_object('institution', 'QA 1023 School', 'type', 'school', 'state', 'Rajasthan', 'city', 'Jaipur',
         'contact_email', 'p-qa1023@example.edu', 'contact_name', 'Mrs QA', 'avg_fee', '60000'));
  v_lead := (r->>'id')::bigint;
  v_q := (core.sales_quote_save(eo, v_lead, inputs, current_date + 20)->>'id')::bigint;
  perform core.sales_quote_send(eo, v_q, null);
  perform core.sales_quote_status(eo, v_q, 'accepted', 'Mrs QA|Principal|');
  t0 := clock_timestamp();
  r := core.console_owner_dashboard(eo);
  if clock_timestamp() - t0 > interval '3 seconds' then raise exception '1023 B3 slow: %', clock_timestamp() - t0; end if;
  if (r->'funnel'->>'leads')::int <> (r0->'funnel'->>'leads')::int + 1 or (r->'quotes'->>'accepted')::int <> (r0->'quotes'->>'accepted')::int + 1
     or (r->'revenue'->>'invoiced')::numeric <= (r0->'revenue'->>'invoiced')::numeric or (r->'customers'->>'won_in_period')::int <> (r0->'customers'->>'won_in_period')::int + 1 then
    raise exception '1023 B4 the new deal is not counted: % / %', r->'funnel', r->'quotes'; end if;
  if not exists (select 1 from jsonb_array_elements(r->'team') x where x->>'email' = eo and (x->>'quotes_sent')::int >= 1 and (x->>'leads')::int >= 1) then raise exception '1023 B5 team: %', r->'team'; end if;
end $t$;
