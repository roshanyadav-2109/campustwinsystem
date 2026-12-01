-- Eternity Desk demo (0348): one fictional college with seven demo staff logins (one per role), rebuilt every night so it
-- stays clean. Same pattern as Finance 0326 and HR 0285. Requesters (students, parents, staff) never sign in to Desk, so
-- the demo has no requester login: the login page links the public request form and a sample tracking page instead.
--   * desk.demo_site         marks THE demo organisation (the only one the rebuild ever touches)
--   * desk.is_demo()         is the signed-in person a demo login (email ends @desk-demo.example.test)
--   * demo guard             demo logins cannot change sign-in, billing, roles or the organisation
--   * desk.demo_login_ok / desk.demo_flag   the Worker's checks before it signs a demo button in (service role only)
--   * desk.demo_rebuild()    wipes and rebuilds the demo organisation (database owner only; pg_cron nightly)
-- The seven logins are made by scripts/demo-desk.mjs (random shared password kept in .env.tokens.local and a Worker secret
-- DESK_DEMO_PASSWORD): owner, admin, lead, agent, committee, ombudsperson, viewer @desk-demo.example.test.
-- EXTENSION POINT for every package: after the base is built, the rebuild calls every function named
--   desk.demo_extend_<anything>(p_org uuid, p_users jsonb)   p_users = {"owner": uuid, "admin": uuid, "lead": uuid, "agent": uuid,
--                                                              "committee": uuid, "ombudsperson": uuid, "viewer": uuid}
-- in name order (a failing one is reported in the result, never stops the rebuild). The function runs as the database owner;
-- act as a demo login with desk._demo_as(user) so the real checks run, and end with desk._demo_as(null).
-- desk.demo_extend_a (below) makes the made-up college: teams, staff and student request types, and tickets in every state,
-- all through the real functions (install_starter, log_ticket, agent_reply, assign_ticket) as the right demo login.
begin;

create table if not exists desk.demo_site (
  one    boolean primary key default true check (one),
  org_id uuid not null
);
alter table desk.demo_site enable row level security;
revoke all on desk.demo_site from public, anon, authenticated;
grant select on desk.demo_site to service_role;

create or replace function desk.is_demo() returns boolean
language sql stable set search_path = '' as $$
  select coalesce(lower(auth.jwt() ->> 'email') like '%@desk-demo.example.test', false)
$$;
grant execute on function desk.is_demo() to authenticated, anon, service_role;

create or replace function desk.demo_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if desk.is_demo() then
    raise exception 'This is a demo login, so this change is switched off.' using errcode = 'P0001';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

do $g$
declare t text;
begin
  foreach t in array array['core.membership', 'core.subscription', 'core.organisation', 'desk.role_grant', 'desk.team', 'desk.invoice', 'desk.billing_event'] loop
    if to_regclass(t) is not null then
      execute format('drop trigger if exists desk_demo_guard on %s', t);
      execute format('create trigger desk_demo_guard before insert or update or delete on %s for each row execute function desk.demo_guard()', t);
    end if;
  end loop;
end $g$;

-- A demo login keeps its email and password, whoever asks (a direct call to the auth API too).
create or replace function desk.demo_guard_auth_user() returns trigger
language plpgsql set search_path = '' as $$
begin
  if lower(old.email) like '%@desk-demo.example.test'
     and ((old.encrypted_password is not null and old.encrypted_password <> '' and new.encrypted_password is distinct from old.encrypted_password)
          or new.email is distinct from old.email) then
    raise exception 'Demo logins keep their password and email.';
  end if;
  return new;
end $$;
drop trigger if exists desk_demo_guard_auth_user on auth.users;
create trigger desk_demo_guard_auth_user before update of encrypted_password, email on auth.users
  for each row execute function desk.demo_guard_auth_user();
revoke all on function desk.demo_guard_auth_user(), desk.demo_guard() from public, anon, authenticated;

create or replace function desk.demo_login_ok(p_email text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from auth.users u
    join core.membership m on m.user_id = u.id and m.status = 'active'
    join desk.demo_site s on s.org_id = m.org_id
    where lower(u.email) = lower(btrim(p_email)) and lower(u.email) like '%@desk-demo.example.test')
