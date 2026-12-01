-- Eternity Desk, package D demo content (called by the nightly demo rebuild, after package A's demo_extend_a).
-- Made-up college only: a student grievance committee with members, three statutory cases (under review, decided, appealed
-- to the ombudsperson) and one confidential Internal Committee case that only the committee chair is named on.
begin;

create or replace function desk.demo_extend_d(p_org uuid, p_users jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  u_adm uuid := (p_users ->> 'admin')::uuid; u_agent uuid := (p_users ->> 'agent')::uuid;
  u_com uuid := (p_users ->> 'committee')::uuid; u_omb uuid := (p_users ->> 'ombudsperson')::uuid;
  w_sg bigint; w_icc bigint; c_sg bigint; c_icc bigint; t1 bigint; t2 bigint; t3 bigint; t4 bigint; nx bigint; v_tok uuid;
begin
  if exists (select 1 from desk.workflow where org_id = p_org) then return; end if;
  perform desk._demo_as(u_adm);
  w_sg := desk.install_template(p_org, 'ugc_sgrc');
  w_icc := desk.install_template(p_org, 'icc');
  perform desk._demo_as(null);
  select id into c_sg from desk.committee where org_id = p_org and kind = 'sgrc';
  select id into c_icc from desk.committee where org_id = p_org and kind = 'icc';
  update desk.committee set quorum = 1, public_listed = true, contact_email = 'grievance@eternity-college.example.test', address = 'Administrative block, Eternity College' where id = c_sg;
  update desk.committee set quorum = 1 where id = c_icc;
  insert into desk.committee_member (org_id, committee_id, user_id, name, role, show_public) values
    (p_org, c_sg, u_com, 'Dr. Meera Nair', 'chair', true), (p_org, c_sg, null, 'Prof. Anil Kulkarni', 'member', true),
    (p_org, c_sg, null, 'Ms. Farah Sheikh', 'external', true), (p_org, c_sg, u_omb, 'Justice (retd.) R. Menon', 'ombudsperson', true),
    (p_org, c_icc, u_com, 'Dr. Meera Nair', 'chair', false);

  insert into desk.ticket (org_id, subject, description, kind, requester_name) values (p_org, 'Hostel mess quality', 'Repeated complaints about food quality in the boys hostel mess.', 'grievance', 'Rahul Verma') returning id into t1;
  insert into desk.ticket (org_id, subject, description, kind, requester_name) values (p_org, 'Delay in fee refund', 'Refund of the caution deposit has been pending for four months.', 'grievance', 'Sneha Iyer') returning id into t2;
  insert into desk.ticket (org_id, subject, description, kind, requester_name) values (p_org, 'Re-evaluation result disputed', 'Marks after re-evaluation were not revised although the paper was found mis-marked.', 'grievance', 'Karan Shah') returning id into t3;
  insert into desk.ticket (org_id, subject, description, kind, requester_name) values (p_org, 'Complaint to the Internal Committee', 'Confidential complaint filed with the Internal Committee.', 'grievance', 'Complainant (confidential)') returning id into t4;
  perform desk._case_begin(t1, w_sg, c_sg); perform desk._case_begin(t2, w_sg, c_sg); perform desk._case_begin(t3, w_sg, c_sg); perform desk._case_begin(t4, w_icc, c_icc);

  -- case 1: under review (hearing open)
  perform desk._demo_as(u_agent);
  perform desk.case_decide((select id from desk.ticket_stage where ticket_id = t1 and completed_at is null), null);
  -- case 2: decided and notified; the appeal window is open
  nx := desk.case_decide((select id from desk.ticket_stage where ticket_id = t2 and completed_at is null), null);
  perform desk._demo_as(u_com);
  nx := desk.case_decide(nx, 'upheld', 'The refund is due under the fee policy and must be paid within 15 days.', 1);
  perform desk._demo_as(u_agent);
  nx := desk.case_decide(nx, 'notified', 'Your grievance is upheld. The refund will be paid within 15 days of this notice.');
  -- case 3: decided against the student, who has appealed to the ombudsperson
  nx := desk.case_decide((select id from desk.ticket_stage where ticket_id = t3 and completed_at is null), null);
  perform desk._demo_as(u_com);
  nx := desk.case_decide(nx, 'rejected', 'The answer script was re-checked and the marks stand.', 1);
  perform desk._demo_as(u_agent);
  nx := desk.case_decide(nx, 'notified', 'Your grievance is rejected because the re-check confirmed the original marks.');
  perform desk._demo_as(null);
  select public_token into v_tok from desk.ticket where id = t3;
  perform desk.case_appeal_by_token(v_tok, 'The re-evaluation did not cover question 4.');
  -- the confidential case: the chair opens it with a note
  perform desk._demo_as(u_com);
  perform desk.case_decide((select id from desk.ticket_stage where ticket_id = t4 and completed_at is null), null);
  perform desk.case_post(t4, 'Complaint received in writing. Copy to the respondent within 7 working days.', true, false);
  perform desk._demo_as(null);
end $$;
revoke all on function desk.demo_extend_d(uuid, jsonb) from public, anon, authenticated, service_role;

notify pgrst, 'reload schema';
commit;
