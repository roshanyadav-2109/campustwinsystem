-- Eternity Alumni, package D: the payer's own receipt link. The payment's public id is an unguessable 96-bit token that only the
-- payer is sent to, so a donor who is not signed in can still open and print their receipt (Worker only, service role).
begin;

create or replace function alum.receipt_by_payment(p_public_id text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare p alum.payment; d alum.donation; c alum.campaign; v_org text; m alum.membership;
begin
  if p_public_id !~ '^[a-f0-9]{24}$' then return null; end if;
  select * into p from alum.payment x where x.public_id = p_public_id and x.status in ('paid', 'refunded');
  if p.id is null then return null; end if;
  select coalesce(st.display_name, o.name) into v_org from core.organisation o left join alum.settings st on st.org_id = o.id where o.id = p.org_id;
  if p.purpose = 'donation' then
    select * into d from alum.donation x where x.id = p.result_ref;
    if d.id is null then return null; end if;
    select * into c from alum.campaign x where x.id = d.campaign_id;
    return jsonb_build_object('kind', 'donation', 'id', d.id, 'receipt_number', d.receipt_number, 'status', d.status, 'eligible_80g', d.eligible_80g, 'not_eligible_why', d.not_eligible_why,
      'donated_on', d.donated_on, 'amount', d.amount, 'mode', d.mode, 'reference', d.reference, 'is_test', d.is_test, 'donor_name', d.donor_name,
      'donor_citizenship', d.donor_citizenship, 'donor_pan', d.donor_pan, 'donor_address', d.donor_address, 'cancel_reason', d.cancel_reason, 'receipt_void_reason', d.receipt_void_reason,
      'campaign', jsonb_build_object('title', c.title, 'fund_type', c.fund_type), 'entity', coalesce(d.receipt_entity, jsonb_build_object('name', v_org)), 'org_name', v_org, 'full', true);
  elsif p.purpose = 'membership' then
    select * into m from alum.membership x where x.id = p.ref_id and x.payment_id = p.id;
    if m.id is null then return null; end if;
    return jsonb_build_object('kind', 'membership', 'id', m.id, 'receipt_number', m.receipt_number, 'status', m.status, 'plan', m.plan_name, 'amount', m.amount,
      'starts_on', m.starts_on, 'ends_on', m.ends_on, 'is_test', m.is_test, 'member_name', p.payer ->> 'name', 'entity', m.receipt_entity, 'org_name', v_org);
  end if;
  return null;
end $$;
revoke all on function alum.receipt_by_payment(text) from public, anon, authenticated;
grant execute on function alum.receipt_by_payment(text) to service_role;

commit;