$$;
revoke all on function desk.demo_login_ok(text) from public, anon, authenticated;
grant execute on function desk.demo_login_ok(text) to service_role;

-- A demo login is marked in its app_metadata (only the server can write it); the sign-in checks then skip the second step.
create or replace function desk.demo_flag(p_email text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not desk.demo_login_ok(p_email) then return false; end if;
  update auth.users set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"demo": true}'::jsonb
   where lower(email) = lower(btrim(p_email)) and coalesce(raw_app_meta_data ->> 'demo', '') <> 'true';
  return true;
end $$;
revoke all on function desk.demo_flag(text) from public, anon, authenticated;
grant execute on function desk.demo_flag(text) to service_role;

-- The shared "set your password" / "reset 2-step" check (0293) refuses desk demo logins too (live definition patched in place).
do $p$
declare d text; d2 text;
begin
  d := pg_get_functiondef('core.app_person_access(text,uuid,uuid,text)'::regprocedure);
  if d not like '%desk-demo.example.test%' then
    d2 := replace(d, 'lower(u.email) like ''%@hr-demo.example.test''', '(lower(u.email) like ''%@hr-demo.example.test'' or lower(u.email) like ''%@desk-demo.example.test'')');
    if d2 = d then
      d2 := replace(d, 'u.raw_app_meta_data ->> ''demo'' = ''true''', 'lower(u.email) like ''%@desk-demo.example.test'' or u.raw_app_meta_data ->> ''demo'' = ''true''');
    end if;
    if d2 = d then raise exception 'person_access demo patch did not apply'; end if;
    execute d2;
  end if;
end $p$;

-- ============================================================ helpers (database owner only)
create or replace function desk._demo_as(p_user uuid) returns void
language plpgsql set search_path = '' as $$
begin
  if p_user is null then
    perform set_config('request.jwt.claims', '', true);
  else
    perform set_config('request.jwt.claims',
      json_build_object('sub', p_user, 'role', 'authenticated', 'email', (select u.email from auth.users u where u.id = p_user))::text, true);
  end if;
end $$;
revoke all on function desk._demo_as(uuid) from public, anon, authenticated, service_role;

