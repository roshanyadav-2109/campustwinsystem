-- Self-test for 0353 (statutory workflows) and 0354 (confidential cases). Run through:
--   python scripts/dry-run.py supabase/migrations/0353_desk_statutory_workflows.sql supabase/migrations/0354_desk_confidential_rls.sql scripts/test-0354.sql
-- (once both are live, run the test file alone). Rolled back; any failure raises 'FAIL ...'.
-- Real sessions: request.jwt.claims + role authenticated, so grants and row security apply.
create or replace function pg_temp._as(u uuid) returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  set local role authenticated;
end $f$;

do $$
declare
  uo uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); uc uuid := gen_random_uuid(); um2 uuid := gen_random_uuid();
  um3 uuid := gen_random_uuid(); ub uuid := gen_random_uuid(); uv uuid := gen_random_uuid(); ux uuid := gen_random_uuid(); up uuid := gen_random_uuid();
  uadm uuid := gen_random_uuid();
  o1 uuid := gen_random_uuid();
  w_icc bigint; w_sg bigint; w_ar bigint; w_st bigint; w_sc bigint; w_gen bigint; w2 bigint;
  c_icc bigint; c_sg bigint;
  t_icc bigint; t_sg bigint; t_sg2 bigint; t_conf bigint;
  n int; r text; st bigint; nx bigint; missing text; v_code text; j jsonb; msg_cols text;
