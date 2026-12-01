-- 0386 (Fable M2, M3, Low): Alumni.
--  M2  the test gateway cannot take a payment for a ticket once the institution has a published event, and a test payment can
--      never confirm a registration for a published event (alum.ticket_payment_paid refuses; the payment is flagged for review).
--  M3  the public receipt page (opened with only the payment reference) shows the PAN as XXXXXX1234 and no address; the full
--      receipt stays with the signed-in donor and the finance office (alum.receipt_view).
--  Low alum.paypal_readback_due lists recent PayPal payments for the periodic status read-back (PayPal sends no webhook here,
--      so refunds made in PayPal would otherwise go unseen); the Worker route /api/pay/readback records them.

create function pg_temp._patch(p_sig regprocedure, p_find text, p_repl text) returns void language plpgsql as $$
declare d text := replace(pg_get_functiondef(p_sig), E'\r', ''); d2 text;
begin
  d2 := replace(d, p_find, p_repl);
  if d2 = d then raise exception 'patch did not apply to %', p_sig; end if;
  execute d2;
end $$;

select pg_temp._patch('alum._create_payment(uuid,text,bigint,numeric,jsonb,uuid,bigint,boolean)',
  'if p_purpose not in (''donation'', ''ticket'', ''membership'') then raise exception ''Unknown payment purpose''; end if;',
  'if p_purpose not in (''donation'', ''ticket'', ''membership'') then raise exception ''Unknown payment purpose''; end if;
  if p_purpose = ''ticket'' and g.mode <> ''live'' and exists (select 1 from alum.event ev where ev.org_id = p_org and ev.status = ''published'') then
    raise exception ''The test payment gateway cannot take payments for published events. Switch the gateway to live.'';
  end if;');

select pg_temp._patch('alum.ticket_payment_paid(bigint)', 'perform alum._registration_confirm(p.ref_id, p.id);',
  'if p.is_test and exists (select 1 from alum.registration g join alum.event ev on ev.id = g.event_id where g.id = p.ref_id and ev.status = ''published'') then
    raise exception ''A test payment cannot confirm a registration for a published event'';
  end if;
  perform alum._registration_confirm(p.ref_id, p.id);');

select pg_temp._patch('alum.receipt_by_payment(text)', '''donor_pan'', d.donor_pan, ''donor_address'', d.donor_address,',
  '''donor_pan'', case when d.donor_pan is null then null else repeat(''X'', greatest(length(d.donor_pan) - 4, 0)) || right(d.donor_pan, 4) end, ''donor_address'', null, ''masked'', true,');

create or replace function alum.paypal_readback_due(p_limit integer default 50) returns setof text
language sql stable security definer set search_path = '' as $$
  select p.public_id from alum.payment p
   where p.provider = 'paypal' and p.status = 'paid' and p.paid_at > now() - interval '90 days' and p.refunded_amount < p.amount
   order by p.paid_at desc limit least(greatest(coalesce(p_limit, 50), 1), 200)
$$;
revoke all on function alum.paypal_readback_due(integer) from public, anon, authenticated;
grant execute on function alum.paypal_readback_due(integer) to service_role;
