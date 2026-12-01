-- 0596 Product links (LINK-D): the Desk part of the combo demo survives the nightly Desk demo rebuild.
-- desk.demo_extend_link(org, users) is one of the desk.demo_extend_* steps desk.demo_rebuild() runs (0348). It does
-- something only when the demo Desk's account has a Requests link switched on (scripts/demo-link-work.mjs does that for the
-- combo account, Westbridge): it adds a Placement cell and an Alumni office team with one request type and one made-up
-- request each, and sends the demo queues to each product's Requests inbox, by team name (team ids change every night).
begin;

create or replace function desk.demo_extend_link(p_org uuid, p_users jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_acc uuid := core.account_of_org(p_org); t_plc bigint; t_alum bigint; ty bigint; r record;
begin
  if p_org is null or not exists (select 1 from desk.demo_site d where d.org_id = p_org) then return; end if;
  if not exists (select 1 from core.link_setting s where s.account_id = v_acc and s.link_key like 'desk\_%\_requests' and s.enabled) then return; end if;
  insert into desk.team_unit (org_id, name, department) values (p_org, 'Placement cell', 'Placement cell') on conflict (org_id, name) do nothing;
  insert into desk.team_unit (org_id, name, department) values (p_org, 'Alumni office', 'Alumni office') on conflict (org_id, name) do nothing;
  select id into t_plc from desk.team_unit where org_id = p_org and name = 'Placement cell';
  select id into t_alum from desk.team_unit where org_id = p_org and name = 'Alumni office';
  insert into desk.ticket_type (org_id, name, kind, audience, description, default_team_id)
  values (p_org, 'Placement query', 'request', 'student', 'Drives, eligibility, offer letters, internships', t_plc),
         (p_org, 'Alumni office request', 'request', 'anyone', 'Alumni records, transcripts for alumni, events', t_alum)
  on conflict (org_id, name) do nothing;
  select id into ty from desk.ticket_type where org_id = p_org and name = 'Placement query';
  perform desk.import_ticket(p_org, 'demo', 'linkd-placement-1', jsonb_build_object('type_id', ty, 'subject', 'Eligibility for the Infosys drive',
    'description', 'I have one backlog cleared last month. Am I eligible for next week''s drive?', 'requester', jsonb_build_object('name', 'Ananya Rao', 'kind', 'student')));
  select id into ty from desk.ticket_type where org_id = p_org and name = 'Alumni office request';
  perform desk.import_ticket(p_org, 'demo', 'linkd-alumni-1', jsonb_build_object('type_id', ty, 'subject', 'Update my email for the alumni newsletter',
    'description', 'Please change my email to my new work address; I passed out in 2019.', 'requester', jsonb_build_object('name', 'Rohit Menon', 'kind', 'other')));
  for r in select * from (values ('campustwin', 'Registrar office'), ('campustwin', 'Examination cell'), ('campustwin', 'Academic office'), ('campustwin', 'Admissions office'),
                                 ('hr', 'HR desk'), ('finance', 'Finance desk'), ('finance', 'Accounts and fees'),
                                 ('ops', 'Hostel office'), ('ops', 'Transport office'), ('ops', 'Facilities and maintenance'), ('ops', 'Library'),
                                 ('placement', 'Placement cell'), ('alumni', 'Alumni office')) x(product, team) loop
    insert into desk.link_inbox (org_id, product, team_id, name)
    select p_org, r.product, tu.id, tu.name from desk.team_unit tu where tu.org_id = p_org and tu.name = r.team
    on conflict do nothing;
  end loop;
end $$;
revoke all on function desk.demo_extend_link(uuid, jsonb) from public, anon, authenticated, service_role;

commit;