-- Remove every row of one organisation (desk and core), table by table; triggers are switched off for the delete.
create or replace function desk._demo_wipe(p_org uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  execute 'set local session_replication_role = replica';
  delete from core.product_access where membership_id in (select m.id from core.membership m where m.org_id = p_org);
  for r in select n.nspname, c.relname
           from pg_class c join pg_namespace n on n.oid = c.relnamespace
           join pg_attribute a on a.attrelid = c.oid and a.attname = 'org_id' and not a.attisdropped
           where n.nspname in ('desk', 'core') and c.relkind in ('r', 'p') and not c.relispartition
             and not (n.nspname = 'desk' and c.relname = 'demo_site')
             and not (n.nspname = 'core' and c.relname = 'organisation') loop
    execute format('delete from %I.%I where org_id = $1', r.nspname, r.relname) using p_org;
  end loop;
  delete from core.organisation where id = p_org;
  execute 'set local session_replication_role = origin';
end $$;

create or replace function desk.demo_remove() returns void
language plpgsql security definer set search_path = '' as $$
declare v_site desk.demo_site;
begin
  if coalesce(nullif(current_setting('request.jwt.claims', true), ''), '') <> '' then
    raise exception 'Only the database owner can remove the demo';
  end if;
  select * into v_site from desk.demo_site where one;
  if found then
    perform desk._demo_wipe(v_site.org_id);
    delete from desk.demo_site where one;
  end if;
end $$;
revoke all on function desk._demo_wipe(uuid), desk.demo_remove() from public, anon, authenticated, service_role;

-- ============================================================ the rebuild
create or replace function desk.demo_rebuild() returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare
  v_suffix constant text := '@desk-demo.example.test';
  o uuid; v_site desk.demo_site; v_plan uuid; v_users jsonb;
  u_owner uuid; u_admin uuid; u_lead uuid; u_agent uuid; u_comm uuid; u_omb uuid; u_view uuid;
  r record; v_failed jsonb := '[]'::jsonb; v_ext int := 0;
begin
  if coalesce(nullif(current_setting('request.jwt.claims', true), ''), '') <> '' then
    raise exception 'Only the database owner can rebuild the demo';
  end if;
  select id into u_owner from auth.users where lower(email) = 'owner' || v_suffix;
  select id into u_admin from auth.users where lower(email) = 'admin' || v_suffix;
  select id into u_lead  from auth.users where lower(email) = 'lead' || v_suffix;
  select id into u_agent from auth.users where lower(email) = 'agent' || v_suffix;
  select id into u_comm  from auth.users where lower(email) = 'committee' || v_suffix;
  select id into u_omb   from auth.users where lower(email) = 'ombudsperson' || v_suffix;
  select id into u_view  from auth.users where lower(email) = 'viewer' || v_suffix;
  if u_owner is null or u_admin is null or u_lead is null or u_agent is null or u_comm is null or u_omb is null or u_view is null then
    if not exists (select 1 from desk.demo_site) and u_owner is null and u_admin is null then return null; end if;
    raise exception 'The demo logins are missing: run scripts/demo-desk.mjs first';
  end if;

  select * into v_site from desk.demo_site where one;
  if found then
    o := v_site.org_id;
    perform desk._demo_wipe(o);
  else
    o := gen_random_uuid();
    insert into desk.demo_site (org_id) values (o);
  end if;

  -- organisation, people with access, plan (paid far ahead: the demo is never read-only and never billed)
  insert into core.organisation (id, name, kind, state, billing_email)
  values (o, 'Demo — Eternity College', 'college', 'Karnataka', 'owner' || v_suffix);
  insert into core.membership (org_id, user_id, role) values
    (o, u_owner, 'owner'), (o, u_admin, 'member'), (o, u_lead, 'member'), (o, u_agent, 'member'), (o, u_comm, 'member'), (o, u_omb, 'member'), (o, u_view, 'member');
  insert into core.product_access (membership_id, product_code) select m.id, 'desk' from core.membership m where m.org_id = o;
  select id into v_plan from core.plan where code = 'desk_campus';
  insert into core.subscription (org_id, product_code, plan_id, status, started_at, current_period_end)
  values (o, 'desk', v_plan, 'active', now(), now() + interval '20 years');
  insert into desk.role_grant (org_id, user_id, role) values
    (o, u_admin, 'desk_admin'), (o, u_lead, 'team_lead'), (o, u_agent, 'agent'), (o, u_comm, 'committee_member'), (o, u_omb, 'ombudsperson'), (o, u_view, 'viewer');

  v_users := jsonb_build_object('owner', u_owner, 'admin', u_admin, 'lead', u_lead, 'agent', u_agent, 'committee', u_comm, 'ombudsperson', u_omb, 'viewer', u_view);

  -- the real set-up, as the owner
  perform desk._demo_as(u_owner);
  perform desk.setup(o);
  update desk.settings set display_name = 'Eternity College', brand_name = 'Demo — Eternity College', org_kind = 'college' where org_id = o;
  perform desk._demo_as(null);

  -- the made-up college (teams, request types, tickets), then every other package's demo content
  for r in select p.proname from pg_proc p where p.pronamespace = 'desk'::regnamespace and p.proname like 'demo\_extend\_%'
             and p.pronargs = 2 order by p.proname loop
    begin
      execute format('select desk.%I($1, $2)', r.proname) using o, v_users;
      v_ext := v_ext + 1;
    exception when others then
      v_failed := v_failed || jsonb_build_object('function', r.proname, 'error', sqlerrm);
    end;
    perform desk._demo_as(null);
  end loop;

  perform desk._demo_as(null);
  return jsonb_build_object('org', o, 'tickets', (select count(*) from desk.ticket where org_id = o),
                            'teams', (select count(*) from desk.role_grant where org_id = o), 'extensions_run', v_ext, 'extensions_failed', v_failed);
end $fn$;
revoke all on function desk.demo_rebuild() from public, anon, authenticated, service_role;

-- ============================================================ the college: teams, staff and student request types, tickets
create or replace function desk.demo_extend_a(p_org uuid, p_users jsonb) returns void
language plpgsql security definer set search_path = '' as $fn$
declare
  u_owner uuid := (p_users ->> 'owner')::uuid; u_admin uuid := (p_users ->> 'admin')::uuid; u_lead uuid := (p_users ->> 'lead')::uuid;
  u_agent uuid := (p_users ->> 'agent')::uuid;
  s record; v_id bigint; n int := 0; v_res jsonb; v_type bigint; v_team bigint; v_actor uuid;
begin
  -- teams and request types (staff and students): B's starter set, made by a desk admin
  perform desk._demo_as(u_admin);
  perform desk.install_starter(p_org);
  perform desk._demo_as(null);
  -- the lead leads every team, the agent works in the office teams, the admin helps in the registrar office
  update desk.team_unit set lead_user = u_lead where org_id = p_org;
  insert into desk.team_member (org_id, team_id, user_id)
    select p_org, t.id, u_lead from desk.team_unit t where t.org_id = p_org on conflict do nothing;
  insert into desk.team_member (org_id, team_id, user_id)
    select p_org, t.id, u_agent from desk.team_unit t
     where t.org_id = p_org and t.name in ('Registrar office', 'Accounts and fees', 'Examination cell', 'Hostel office', 'HR desk', 'Finance desk', 'IT desk') on conflict do nothing;
  insert into desk.team_member (org_id, team_id, user_id)
    select p_org, t.id, u_admin from desk.team_unit t where t.org_id = p_org and t.name = 'Registrar office' on conflict do nothing;

  -- tickets: (type, subject, text, requester, requester kind, priority, worked by, how far it got)
  for s in select * from (values
    ('Certificate or letter request', 'Bonafide certificate for passport application', 'I need a bonafide certificate for my passport application. Please issue it this week.', 'Ananya Rao', 'student', 'normal', 'agent', 'resolved', '{"document":"Bonafide certificate","student_id":"EC21-0142","purpose":"Passport application"}'),
    ('Certificate or letter request', 'Transfer certificate after course completion', 'I completed my course in May and need my transfer certificate.', 'Rohit Menon', 'student', 'low', 'agent', 'waiting', '{"document":"Transfer certificate","student_id":"EC19-0377"}'),
    ('Fee query', 'Second instalment paid but not shown', 'I paid the second instalment on 4 November through the portal but it still shows as due.', 'Meera Nair', 'student', 'high', 'agent', 'in_progress', '{"student_id":"EC22-0518","topic":"Amount due"}'),
    ('Fee query', 'Refund of excess hostel deposit', 'I was charged twice for the hostel deposit. Please refund one.', 'Imran Sheikh', 'student', 'normal', 'lead', 'open', '{"student_id":"EC22-0291","topic":"Refund"}'),
    ('Exam query', 'Hall ticket not available for semester 5', 'My hall ticket does not appear in the portal and the exam starts on Monday.', 'Kavya Iyer', 'student', 'urgent', 'agent', 'in_progress', '{"student_id":"EC20-0066","exam":"Semester 5 end-term"}'),
    ('Exam query', 'Re-evaluation request, Data Structures', 'I would like my Data Structures answer paper re-evaluated.', 'Arjun Das', 'student', 'normal', 'agent', 'open', '{"student_id":"EC21-0230","exam":"Semester 3 end-term","subject_code":"CS301"}'),
    ('Hostel request', 'Water heater not working in block B', 'The water heater in block B, room 214, has not worked for three days.', 'Sana Khan', 'student', 'high', 'agent', 'in_progress', '{"student_id":"EC22-0104","block":"Block B, room 214"}'),
    ('Hostel request', 'Leave of absence for a family function', 'I need leave from the hostel from 12 to 16 December.', 'Vikram Joshi', 'student', 'low', 'agent', 'resolved', '{"student_id":"EC21-0459"}'),
    ('HR query', 'Leave balance does not match my records', 'My casual leave balance shows 4 but I have taken only 3 days this year.', 'Dr. Suresh Pillai', 'staff', 'normal', 'agent', 'in_progress', '{"employee_id":"EMP-0112","topic":"Leave"}'),
    ('HR query', 'November payslip not received', 'I have not received my November payslip by email.', 'Lakshmi Varma', 'staff', 'high', 'agent', 'resolved', '{"employee_id":"EMP-0238","topic":"Salary or payslip"}'),
    ('Staff letter or ID card', 'Experience letter for a visa application', 'Please issue an experience letter for my visa application.', 'Prof. Neha Kulkarni', 'staff', 'normal', 'agent', 'open', '{"employee_id":"EMP-0071","what":"Experience letter"}'),
    ('Reimbursement or vendor query', 'Conference travel claim pending for six weeks', 'My travel claim for the November conference is still pending.', 'Dr. Ramesh Gupta', 'staff', 'normal', 'lead', 'waiting', '{"reference":"TR-2291","amount":18400}'),
    ('IT support', 'Wi-Fi drops every few minutes in the library', 'Wi-Fi in the library reading hall disconnects every few minutes since Monday.', 'Farah Siddiqui', 'staff', 'high', 'agent', 'in_progress', '{"where":"Library reading hall","impact":"Work is slow"}'),
    ('IT support', 'Cannot sign in to the staff email account', 'My staff email says the password is wrong after the reset.', 'Pradeep Kumar', 'staff', 'urgent', 'agent', 'resolved', '{"where":"Physics department","impact":"Cannot work at all"}'),
    ('Facilities and maintenance', 'Projector in room 305 flickers', 'The projector in room 305 flickers and switches off during lectures.', 'Dr. Anita Bose', 'staff', 'normal', 'lead', 'open', '{"location":"Block C, room 305"}'),
    ('Complaint', 'Cafeteria hygiene', 'The cafeteria counter was not clean at lunch on Tuesday. Please look into it.', 'Tanvi Shah', 'student', 'normal', 'lead', 'open', '{"student_id":"EC21-0388"}')
  ) as v(type_name, subject, body, who, kind, prio, worker, stage, ans) loop
    select id, default_team_id into v_type, v_team from desk.ticket_type where org_id = p_org and name = s.type_name;
    if v_type is null then continue; end if;
    v_actor := case s.worker when 'lead' then u_lead else u_agent end;
    perform desk._demo_as(v_actor);
    v_res := desk.log_ticket(p_org, jsonb_build_object('subject', s.subject, 'description', s.body, 'type_id', v_type, 'priority', s.prio, 'answers', s.ans::jsonb,
               'requester', jsonb_build_object('name', s.who, 'email', lower(replace(replace(s.who, '. ', '.'), ' ', '.')) || '@example.test', 'kind', s.kind),
               'created_at', (now() - make_interval(days => 1 + (n * 2) % 9, hours => (n * 5) % 7))));
    v_id := (v_res ->> 'id')::bigint;
    n := n + 1;
    perform desk.assign_ticket(v_id, v_team, case when s.stage = 'open' and n % 2 = 0 then null else v_actor end, null);
    if s.stage in ('in_progress', 'waiting', 'resolved') then
      perform desk.agent_reply(v_id, 'Thank you for writing. We are looking into this and will update you soon.', false, 'in_progress');
      perform desk.agent_reply(v_id, 'Checked with the department; waiting for their confirmation.', true);
    end if;
    if s.stage = 'waiting' then
      perform desk.agent_reply(v_id, 'Could you please send us the supporting document so we can proceed?', false, 'waiting');
    elsif s.stage = 'resolved' then
      perform desk.agent_reply(v_id, 'This is done. Please tell us if anything is still missing.', false, 'resolved');
    end if;
    perform desk._demo_as(null);
  end loop;
end $fn$;
revoke all on function desk.demo_extend_a(uuid, jsonb) from public, anon, authenticated, service_role;

-- nightly, just after midnight in India
do $c$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'desk-demo-rebuild';
    perform cron.schedule('desk-demo-rebuild', '45 18 * * *', 'select desk.demo_rebuild();');
  end if;
end $c$;

notify pgrst, 'reload schema';
commit;