begin
  insert into auth.users (id, email, aud, role) values
    (uo, 'qa-desk-d-owner@example.com', 'authenticated', 'authenticated'), (ua, 'qa-desk-d-agent@example.com', 'authenticated', 'authenticated'),
    (ug, 'qa-desk-d-admin@example.com', 'authenticated', 'authenticated'), (uc, 'qa-desk-d-chair@example.com', 'authenticated', 'authenticated'),
    (um2, 'qa-desk-d-mem2@example.com', 'authenticated', 'authenticated'), (um3, 'qa-desk-d-mem3@example.com', 'authenticated', 'authenticated'),
    (ub, 'qa-desk-d-ombud@example.com', 'authenticated', 'authenticated'), (uv, 'qa-desk-d-viewer@example.com', 'authenticated', 'authenticated'),
    (ux, 'qa-desk-d-outsider@example.com', 'authenticated', 'authenticated'), (up, 'qa-desk-d-platform@example.com', 'authenticated', 'authenticated'),
    (uadm, 'qa-desk-d-admin2@example.com', 'authenticated', 'authenticated');
  insert into public.platform_owner (email, note) values ('qa-desk-d-platform@example.com', 'test');
  insert into core.organisation (id, name) values (o1, 'Sample — desk D');
  insert into core.subscription (org_id, product_code, status) values (o1, 'desk', 'active');
  insert into core.membership (org_id, user_id, role, status) values (o1, uo, 'owner', 'active');
  insert into desk.role_grant (org_id, user_id, role) values
    (o1, ua, 'agent'), (o1, ug, 'desk_admin'), (o1, uc, 'committee_member'), (o1, um2, 'committee_member'), (o1, um3, 'committee_member'),
    (o1, ub, 'ombudsperson'), (o1, uv, 'viewer'), (o1, uadm, 'desk_admin');
  insert into desk.settings (org_id, display_name) values (o1, 'Sample — desk D');
  select public_code into v_code from desk.settings where org_id = o1;

  -- ------------------------------------------------------------ 1. templates (admin installs; defaults are unverified)
  perform pg_temp._as(ua);
  begin perform desk.install_template(o1, 'icc'); raise exception 'FAIL 1: agent installed a template'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform pg_temp._as(uo);
  w_icc := desk.install_template(o1, 'icc'); w_sg := desk.install_template(o1, 'ugc_sgrc'); w_ar := desk.install_template(o1, 'anti_ragging');
  w_st := desk.install_template(o1, 'staff_grievance'); w_sc := desk.install_template(o1, 'sc_st_cell'); w_gen := desk.install_template(o1, 'generic_committee');
  if desk.install_template(o1, 'icc') <> w_icc then raise exception 'FAIL 1: install not idempotent'; end if;
  begin perform desk.install_template(o1, 'nope'); raise exception 'FAIL 1: unknown template'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  if (select count(*) from desk.workflow_step where workflow_id = w_sg) <> 5 or (select count(*) from desk.workflow_step where workflow_id = w_icc) <> 7
     or (select count(*) from desk.workflow_step where workflow_id = w_ar) <> 4 then raise exception 'FAIL 1: step counts'; end if;
  if exists (select 1 from desk.statute_rule where org_id = o1 and verified) then raise exception 'FAIL 1: a default timeline is flagged verified'; end if;
  if (select enabled from desk.statute_rule where org_id = o1 and template_key = 'anti_ragging' and step_key = 'fir_marker') then raise exception 'FAIL 1: FIR marker is on by default'; end if;
  if not (select confidential from desk.workflow where id = w_icc) or not (select confidential from desk.workflow where id = w_ar) or not (select confidential from desk.workflow where id = w_sc)
     or (select confidential from desk.workflow where id = w_sg) then raise exception 'FAIL 1: confidential defaults'; end if;
  if (select due_days from desk.workflow_step where workflow_id = w_icc and step_key = 'inquiry') <> 90 or (select due_days from desk.workflow_step where workflow_id = w_icc and step_key = 'employer_action') <> 60 then raise exception 'FAIL 1: ICC days'; end if;
  select id into c_icc from desk.committee where org_id = o1 and kind = 'icc';
  select id into c_sg from desk.committee where org_id = o1 and kind = 'sgrc';

  -- committees: admin edits; members need not be asked about the rest
  perform pg_temp._as(ua);
  begin insert into desk.committee_member (org_id, committee_id, user_id, name, role) values (o1, c_icc, ua, 'Agent', 'member'); raise exception 'FAIL 1b: agent edits committees';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform pg_temp._as(ug);
  update desk.committee set quorum = 2, public_listed = true, contact_email = 'icc@example.com' where id = c_icc;
  update desk.committee set quorum = 3, public_listed = true where id = c_sg;
  insert into desk.committee_member (org_id, committee_id, user_id, name, role, show_public) values
    (o1, c_icc, uc, 'Chair Person', 'chair', true), (o1, c_icc, um2, 'Member Two', 'member', false), (o1, c_icc, um3, 'Member Three', 'member', false),
    (o1, c_sg, uc, 'Chair Person', 'chair', true), (o1, c_sg, um2, 'Member Two', 'member', true), (o1, c_sg, um3, 'Member Three', 'member', false),
    (o1, c_sg, ub, 'Ombudsperson', 'ombudsperson', true);
  reset role;

  -- timeline rule edit: admin only, effective-dated history, as-of kept
  perform pg_temp._as(ua);
  begin perform desk.statute_rule_set(o1, 'ugc_sgrc', 'hearing', 10, 'calendar', true, true, 'x'); raise exception 'FAIL 1c: agent edits rules'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;

  -- ------------------------------------------------------------ 2. tickets and confidential visibility (the point of 0354)
  insert into desk.ticket (org_id, subject, description, kind, requester_name) values (o1, 'ICC complaint', 'Private details', 'grievance', 'Complainant') returning id into t_icc;
  insert into desk.ticket (org_id, subject, description, kind, requester_name) values (o1, 'Fee grievance', 'Ordinary details', 'grievance', 'Student A') returning id into t_sg;
  perform desk._case_begin(t_icc, w_icc, null);
  perform desk._case_begin(t_sg, w_sg, null);
  if not (select confidential from desk.ticket where id = t_icc) or (select confidential from desk.ticket where id = t_sg) then raise exception 'FAIL 2: confidential flag'; end if;
  if (select committee_id from desk.ticket where id = t_icc) <> c_icc then raise exception 'FAIL 2: committee routing'; end if;
  insert into desk.message (org_id, ticket_id, author_kind, author_name, body, internal) values (o1, t_icc, 'agent', 'Chair', 'Private note', true);

  foreach r in array array['owner', 'admin', 'admin2', 'agent', 'viewer', 'outsider', 'ombud', 'platform', 'member2', 'chair'] loop
    perform pg_temp._as(case r when 'owner' then uo when 'admin' then ug when 'admin2' then uadm when 'agent' then ua when 'viewer' then uv when 'outsider' then ux
                              when 'ombud' then ub when 'platform' then up when 'member2' then um2 else uc end);
    select count(*) into n from desk.ticket where id = t_icc;
    if (r in ('member2', 'chair') and n <> 1) or (r not in ('member2', 'chair') and n <> 0) then raise exception 'FAIL 2: ticket visible to % (%)', r, n; end if;
    select count(*) into n from desk.message where ticket_id = t_icc;
    if (r in ('member2', 'chair') and n <> 1) or (r not in ('member2', 'chair') and n <> 0) then raise exception 'FAIL 2: message visible to % (%)', r, n; end if;
    select count(*) into n from desk.ticket_stage where ticket_id = t_icc;
    if (r in ('member2', 'chair') and n <> 1) or (r not in ('member2', 'chair') and n <> 0) then raise exception 'FAIL 2: stage visible to % (%)', r, n; end if;
    select count(*) into n from desk.case_event where ticket_id = t_icc;
    if (r in ('member2', 'chair') and n < 1) or (r not in ('member2', 'chair') and n <> 0) then raise exception 'FAIL 2: case log visible to % (%)', r, n; end if;
    if desk.can_see_ticket(o1, true, null, null, t_icc) is distinct from (r in ('member2', 'chair')) then raise exception 'FAIL 2: can_see_ticket for %', r; end if;
    -- everyone with a role still sees the ordinary grievance; the ombudsperson does not (no appeal yet)
    select count(*) into n from desk.ticket where id = t_sg;
    if (r in ('outsider', 'ombud') and n <> 0) or (r not in ('outsider', 'ombud') and n <> 1) then raise exception 'FAIL 2: ordinary ticket visibility for % (%)', r, n; end if;
    reset role;
  end loop;
  -- counts only for hidden rows
  perform pg_temp._as(uo);
  j := desk.hidden_case_counts(o1);
  if (j->>'hidden')::int <> 1 then raise exception 'FAIL 2: hidden count %', j; end if;
  reset role;
  perform pg_temp._as(ux);
  if desk.hidden_case_counts(o1) is not null then raise exception 'FAIL 2: outsider gets counts'; end if;
  reset role;
  -- an admin cannot write into a case he cannot see, nor add a message to it
  perform pg_temp._as(ug);
  update desk.ticket set subject = 'x' where id = t_icc; get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL 2: admin updated a hidden case'; end if;
  begin insert into desk.message (org_id, ticket_id, author_kind, author_name, body, internal) values (o1, t_icc, 'agent', 'Admin', 'sneaky', true); raise exception 'FAIL 2: admin wrote into a hidden case';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform desk.case_decide((select id from desk.ticket_stage where ticket_id = t_icc and completed_at is null), 'completed', 'x'); raise exception 'FAIL 2: admin decided a hidden case';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform desk.case_file(t_icc); raise exception 'FAIL 2: admin exported a hidden case'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  select count(*) into n from desk.case_members(t_icc); if n <> 0 then raise exception 'FAIL 2: admin sees case team'; end if;
  reset role;

  -- every ticket-content table is covered by the gate
  select string_agg(c.relname, ', ') into missing from pg_class c
   where c.relnamespace = 'desk'::regnamespace and c.relkind in ('r', 'p') and not c.relispartition and c.relname not in ('ticket', 'break_glass')
     and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'ticket_id' and not a.attisdropped)
     and not (exists (select 1 from pg_policies p where p.schemaname = 'desk' and p.tablename = c.relname and p.policyname = 'case_gate_select' and p.permissive = 'RESTRICTIVE')
          and exists (select 1 from pg_policies p where p.schemaname = 'desk' and p.tablename = c.relname and p.policyname = 'case_gate_insert')
          and exists (select 1 from pg_policies p where p.schemaname = 'desk' and p.tablename = c.relname and p.policyname = 'case_gate_update')
          and exists (select 1 from pg_policies p where p.schemaname = 'desk' and p.tablename = c.relname and p.policyname = 'case_gate_delete'));
  if missing is not null then raise exception 'FAIL 2b: ticket-content table(s) not covered by the confidential gate (run desk.cover_ticket_tables()): %', missing; end if;
  if (select count(*) from pg_policies where schemaname = 'desk' and tablename = 'ticket' and policyname like 'case_gate_%' and permissive = 'RESTRICTIVE') < 3 then raise exception 'FAIL 2b: ticket gate missing'; end if;
  -- no content table is readable by anon
  if exists (select 1 from information_schema.role_table_grants where table_schema = 'desk' and grantee = 'anon' and table_name in ('ticket_stage', 'case_event', 'case_member', 'committee_member', 'break_glass', 'statute_rule')) then raise exception 'FAIL 2b: anon grants'; end if;

  -- ------------------------------------------------------------ 3. case team: named access, reasons, admin added by the chair, recusal
  perform pg_temp._as(um2);   -- an ordinary committee member cannot add people
  begin perform desk.case_member_add(t_icc, ug, 'member', 'Needed to oversee the process'); raise exception 'FAIL 3: member added someone'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform pg_temp._as(uo);   -- the owner cannot add himself
  begin perform desk.case_member_add(t_icc, uo, 'member', 'I am the owner and want in'); raise exception 'FAIL 3: owner added himself'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform pg_temp._as(uc);
  begin perform desk.case_member_add(t_icc, ug, 'member', 'short'); raise exception 'FAIL 3: short reason'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform desk.case_member_add(t_icc, ux, 'member', 'Outsider has no desk access at all'); raise exception 'FAIL 3: added a stranger'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform desk.case_member_add(t_icc, ug, 'member', 'Admin needed to arrange the venue for the hearing');
  reset role;
  if not exists (select 1 from desk.case_member where ticket_id = t_icc and user_id = ug and capacity = 'admin_added' and reason is not null) then raise exception 'FAIL 3: admin not recorded'; end if;
  if not exists (select 1 from desk.case_event where ticket_id = t_icc and kind = 'member_added' and (detail->>'admin')::boolean) then raise exception 'FAIL 3: no case log for admin addition'; end if;
  if not exists (select 1 from desk.access_event where org_id = o1 and action = 'add_case_member' and entity_id = t_icc::text) then raise exception 'FAIL 3: no access log for admin addition'; end if;
  perform pg_temp._as(ug);
  select count(*) into n from desk.ticket where id = t_icc; if n <> 1 then raise exception 'FAIL 3: named admin cannot see the case'; end if;
  reset role;
  perform pg_temp._as(uadm);   -- the other admin is still excluded
  select count(*) into n from desk.ticket where id = t_icc; if n <> 0 then raise exception 'FAIL 3: another admin sees the case'; end if;
  reset role;
  perform pg_temp._as(uc);
  perform desk.case_member_remove(t_icc, ug, 'Venue is arranged');
  reset role;
  perform pg_temp._as(ug);
  select count(*) into n from desk.ticket where id = t_icc; if n <> 0 then raise exception 'FAIL 3: removed admin still sees the case'; end if;
  reset role;
  -- recusal
  perform pg_temp._as(um2);
  perform desk.case_recuse(t_icc, 'The respondent is my relative');
  select count(*) into n from desk.ticket where id = t_icc; if n <> 0 then raise exception 'FAIL 3: recused member still sees the case'; end if;
  reset role;
  perform pg_temp._as(uc);
  begin perform desk.case_member_add(t_icc, um2, 'member', 'Trying to re-add someone who stepped back'); raise exception 'FAIL 3: re-added a recused member'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;

  -- ------------------------------------------------------------ 4. break-glass (platform owner): reason, one hour, read only, visible to admins
  perform pg_temp._as(up);
  begin perform desk.break_glass(t_icc, 'too short'); raise exception 'FAIL 4: short reason'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  select count(*) into n from desk.ticket where id = t_icc; if n <> 0 then raise exception 'FAIL 4: platform owner sees without break-glass'; end if;
  perform desk.break_glass(t_icc, 'Legal request from the institution, ref 1234');
  select count(*) into n from desk.ticket where id = t_icc; if n <> 1 then raise exception 'FAIL 4: break-glass gives no view'; end if;
  select count(*) into n from desk.message where ticket_id = t_icc; if n <> 1 then raise exception 'FAIL 4: break-glass messages'; end if;
  update desk.ticket set subject = 'changed by platform' where id = t_icc; get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL 4: break-glass can write'; end if;
  reset role;
  perform pg_temp._as(up);
  reset role;
  if desk._can_act(t_icc, 'agent', false) then raise exception 'FAIL 4: break-glass can act'; end if;
  perform pg_temp._as(ua);
  begin perform desk.break_glass(t_icc, 'An agent trying to read the case file'); raise exception 'FAIL 4: agent used break-glass'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform pg_temp._as(uo);
  select count(*) into n from desk.break_glass where ticket_id = t_icc; if n <> 1 then raise exception 'FAIL 4: admin cannot see the break-glass log'; end if;
  reset role;
  perform pg_temp._as(ua);
  select count(*) into n from desk.break_glass; if n <> 0 then raise exception 'FAIL 4: agent reads the break-glass log'; end if;
  reset role;
  if not exists (select 1 from desk.access_event where org_id = o1 and action = 'break_glass') then raise exception 'FAIL 4: no access log'; end if;
  update desk.break_glass set expires_at = now() - interval '1 minute' where ticket_id = t_icc;
  perform pg_temp._as(up);
  select count(*) into n from desk.ticket where id = t_icc; if n <> 0 then raise exception 'FAIL 4: expired break-glass still reads'; end if;
  reset role;

  -- ------------------------------------------------------------ 5. guards
  -- (triggers, not row policies: run as the table owner so the guard itself is what refuses)
  begin update desk.ticket set confidential = false where id = t_icc; raise exception 'FAIL 5: made ordinary'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin update desk.ticket set committee_id = c_sg where id = t_icc; raise exception 'FAIL 5: moved committee'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin delete from desk.ticket where id = t_icc; raise exception 'FAIL 5: deleted a case'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin delete from desk.ticket where id = t_icc; raise exception 'FAIL 5: deleted a case (superuser)'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin delete from desk.ticket_stage where ticket_id = t_icc; raise exception 'FAIL 5: deleted stages'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin update desk.case_event set reason = 'edited' where ticket_id = t_icc; raise exception 'FAIL 5: edited the case log'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  -- an unrouted confidential ticket: invisible to all, routed by an admin without seeing it
  insert into desk.ticket (org_id, subject, description, kind, requester_name, confidential) values (o1, 'Unrouted', 'Details', 'grievance', 'Someone', true) returning id into t_conf;
  perform pg_temp._as(ug);
  select count(*) into n from desk.ticket where id = t_conf; if n <> 0 then raise exception 'FAIL 5: admin sees an unrouted confidential ticket'; end if;
  if (desk.hidden_case_counts(o1)->>'unrouted')::int <> 1 then raise exception 'FAIL 5: unrouted count'; end if;
  perform desk.case_route(t_conf, c_icc);
  select count(*) into n from desk.ticket where id = t_conf; if n <> 0 then raise exception 'FAIL 5: routing revealed the ticket'; end if;
  begin perform desk.case_route(t_conf, c_sg); raise exception 'FAIL 5: re-routed'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform pg_temp._as(uc);
  select count(*) into n from desk.ticket where id = t_conf; if n <> 1 then raise exception 'FAIL 5: chair does not see the routed ticket'; end if;
  reset role;

  -- ------------------------------------------------------------ 6. student grievance flow with appeal to the ombudsperson
  -- stage 1 (agent): received. An outsider and a committee-only member cannot.
  select id into st from desk.ticket_stage where ticket_id = t_sg and completed_at is null;
  if (select step_key from desk.ticket_stage where id = st) <> 'received' then raise exception 'FAIL 6: first stage'; end if;
  if (select due_at from desk.ticket_stage where id = st) is null or (select rule_verified from desk.ticket_stage where id = st) is distinct from false then raise exception 'FAIL 6: deadline or unverified flag'; end if;
  perform pg_temp._as(uv);
  begin perform desk.case_decide(st, 'completed'); raise exception 'FAIL 6: viewer acted'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform pg_temp._as(ua);
  nx := desk.case_decide(st, null);
  reset role;
  if (select step_key from desk.ticket_stage where id = nx) <> 'hearing' or (select due_at from desk.ticket_stage where id = nx) is null then raise exception 'FAIL 6: hearing not opened'; end if;
  -- the hearing: an agent cannot decide; reasons, outcome and quorum are enforced; the ombudsperson cannot
  perform pg_temp._as(ua);
  begin perform desk.case_decide(nx, 'upheld', 'The agent trying to decide', 3); raise exception 'FAIL 6: agent decided a committee stage'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform pg_temp._as(ub);
  begin perform desk.case_decide(nx, 'upheld', 'The ombudsperson trying early', 3); raise exception 'FAIL 6: ombudsperson decided the hearing'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform pg_temp._as(uc);
  begin perform desk.case_decide(nx, 'upheld', null, 3); raise exception 'FAIL 6: no reasons'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform desk.case_decide(nx, 'maybe', 'Not an outcome', 3); raise exception 'FAIL 6: bad outcome'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform desk.case_decide(nx, 'upheld', 'Only two present', 2); raise exception 'FAIL 6: quorum'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  nx := desk.case_decide(nx, 'rejected', 'The fee was charged as per the notified schedule.', 3);
  reset role;
  select max(id) into st from desk.ticket_stage where ticket_id = t_sg and step_key = 'hearing';
  if (select decided_by from desk.ticket_stage where id = st) <> uc or (select signature from desk.ticket_stage where id = st) is null or (select decision from desk.ticket_stage where id = st) <> 'rejected' then raise exception 'FAIL 6: decision not signed'; end if;
  begin update desk.ticket_stage set reasons = 'edited later' where id = st; raise exception 'FAIL 6: decision edited'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  -- notify, then the appeal window
  perform pg_temp._as(ua);
  nx := desk.case_decide(nx, 'notified', 'Your grievance has been decided: rejected, because the fee was charged as notified.');
  reset role;
  if (select step_key from desk.ticket_stage where id = nx) <> 'appeal_window' then raise exception 'FAIL 6: appeal window not opened'; end if;
  -- public view: published notice only
  j := desk.case_public_timeline((select public_token from desk.ticket where id = t_sg));
  if jsonb_array_length(j) <> 5 then raise exception 'FAIL 6: timeline length %', j; end if;
  if j::text like '%Private%' or j::text like '%hearing and decision%' and (j->1->>'notice') is not null then raise exception 'FAIL 6: timeline leaks the hearing reasons'; end if;
  if (j->2->>'notice') is null or (j->2->>'state') <> 'done' then raise exception 'FAIL 6: notice not published'; end if;
  -- the requester appeals through the tracking link
  nx := desk.case_appeal_by_token((select public_token from desk.ticket where id = t_sg), 'The fee schedule was never notified to students.');
  if (select step_key from desk.ticket_stage where id = nx) <> 'ombudsperson_appeal' then raise exception 'FAIL 6: appeal not routed to the ombudsperson'; end if;
  begin perform desk.case_appeal_by_token((select public_token from desk.ticket where id = t_sg), 'again'); raise exception 'FAIL 6: second appeal'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  -- the ombudsperson now sees the case; the SGRC chair cannot overrule
  perform pg_temp._as(ub);
  select count(*) into n from desk.ticket where id = t_sg; if n <> 1 then raise exception 'FAIL 6: ombudsperson cannot see the appealed case'; end if;
  reset role;
  perform pg_temp._as(uc);
  begin perform desk.case_decide(nx, 'dismissed', 'The chair trying to overrule the ombudsperson', 3); raise exception 'FAIL 6: chair overruled the appeal'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform pg_temp._as(ub);
  nx := desk.case_decide(nx, 'modified', 'Fee reduced; the schedule was not notified in time.');
  reset role;
  if nx is not null or (select status from desk.ticket where id = t_sg) <> 'closed' then raise exception 'FAIL 6: case did not close'; end if;
  -- supersede: a new signed decision, old kept
  perform pg_temp._as(ub);
  st := desk.case_supersede((select id from desk.ticket_stage where ticket_id = t_sg and step_key = 'ombudsperson_appeal' and superseded_by is null and decision is not null), 'upheld', 'Corrected after review of the fee notice.', 'Fresh evidence');
  reset role;
  if (select count(*) from desk.ticket_stage where ticket_id = t_sg and step_key = 'ombudsperson_appeal') <> 2
     or (select count(*) from desk.ticket_stage where ticket_id = t_sg and superseded_by is not null) <> 1 then raise exception 'FAIL 6: supersede'; end if;
  -- appeal window lapsing closes the case
  insert into desk.ticket (org_id, subject, description, kind, requester_name) values (o1, 'Hostel grievance', 'Ordinary', 'grievance', 'Student B') returning id into t_sg2;
  perform desk._case_begin(t_sg2, w_sg, null);
  perform pg_temp._as(ua); nx := desk.case_decide((select id from desk.ticket_stage where ticket_id = t_sg2 and completed_at is null), null); reset role;
  perform pg_temp._as(uc); nx := desk.case_decide(nx, 'upheld', 'Upheld as the hostel agreed.', 3); reset role;
  perform pg_temp._as(ua); nx := desk.case_decide(nx, 'notified', 'Decision communicated.'); nx := desk.case_decide(nx, 'window_lapsed', 'No appeal within the window.'); reset role;
  if nx is not null or (select status from desk.ticket where id = t_sg2) <> 'closed' then raise exception 'FAIL 6: lapsed window did not close'; end if;

  -- ------------------------------------------------------------ 7. ICC flow: working-day deadlines, optional conciliation, checklist-free; anti-ragging checklist and FIR marker
  perform pg_temp._as(uc);
  st := (select id from desk.ticket_stage where ticket_id = t_icc and completed_at is null);
  nx := desk.case_decide(st, null);                                        -- received
  nx := desk.case_decide(nx, 'sent', 'Copy sent to the respondent on the day.', 2);   -- copy_respondent, quorum is 2 for the ICC here
  reset role;
  if extract(isodow from (select due_at at time zone 'Asia/Kolkata' from desk.ticket_stage where id = nx)) >= 6 then raise exception 'FAIL 7: working-day deadline lands on a weekend'; end if;
  if (select due_at from desk.ticket_stage where id = nx) < now() + interval '12 days' then raise exception 'FAIL 7: 10 working days is under two weeks'; end if;
  perform pg_temp._as(uc);
  nx := desk.case_decide(nx, 'reply_received', 'Reply received.', 2);       -- reply -> conciliation (optional)
  nx := desk.case_decide(nx, 'not_attempted', 'Complainant did not ask for conciliation.', 2);
  reset role;
  if (select step_key from desk.ticket_stage where id = nx) <> 'inquiry' then raise exception 'FAIL 7: inquiry not next'; end if;
  -- anti-ragging: an anonymous complaint; checklist required
  insert into desk.ticket (org_id, subject, description, kind, requester_name) values (o1, 'Ragging report', 'Details', 'grievance', 'Anonymous') returning id into t_conf;
  perform desk._case_begin(t_conf, w_ar, (select id from desk.committee where org_id = o1 and kind = 'anti_ragging'));
  perform set_config('request.jwt.claims', '', true);
  insert into desk.committee_member (org_id, committee_id, user_id, name, role) select o1, committee_id, uc, 'Chair Person', 'chair' from desk.ticket where id = t_conf;
  -- on a confidential case even the agent-owned steps are done by the chair or secretary (a plain agent is not on the case team)
  perform pg_temp._as(ua);
  begin perform desk.case_decide((select id from desk.ticket_stage where ticket_id = t_conf and completed_at is null), null); raise exception 'FAIL 7: plain agent acted on a confidential case';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform pg_temp._as(uc); nx := desk.case_decide((select id from desk.ticket_stage where ticket_id = t_conf and completed_at is null), null);
  nx := desk.case_decide(nx, 'action_recorded', 'Squad took statements.', 3); nx := desk.case_decide(nx, 'action_taken', 'Suspension for two weeks.', 3); reset role;
  perform pg_temp._as(uc);
  begin perform desk.case_decide(nx, 'reported', 'Reported', null, '{"head": true}'::jsonb); raise exception 'FAIL 7: checklist not enforced'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  -- FIR item is not required while the marker is off
  if (select (c->>'required')::boolean from desk.ticket_stage s, jsonb_array_elements(s.checklist) c where s.id = nx and c->>'key' = 'fir') then raise exception 'FAIL 7: FIR required while marker off'; end if;
  reset role;
  perform pg_temp._as(uc);
  nx := desk.case_decide(nx, 'reported', 'Reported to the head and authorities.', null, '{"head": true, "authorities": true}'::jsonb);
  reset role;
  if nx is not null or (select status from desk.ticket where id = t_conf) <> 'closed' then raise exception 'FAIL 7: anti-ragging case did not close'; end if;

  -- timeline rule edits: new effective-dated row, verified flag is the admin's statement, the rule changes the next deadline
  perform pg_temp._as(ug);
  perform desk.statute_rule_set(o1, 'anti_ragging', 'fir_marker', 1, 'calendar', true, true, 'Counsel confirmed on test day');
  perform desk.statute_rule_set(o1, 'generic_committee', 'review', 7, 'calendar', false, true, 'Own policy', current_date);
  reset role;
  if (select days from desk.statute_rule where org_id = o1 and template_key = 'generic_committee' and step_key = 'review' and effective_from = current_date) <> 7 then raise exception 'FAIL 7: rule edit'; end if;
  insert into desk.ticket (org_id, subject, description, kind, requester_name) values (o1, 'Generic', 'd', 'grievance', 'S') returning id into t_conf;
  perform desk._case_begin(t_conf, w_gen, null);
  perform pg_temp._as(ua); nx := desk.case_decide((select id from desk.ticket_stage where ticket_id = t_conf and completed_at is null), null); reset role;
  if (select due_at from desk.ticket_stage where id = nx) > now() + interval '8 days' then raise exception 'FAIL 7: edited rule not applied'; end if;

  -- ------------------------------------------------------------ 8. sweep, public disclosure, case file, retention
  update desk.ticket_stage set due_at = now() - interval '1 day' where ticket_id = t_icc and completed_at is null;
  select desk.statutory_sweep() into n;
  if n < 1 or (select overdue_at from desk.ticket_stage where ticket_id = t_icc and completed_at is null) is null then raise exception 'FAIL 8: sweep'; end if;
  j := desk.public_committees(v_code);
  if jsonb_array_length(j->'committees') <> 2 then raise exception 'FAIL 8: public committees %', j; end if;
  if j::text like '%Member Three%' or j::text not like '%Chair Person%' then raise exception 'FAIL 8: public disclosure ignores per-member toggle'; end if;
  perform pg_temp._as(uc);
  j := desk.case_file(t_icc);
  if jsonb_array_length(j->'stages') < 4 or jsonb_array_length(j->'messages') <> 1 or j->>'committee' is null then raise exception 'FAIL 8: case file'; end if;
  reset role;
  if not exists (select 1 from desk.case_event where ticket_id = t_icc and kind = 'exported') or not exists (select 1 from desk.access_event where org_id = o1 and action = 'export' and entity = 'case_file') then raise exception 'FAIL 8: export not logged'; end if;
  -- retention: closed long ago -> redacted, not deleted
  update desk.ticket set status = 'closed' where id = t_sg;
  update desk.ticket set closed_at = now() - interval '6 years' where id = t_sg;
  select desk.retention_sweep() into n;
  if n < 1 then raise exception 'FAIL 8: retention swept nothing'; end if;
  if (select subject from desk.ticket where id = t_sg) <> '[Redacted]' or (select redacted_at from desk.ticket where id = t_sg) is null
     or exists (select 1 from desk.ticket_stage where ticket_id = t_sg and reasons is not null and reasons <> '[Redacted]') then raise exception 'FAIL 8: redaction'; end if;
  if not exists (select 1 from desk.ticket_stage where ticket_id = t_sg and decision is not null) then raise exception 'FAIL 8: redaction removed the decision outcome'; end if;
  if (select subject from desk.ticket where id = t_icc) = '[Redacted]' then raise exception 'FAIL 8: open case redacted'; end if;

  -- ------------------------------------------------------------ 9. audit trail on every new table
  select string_agg(c.relname, ', ') into missing from pg_class c
   where c.relnamespace = 'desk'::regnamespace and c.relname in ('committee', 'committee_member', 'workflow', 'workflow_step', 'statute_rule', 'case_setting', 'ticket_stage', 'case_event',
                                                                  'committee_recusal', 'case_member', 'break_glass')
     and not exists (select 1 from pg_trigger g where g.tgrelid = c.oid and not g.tgisinternal and g.tgname = 'audit_change');
  if missing is not null then raise exception 'FAIL 9: no audit trigger on %', missing; end if;
  -- helpers are not callable by users
  if has_function_privilege('authenticated', 'desk._case_begin(bigint,bigint,bigint)', 'execute') or has_function_privilege('authenticated', 'desk._case_complete(bigint,text,text,uuid,integer,jsonb,boolean)', 'execute')
     or has_function_privilege('authenticated', 'desk.case_appeal_by_token(uuid,text)', 'execute') or has_function_privilege('authenticated', 'desk.retention_sweep()', 'execute')
     or has_function_privilege('anon', 'desk.case_decide(bigint,text,text,integer,jsonb)', 'execute') then raise exception 'FAIL 9: function grants'; end if;
  -- ------------------------------------------------------------ 10. through package B's ticket type, committee self-add, notes by committee members, hooks, trail
  -- a portal ticket of a statutory type arrives routed, confidential when the workflow is, with its first stage open
  insert into desk.ticket_type (org_id, name, kind, confidential, workflow_id) values (o1, 'Test POSH complaint', 'grievance', false, w_icc) returning id into n;
  insert into desk.ticket (org_id, subject, description, kind, requester_name, type_id) values (o1, 'Via type', 'Typed details', 'grievance', 'Complainant', n) returning id into t_conf;
  if not (select confidential from desk.ticket where id = t_conf) or (select committee_id from desk.ticket where id = t_conf) is distinct from c_icc
     or (select count(*) from desk.ticket_stage where ticket_id = t_conf and completed_at is null) <> 1 then raise exception 'FAIL 10: ticket type did not route the case'; end if;
  perform pg_temp._as(uadm);
  select count(*) into n from desk.ticket where id = t_conf; if n <> 0 then raise exception 'FAIL 10: admin sees a ticket created through the type'; end if;
  reset role;
  -- a desk admin cannot put himself on a committee (and so cannot read its cases)
  perform pg_temp._as(uadm);
  begin insert into desk.committee_member (org_id, committee_id, user_id, name, role) values (o1, c_icc, uadm, 'Admin Two', 'member'); raise exception 'FAIL 10: admin added himself to a committee';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  select count(*) into n from desk.ticket where id = t_icc; if n <> 0 then raise exception 'FAIL 10: admin reads after trying to join'; end if;
  reset role;
  -- committee members (no ticket-work access) post notes and read them; a formal notice is flagged for the requester; an outsider cannot
  perform pg_temp._as(uc);
  n := desk.case_post(t_conf, 'Internal note by the chair', true, false);
  n := desk.case_post(t_conf, 'We have received your complaint and will contact you.', false, true);
  select count(*) into n from desk.message where ticket_id = t_conf; if n <> 2 then raise exception 'FAIL 10: chair cannot read own notes (%)', n; end if;
  reset role;
  perform pg_temp._as(ua);
  begin perform desk.case_post(t_conf, 'Agent note into a hidden case', true, false); raise exception 'FAIL 10: agent posted on a hidden case';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  select count(*) into n from desk.message where ticket_id = t_conf; if n <> 0 then raise exception 'FAIL 10: agent reads hidden messages'; end if;
  begin perform desk.agent_reply(t_conf, 'Agent reply into a hidden case'); raise exception 'FAIL 10: agent_reply reached a hidden case';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  -- observers read but do not write
  perform pg_temp._as(uc); perform desk.case_member_add(t_conf, uv, 'observer', 'Observer for the audit of the process'); reset role;
  perform pg_temp._as(uv);
  select count(*) into n from desk.message where ticket_id = t_conf; if n <> 2 then raise exception 'FAIL 10: observer cannot read the case (%)', n; end if;
  begin perform desk.case_post(t_conf, 'Observer trying to write', true, false); raise exception 'FAIL 10: observer wrote'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  -- B's tracker hook: the server sees stages of any ticket; a signed-in outsider sees none
  perform set_config('request.jwt.claims', '', true);
  if jsonb_array_length(desk._public_stages(t_conf)) <> 7 then raise exception 'FAIL 10: public stages for the server'; end if;
  perform pg_temp._as(ux);
  if jsonb_array_length(desk._public_stages(t_conf)) <> 0 then raise exception 'FAIL 10: public stages leak to an outsider'; end if;
  reset role;
  -- a table created later with a ticket_id is covered at once (when the database has the event trigger)
  if exists (select 1 from pg_event_trigger where evtname = 'desk_autocover') then
    create table desk._probe_d (id bigint generated always as identity primary key, org_id uuid not null, ticket_id bigint);
    if not exists (select 1 from pg_policies where schemaname = 'desk' and tablename = '_probe_d' and policyname = 'case_gate_select') then raise exception 'FAIL 10: new table not covered'; end if;
    drop table desk._probe_d;
  else
    raise notice 'NOTE: no event trigger here; later migrations must end with select desk.cover_ticket_tables()';
  end if;
  -- the access log and the audit trail (both readable by the owner and desk admins) hold no case content
  if exists (select 1 from desk.access_event where org_id = o1 and (coalesce(label, '') || coalesce(reason, '') || coalesce(detail::text, '')) ilike any (array['%ICC complaint%', '%Private details%', '%Via type%']) and action <> 'break_glass') then
    raise exception 'FAIL 10: access log holds case content'; end if;
  if exists (select 1 from desk.access_event where org_id = o1 and label ilike any (array['%ICC complaint%', '%Via type%'])) then raise exception 'FAIL 10: access log label holds the subject'; end if;
  if exists (select 1 from desk.audit_event a where a.org_id = o1 and a.entity not in ('workflow_step') and (coalesce(a.label, '') || coalesce(a.old_data::text, '') || coalesce(a.new_data::text, '') || coalesce(a.diff::text, '') || coalesce(a.detail::text, ''))
        ilike any (array['%ICC complaint%', '%Private details%', '%Typed details%', '%Copy sent to the respondent%', '%reply_received%', '%not_attempted%', '%my relative%', '%Squad took statements%', '%established%'])) then
    raise exception 'FAIL 10: audit trail holds case content'; end if;
  raise notice 'ALL DESK D TESTS PASSED';
end $$;
