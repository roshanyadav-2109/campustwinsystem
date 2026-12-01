-- Eternity Alumni, package D: demo content for giving (public campaign page, teams, tiers, test gateway, issuing entity,
-- membership plans and dues, a pledge). Called by alum.demo_rebuild() after the base demo (hook name demo_extend_d).
-- Demo only: made-up numbers, test gateway, never real money. Idempotent function; no seed data outside the demo.
begin;

create or replace function alum.demo_extend_d(p_org uuid, p_users jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  u_admin uuid := (p_users ->> 'admin')::uuid; u_fin uuid := (p_users ->> 'finance')::uuid; u_alum uuid := (p_users ->> 'alumnus')::uuid;
  v_camp bigint; v_pa bigint; v_pl bigint; m record; i int := 0;
begin
  perform alum._demo_as(u_fin);
  -- who signs receipts (made-up PAN and 80G numbers), confirmed so the demo's receipts show a real layout
  perform alum.save_entity(p_org, null, 'Demo — Eternity College', 'institution', 'Eternity College, Ring Road, Bengaluru 560001', 'AAATE1234F',
                           'AAATE1234FF20214/2026-27', (current_date + interval '2 years')::date, false, null, null, '80G', true);
  perform alum._demo_as(null);
  update alum.issuing_entity set confirmed_at = now() where org_id = p_org;
  perform alum._demo_as(u_fin);
  perform alum.save_gateway(p_org, 'test', 'test', '{}');

  -- the scholarship campaign gets a public page, a story, teams and tiers
  select id into v_camp from alum.campaign where org_id = p_org and title = 'Eternity Scholarship Fund';
  if v_camp is not null then
    update alum.campaign set slug = 'demo-scholarship', is_public = true, show_wall = true, min_amount = 100, suggested_amounts = '{500,1000,5000,10000}',
      story = 'Every year talented students leave our gates and some almost could not join. The Scholarship Fund pays fees for first-generation learners, chosen by a panel of alumni and faculty.' || E'\n\n' || 'This is a demo page: payments use the test gateway and no real money moves.',
      matching_note = 'The batch of 2010 matches every gift up to ₹1,00,000 (demo).', deadline = (current_date + interval '6 months')::date
     where id = v_camp;
    insert into alum.fund_team (org_id, campaign_id, kind, label, batch_year, goal) values
      (p_org, v_camp, 'batch', 'Batch of 2010', 2010, 300000), (p_org, v_camp, 'batch', 'Batch of 2015', 2015, 200000), (p_org, v_camp, 'custom', 'Bengaluru chapter', null, 150000);
    insert into alum.donor_tier (org_id, campaign_id, name, min_total) values (p_org, null, 'Friend', 1000), (p_org, null, 'Patron', 10000), (p_org, null, 'Benefactor', 50000);
    update alum.donation set consent_recognition = true where org_id = p_org and campaign_id = v_camp and status = 'recorded' and id % 3 = 0;
  end if;

  -- association membership: two plans, a few members with dues receipts
  insert into alum.member_plan (org_id, name, kind, amount, description) values (p_org, 'Annual member', 'annual', 500, 'One year of membership') returning id into v_pa;
  insert into alum.member_plan (org_id, name, kind, amount, description) values (p_org, 'Life member', 'lifetime', 5000, 'Membership for life') returning id into v_pl;
  for m in select id from alum.member where org_id = p_org and status = 'verified' order by id limit 8 loop
    i := i + 1;
    perform alum.record_membership(p_org, m.id, case when i % 4 = 0 then v_pl else v_pa end, case when i % 2 = 0 then 'upi' else 'cheque' end, 'DEMO-' || i, current_date - (i * 20));
  end loop;

  -- a pledge by the demo alumnus
  perform alum._demo_as(u_alum);
  if v_camp is not null and alum.my_member(p_org) is not null then
    perform alum.create_pledge(p_org, null, v_camp, null, null, 12000, 6, 'monthly', current_date + 3, 'Demo pledge');
  end if;
  perform alum._demo_as(null);
end $$;
revoke all on function alum.demo_extend_d(uuid, jsonb) from public, anon, authenticated;

commit;
