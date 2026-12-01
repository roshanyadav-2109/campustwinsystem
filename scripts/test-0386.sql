-- Self-test for 0386 (Alumni M2, M3, Low). python scripts/dry-run.py supabase/migrations/0386_alum_test_payments_receipt_mask.sql scripts/test-0386.sql
do $$
declare o1 uuid := gen_random_uuid(); camp bigint; pid text; j jsonb; ev bigint; reg bigint; pay bigint; n int;
begin
  insert into core.organisation (id, name) values (o1, 'Sample — alum 86');
  insert into core.subscription (org_id, product_code, status) values (o1, 'alumni', 'active');
  insert into alum.settings (org_id, display_name) values (o1, 'Sample — alum 86');
  insert into alum.campaign (org_id, title, fund_type) values (o1, 'Sample fund', 'general') returning id into camp;
  insert into alum.gateway_setting (org_id, provider, mode) values (o1, 'test', 'test');

  -- M3: the public receipt masks PAN and drops the address
  select x.public_id into pid from alum.create_payment_guest(o1, 'donation', camp, 800,
    '{"name":"Guest","email":"guest@example.com","meta":{"donor_pan":"ABCDE1234F","donor_address":"12 Private Lane"}}') x;
  perform alum.complete_payment(pid, 'pay_86_1', 800, '{}');
  j := alum.receipt_by_payment(pid);
  if j ->> 'donor_pan' <> 'XXXXXX234F' and j ->> 'donor_pan' <> 'XXXXXX1234'  and j ->> 'donor_pan' is distinct from repeat('X', 6) || '234F' then raise exception 'FAIL 1 PAN not masked: %', j ->> 'donor_pan'; end if;
  if j ->> 'donor_pan' like '%ABCDE%' or j ->> 'donor_address' is not null then raise exception 'FAIL 2 PAN or address exposed: %', j; end if;

  -- M2: once an event is published, the test gateway takes no ticket payment and settles no registration
  insert into alum.event (org_id, title, starts_at, status) values (o1, 'Reunion', now() + interval '30 days', 'draft') returning id into ev;
  insert into alum.registration (org_id, event_id, guest_name, guest_email, status, amount_due, hold_until)
  values (o1, ev, 'Guest', 'guest@example.com', 'pending_payment', 500, now() + interval '1 hour') returning id into reg;
  insert into alum.payment (org_id, purpose, ref_id, amount, provider, mode, is_test, payer) values (o1, 'ticket', reg, 500, 'test', 'test', true, '{"name":"Guest"}') returning id into pay;
  update alum.event set status = 'published' where id = ev;
  begin perform alum.create_payment_guest(o1, 'ticket', reg, null, '{"name":"Guest","email":"guest@example.com"}'); raise exception 'FAIL 3 test gateway took a ticket payment for a published event';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; if sqlerrm not like '%test payment gateway%' then raise; end if; end;
  begin perform alum.ticket_payment_paid(pay); raise exception 'FAIL 4 test payment confirmed a registration';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; if sqlerrm not like '%test payment cannot confirm%' then raise; end if; end;
  if (select status from alum.registration where id = reg) = 'confirmed' then raise exception 'FAIL 5 registration confirmed'; end if;
  select count(*) into n from alum.paypal_readback_due(10);
  raise notice 'test-0386 OK';
end $$;
