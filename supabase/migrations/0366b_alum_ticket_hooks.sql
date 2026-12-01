-- Eternity Alumni, package C: paid-ticket hooks for package D's payment contract (0368 must be live).
--   amount: the registration's amount_due (database row, never the browser); it also keeps the seat held while the gateway page is open.
--   paid:   confirm the registration (idempotent); if the seat is gone the payment is flagged needs_review by D, the money stays recorded.
--   refund: a full refund cancels the registration (never deleted) and offers the seat to the waitlist.
begin;

create or replace function alum.ticket_payment_amount(p_org uuid, p_ref_id bigint) returns numeric
language plpgsql security definer set search_path = '' as $$
declare g alum.registration;
begin
  select * into g from alum.registration where id = p_ref_id and org_id = p_org;
  if g.id is null then raise exception 'Registration not found'; end if;
  -- a signed-in payer pays their own registration; the public (service) path only pays guest registrations
  if auth.uid() is not null and g.member_id is distinct from alum.my_member(p_org) and not alum.has_role(p_org, 'office_admin') then raise exception 'This is not your registration'; end if;
  if auth.uid() is null and g.member_id is not null then raise exception 'Sign in to pay for this registration'; end if;
  return alum._registration_reserve(g.id);
end $$;

create or replace function alum.ticket_payment_paid(p_payment_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare p alum.payment;
begin
  select * into p from alum.payment where id = p_payment_id;
  if p.id is null or p.purpose <> 'ticket' or p.ref_id is null then raise exception 'Payment not found'; end if;
  if not exists (select 1 from alum.registration g where g.id = p.ref_id and g.org_id = p.org_id) then raise exception 'Registration not found'; end if;
  perform alum._registration_confirm(p.ref_id, p.id);
end $$;

create or replace function alum.ticket_payment_refunded(p_payment_id bigint, p_amount numeric, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare p alum.payment;
begin
  select * into p from alum.payment where id = p_payment_id;
  if p.id is null or p.purpose <> 'ticket' or p.ref_id is null then return; end if;
  perform alum._registration_refunded(p.ref_id, p_reason);
end $$;

revoke all on function alum.ticket_payment_amount(uuid, bigint), alum.ticket_payment_paid(bigint), alum.ticket_payment_refunded(bigint, numeric, text) from public, anon, authenticated;
grant execute on function alum.ticket_payment_amount(uuid, bigint), alum.ticket_payment_paid(bigint), alum.ticket_payment_refunded(bigint, numeric, text) to service_role, postgres;

insert into alum.payment_hook (purpose, amount_fn, paid_fn, refund_fn)
values ('ticket', 'alum.ticket_payment_amount', 'alum.ticket_payment_paid', 'alum.ticket_payment_refunded')
on conflict (purpose) do update set amount_fn = excluded.amount_fn, paid_fn = excluded.paid_fn, refund_fn = excluded.refund_fn;

commit;
