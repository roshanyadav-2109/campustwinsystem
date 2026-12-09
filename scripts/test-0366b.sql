-- Self-test for 0366b (paid-ticket hooks). Run through (0366 and D's 0368 are live):
--   SUPABASE_REF=uiakimzaixtfcklqlwqz python scripts/dry-run.py supabase/migrations/0366b_alum_ticket_hooks.sql scripts/test-0366b.sql
do $$
declare
  u1 uuid := gen_random_uuid(); u2 uuid := gen_random_uuid(); o1 uuid := gen_random_uuid();
  m1 bigint; m2 bigint; ev bigint; tk bigint; reg bigint; pay bigint; a numeric; st text;
begin
  insert into auth.users (id, email, aud, role) values (u1, 'qa-c4a@example.com', 'authenticated', 'authenticated'), (u2, 'qa-c4b@example.com', 'authenticated', 'authenticated');
  insert into core.organisation (id, name) values (o1, 'Sample — alum C hooks');
  insert into core.subscription (org_id, product_code, status) values (o1, 'alumni', 'active');
  insert into alum.settings (org_id, display_name) values (o1, 'Sample — alum C hooks');
  insert into alum.community_setting (org_id, paid_tickets) values (o1, true);
  insert into alum.member (org_id, full_name, email, batch_year, status, user_id) values (o1, 'H One', 'h1@example.com', 2010, 'verified', u1), (o1, 'H Two', 'h2@example.com', 2010, 'verified', u2);
  select id into m1 from alum.member where org_id = o1 and email = 'h1@example.com'; select id into m2 from alum.member where org_id = o1 and email = 'h2@example.com';
  insert into alum.event (org_id, title, starts_at, capacity) values (o1, 'Dinner', now() + interval '9 days', 1) returning id into ev;
  insert into alum.ticket_type (org_id, event_id, name, price) values (o1, ev, 'Dinner', 750) returning id into tk;
  if not exists (select 1 from alum.payment_hook where purpose = 'ticket' and amount_fn = 'alum.ticket_payment_amount') then raise exception 'FAIL 1: hook not registered'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true); set local role authenticated;
  select registration_id into reg from alum.event_register(ev, tk, 0);
  reset role;
  -- someone else cannot start paying for it
  perform set_config('request.jwt.claims', json_build_object('sub', u2, 'role', 'authenticated')::text, true);
  begin perform alum.ticket_payment_amount(o1, reg); raise exception 'FAIL 2: paid for another person'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true);
  a := alum.ticket_payment_amount(o1, reg); if a <> 750 then raise exception 'FAIL 3: amount %', a; end if;

  -- a payment for it completes: confirmed, idempotent; refund cancels and frees the seat for the waitlist
  -- 0386 (M2): a test payment can no longer confirm a registration for a published event, so the paying one is a live payment
  insert into alum.payment (org_id, purpose, ref_id, amount, provider, mode, is_test, member_id) values (o1, 'ticket', reg, 750, 'test', 'sandbox', true, m1) returning id into pay;
  begin perform alum.ticket_payment_paid(pay); raise exception 'FAIL 4: a test payment confirmed a published event';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  if (select status from alum.registration where id = reg) = 'confirmed' then raise exception 'FAIL 4: confirmed by a test payment'; end if;
  delete from alum.payment where id = pay;
  insert into alum.payment (org_id, purpose, ref_id, amount, provider, mode, is_test, member_id) values (o1, 'ticket', reg, 750, 'razorpay', 'live', false, m1) returning id into pay;
  perform alum.ticket_payment_paid(pay); perform alum.ticket_payment_paid(pay);
  select status into st from alum.registration where id = reg; if st <> 'confirmed' then raise exception 'FAIL 4: status %', st; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', u2, 'role', 'authenticated')::text, true); set local role authenticated;
  perform alum.event_register(ev, tk, 0);
  reset role;
  if (select status from alum.registration where event_id = ev and member_id = m2) <> 'waitlisted' then raise exception 'FAIL 5: second person should wait'; end if;
  perform alum.ticket_payment_refunded(pay, 750, 'test refund');
  if (select status from alum.registration where id = reg) <> 'cancelled' then raise exception 'FAIL 6: refund did not cancel'; end if;
  if (select status from alum.registration where event_id = ev and member_id = m2) <> 'pending_payment' then raise exception 'FAIL 6: waitlist not offered the seat'; end if;
  if has_function_privilege('authenticated', 'alum.ticket_payment_paid(bigint)', 'execute') then raise exception 'FAIL 7: hook callable by users'; end if;
end $$;
