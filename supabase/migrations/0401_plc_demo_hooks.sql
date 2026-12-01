-- Eternity Placement demo (0401, package A): one fictional engineering college's placement cell with nine demo logins, rebuilt every
-- night so it stays clean. Same pattern as Alumni 0373, Desk 0348, Finance 0326 and HR 0285. Idempotent.
--   * plc.demo_site          marks THE demo organisation (the only one the rebuild ever touches)
--   * plc.is_demo()          is the signed-in person a demo login (email ends @plc-demo.example.test)
--   * demo guard             demo logins cannot change sign-in, billing, roles or the organisation
--   * plc.demo_login_ok / plc.demo_flag / plc.demo_pending_token   the Worker's checks before a demo button signs in (service role only)
--   * plc.demo_rebuild()     wipes and rebuilds the demo organisation (database owner only; pg_cron nightly)
-- Logins (made by scripts/demo-placement.mjs, shared random password PLC_DEMO_PASSWORD in .env.tokens.local and as a Worker secret):
--   owner, head, coordinator, faculty, viewer, student, placed, recruiter, pending  @plc-demo.example.test
-- EXTENSION POINT for every package: after the base is built, the rebuild calls every function named
--   plc.demo_extend_<anything>(p_org uuid, p_users jsonb)   p_users = {"owner","head","coordinator","faculty","viewer","student","placed","recruiter","pending": uuid}
--   in name order (a failing one is reported in the result, never stops the rebuild). It runs as the database owner; act as a demo
--   login with plc._demo_as(user) so the real checks run, and end with plc._demo_as(null). Base data (plc.demo_extend_a, below):
--   settings, 60 students in four programmes through plc.import_students with claim codes, the demo student and placed student
--   claimed through plc.claim_my_record, five companies, the recruiter accepted through E's invitation and one invitation left pending.
--   Packages C, D and E add jobs, drives, applications, offers, policy, training in their own demo_extend_<pkg> functions.
-- Also: plc.console_raise_all (the console's "raise all invoices", left out of 0400b).
begin;

create table if not exists plc.demo_site (
  one           boolean primary key default true check (one),
  org_id        uuid not null,
  pending_token text
);
alter table plc.demo_site enable row level security;
revoke all on plc.demo_site from public, anon, authenticated;
grant select on plc.demo_site to service_role;
drop trigger if exists audit_change on plc.demo_site;
drop trigger if exists write_guard on plc.demo_site;

create or replace function plc.is_demo() returns boolean
language sql stable set search_path = '' as $$
  select coalesce(lower(auth.jwt() ->> 'email') like '%@plc-demo.example.test', false)
$$;
grant execute on function plc.is_demo() to authenticated, service_role;

create or replace function plc.demo_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  -- (a row written by another trigger, e.g. the membership a claimed record brings, is the system's doing, not the person's)
  if plc.is_demo() and pg_trigger_depth() <= 1 then raise exception 'This is a demo login, so this change is switched off.' using errcode = 'P0001'; end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
do $g$
declare t text;
begin
  foreach t in array array['core.membership', 'core.subscription', 'core.organisation', 'plc.role_grant', 'plc.invoice', 'plc.billing_event'] loop
    if to_regclass(t) is not null then
      execute format('drop trigger if exists plc_demo_guard on %s', t);
      execute format('create trigger plc_demo_guard before insert or update or delete on %s for each row execute function plc.demo_guard()', t);
    end if;
  end loop;
end $g$;

-- A demo login keeps its email and password, whoever asks.
create or replace function plc.demo_guard_auth_user() returns trigger
language plpgsql set search_path = '' as $$
begin
  if lower(old.email) like '%@plc-demo.example.test'
     and ((old.encrypted_password is not null and old.encrypted_password <> '' and new.encrypted_password is distinct from old.encrypted_password)
          or new.email is distinct from old.email) then
    raise exception 'Demo logins keep their password and email.';
  end if;
  return new;
end $$;
drop trigger if exists plc_demo_guard_auth_user on auth.users;
create trigger plc_demo_guard_auth_user before update of encrypted_password, email on auth.users for each row execute function plc.demo_guard_auth_user();
revoke all on function plc.demo_guard_auth_user(), plc.demo_guard() from public, anon, authenticated;

-- A demo login belongs to the demo organisation: a membership (office, student and recruiter logins all get one), or the pending invitation.
create or replace function plc.demo_login_ok(p_email text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare e text := lower(btrim(coalesce(p_email, ''))); v boolean := false;
begin
  if e not like '%@plc-demo.example.test' then return false; end if;
  if exists (select 1 from auth.users u join core.membership m on m.user_id = u.id and m.status = 'active' join plc.demo_site s on s.org_id = m.org_id where lower(u.email) = e) then return true; end if;
  if to_regclass('plc.recruiter_invite') is not null and exists (select 1 from auth.users u where lower(u.email) = e) then
    execute 'select exists (select 1 from plc.recruiter_invite i join plc.demo_site s on s.org_id = i.org_id where i.email = $1 and i.status = ''pending'')' into v using e;
  end if;
  return coalesce(v, false);
end $$;
revoke all on function plc.demo_login_ok(text) from public, anon, authenticated;
grant execute on function plc.demo_login_ok(text) to service_role;

create or replace function plc.demo_flag(p_email text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not plc.demo_login_ok(p_email) then return false; end if;
  update auth.users set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"demo": true}'::jsonb
   where lower(email) = lower(btrim(p_email)) and coalesce(raw_app_meta_data ->> 'demo', '') <> 'true';
  return true;
end $$;
revoke all on function plc.demo_flag(text) from public, anon, authenticated;
grant execute on function plc.demo_flag(text) to service_role;

-- ============================================================ helpers (database owner only)
create or replace function plc._demo_as(p_user uuid) returns void
language plpgsql set search_path = '' as $$
begin
  if p_user is null then perform set_config('request.jwt.claims', '', true);
  else perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated', 'email', (select u.email from auth.users u where u.id = p_user))::text, true);
  end if;
end $$;
revoke all on function plc._demo_as(uuid) from public, anon, authenticated, service_role;

-- Remove every row of one organisation (plc and core), table by table; triggers are switched off for the delete.
create or replace function plc._demo_wipe(p_org uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  execute 'set local session_replication_role = replica';
  delete from core.product_access where membership_id in (select m.id from core.membership m where m.org_id = p_org);
  for r in select n.nspname, c.relname
           from pg_class c join pg_namespace n on n.oid = c.relnamespace
           join pg_attribute a on a.attrelid = c.oid and a.attname = 'org_id' and not a.attisdropped
           where n.nspname in ('plc', 'core') and c.relkind in ('r', 'p') and not c.relispartition
             and not (n.nspname = 'plc' and c.relname = 'demo_site') and not (n.nspname = 'core' and c.relname = 'organisation') loop
    execute format('delete from %I.%I where org_id = $1', r.nspname, r.relname) using p_org;
  end loop;
  delete from core.organisation where id = p_org;
  execute 'set local session_replication_role = origin';
end $$;

create or replace function plc.demo_remove() returns void
language plpgsql security definer set search_path = '' as $$
declare v_site plc.demo_site;
begin
  if coalesce(nullif(current_setting('request.jwt.claims', true), ''), '') <> '' then raise exception 'Only the database owner can remove the demo'; end if;
  select * into v_site from plc.demo_site where one;
  if found then
    perform plc._demo_wipe(v_site.org_id);
    delete from plc.demo_site where one;
  end if;
end $$;
revoke all on function plc._demo_wipe(uuid), plc.demo_remove() from public, anon, authenticated, service_role;

-- ============================================================ the rebuild
create or replace function plc.demo_rebuild() returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare
  v_suffix constant text := '@plc-demo.example.test';
  keys constant text[] := array['owner', 'head', 'coordinator', 'faculty', 'viewer', 'student', 'placed', 'recruiter', 'pending'];
  o uuid; v_site plc.demo_site; v_plan uuid; v_users jsonb := '{}'::jsonb; k text; u uuid;
  r record; v_failed jsonb := '[]'::jsonb; v_ext int := 0;
begin
  if coalesce(nullif(current_setting('request.jwt.claims', true), ''), '') <> '' then raise exception 'Only the database owner can rebuild the demo'; end if;
  foreach k in array keys loop
    select id into u from auth.users where lower(email) = k || v_suffix;
    if u is null then
      if not exists (select 1 from plc.demo_site) then return null; end if;
      raise exception 'The demo logins are missing: run scripts/demo-placement.mjs first';
    end if;
    v_users := v_users || jsonb_build_object(k, u);
  end loop;

  select * into v_site from plc.demo_site where one;
  if found then o := v_site.org_id; perform plc._demo_wipe(o); update plc.demo_site set pending_token = null where one;
  else o := gen_random_uuid(); insert into plc.demo_site (org_id) values (o);
  end if;

  -- organisation, office people, plan (paid far ahead: the demo is never read-only and never billed)
  insert into core.organisation (id, name, kind, state, billing_email) values (o, 'Demo — Eternity Institute of Technology', 'college', 'Karnataka', 'owner' || v_suffix);
  insert into core.membership (org_id, user_id, role) values
    (o, (v_users ->> 'owner')::uuid, 'owner'), (o, (v_users ->> 'head')::uuid, 'member'), (o, (v_users ->> 'coordinator')::uuid, 'member'),
    (o, (v_users ->> 'faculty')::uuid, 'member'), (o, (v_users ->> 'viewer')::uuid, 'member');
  insert into core.product_access (membership_id, product_code) select m.id, 'placement' from core.membership m where m.org_id = o;
  select id into v_plan from core.plan where product_code = 'placement' and code = 'plc_large';
  insert into core.subscription (org_id, product_code, plan_id, status, started_at, current_period_end) values (o, 'placement', v_plan, 'active', now(), now() + interval '20 years');
  insert into plc.role_grant (org_id, user_id, role, scope) values
    (o, (v_users ->> 'owner')::uuid, 'tpo_head', '{}'), (o, (v_users ->> 'head')::uuid, 'tpo_head', '{}'),
    (o, (v_users ->> 'coordinator')::uuid, 'coordinator', '{}'),
    (o, (v_users ->> 'faculty')::uuid, 'faculty_coordinator', '{"departments":["Computer Science and Engineering"]}'),
    (o, (v_users ->> 'viewer')::uuid, 'viewer', '{}');
  insert into plc.settings (org_id, display_name, brand_name, org_kind, campuses, departments, contact_email, address, website)
  values (o, 'Eternity Institute of Technology, Training and Placement Cell', 'Demo — Eternity Institute of Technology', 'college', '{"Main campus"}',
          '{"Computer Science and Engineering","Electronics and Communication Engineering","Mechanical Engineering","Management Studies"}',
          'placements@eit.example.test', 'Eternity Institute of Technology, Outer Ring Road, Bengaluru 560103', 'https://eit.example.test');

  for r in select p.proname from pg_proc p where p.pronamespace = 'plc'::regnamespace and p.proname like 'demo\_extend\_%' and p.pronargs = 2 order by p.proname loop
    begin
      execute format('select plc.%I($1, $2)', r.proname) using o, v_users;
      v_ext := v_ext + 1;
    exception when others then
      v_failed := v_failed || jsonb_build_object('function', r.proname, 'error', sqlerrm);
    end;
    perform plc._demo_as(null);
  end loop;
  perform plc._demo_as(null);
  return jsonb_build_object('org', o, 'students', plc._student_count(o), 'extensions_run', v_ext, 'extensions_failed', v_failed);
end $fn$;
revoke all on function plc.demo_rebuild() from public, anon, authenticated, service_role;

-- ============================================================ base data: students, claim codes, companies, recruiter
create or replace function plc.demo_extend_a(p_org uuid, p_users jsonb) returns void
language plpgsql security definer set search_path = '' as $fn$
declare
  u_head uuid := (p_users ->> 'head')::uuid; u_stu uuid := (p_users ->> 'student')::uuid; u_placed uuid := (p_users ->> 'placed')::uuid;
  u_rec uuid := (p_users ->> 'recruiter')::uuid;
  firsts constant text[] := array['Aarav','Ananya','Rohit','Meera','Imran','Kavya','Arjun','Sana','Vikram','Lakshmi','Neha','Ramesh','Farah','Pradeep','Anita','Tanvi','Karan','Divya','Sanjay','Pooja'];
  lasts constant text[] := array['Rao','Menon','Sheikh','Iyer','Das','Khan','Joshi','Varma','Pillai','Kulkarni','Gupta','Siddiqui','Kumar','Bose','Shah'];
  progs constant text[] := array['B.Tech Computer Science','B.Tech Electronics','B.Tech Mechanical','MBA'];
  depts constant text[] := array['Computer Science and Engineering','Electronics and Communication Engineering','Mechanical Engineering','Management Studies'];
  v_rows jsonb; v_ids bigint[]; v_code_stu text; v_code_placed text; c1 bigint; j jsonb; i int;
begin
  -- 60 students through the real import (as the TPO head), the demo student and the placed student among them
  select jsonb_agg(jsonb_build_object(
           'roll_number', 'EIT' || (2026 + (g % 2)) || '-' || lpad(g::text, 4, '0'),
           'full_name', case g when 1 then 'Demo Student' when 2 then 'Demo Placed Student' else firsts[1 + (g % 20)] || ' ' || lasts[1 + ((g * 7) % 15)] end,
           'email', case g when 1 then 'student@plc-demo.example.test' when 2 then 'placed@plc-demo.example.test' else 'student' || g || '@example.test' end,
           'campus', 'Main campus', 'department', depts[1 + (g % 4)], 'programme', progs[1 + (g % 4)],
           'branch', case when g % 4 = 3 then 'Finance' else null end, 'batch_year', 2026 + (g % 2),
           'tenth_pct', 70 + (g * 7) % 28, 'twelfth_pct', 65 + (g * 11) % 33, 'cgpa', round((6.0 + ((g * 13) % 38) / 10.0)::numeric, 2),
           'active_backlogs', case when g % 11 = 0 then 1 else 0 end, 'history_backlogs', case when g % 7 = 0 then 1 else 0 end,
           'gap_months', case when g % 17 = 0 then 12 else 0 end, 'phone', '98' || lpad((20000000 + g * 7919)::text, 8, '0'),
           'source_ref', 'demo-' || g))
    into v_rows from generate_series(1, 60) g;
  -- the demo student is in Computer Science, batch 2027, eligible for most drives
  v_rows := jsonb_set(v_rows, '{1,cgpa}', '8.4'::jsonb);
  v_rows := jsonb_set(v_rows, '{1,department}', '"Computer Science and Engineering"'::jsonb);
  v_rows := jsonb_set(v_rows, '{1,programme}', '"B.Tech Computer Science"'::jsonb);
  perform plc._demo_as(u_head);
  perform plc.import_students(p_org, 'demo', v_rows);

  -- claim codes for every student; the two demo logins claim theirs through the real check
  select array_agg(s.id) into v_ids from plc.student s where s.org_id = p_org;
  for j in select to_jsonb(x) from plc.issue_claim_codes(p_org, v_ids) x loop
    if j ->> 'email' = 'student@plc-demo.example.test' then v_code_stu := j ->> 'code'; end if;
    if j ->> 'email' = 'placed@plc-demo.example.test' then v_code_placed := j ->> 'code'; end if;
  end loop;
  perform plc._demo_as(u_stu);
  perform plc.claim_my_record((select s.roll_number from plc.student s where s.org_id = p_org and s.email = 'student@plc-demo.example.test'), v_code_stu);
  perform plc._demo_as(u_placed);
  perform plc.claim_my_record((select s.roll_number from plc.student s where s.org_id = p_org and s.email = 'placed@plc-demo.example.test'), v_code_placed);

  -- five companies (made up), as the TPO head
  perform plc._demo_as(u_head);
  c1 := plc.company_save(p_org, null, '{"name":"Demo — Nimbus Software","sector":"IT services","size":"large","hq":"Bengaluru","tier":"dream","status":"active","website":"https://nimbus.example.test"}');
  perform plc.company_save(p_org, null, '{"name":"Demo — Kaveri Motors","sector":"Automotive","size":"enterprise","hq":"Chennai","tier":"regular","status":"active"}');
  perform plc.company_save(p_org, null, '{"name":"Demo — Deccan Analytics","sector":"Analytics","size":"medium","hq":"Hyderabad","tier":"super_dream","status":"invited"}');
  perform plc.company_save(p_org, null, '{"name":"Demo — Sahyadri Bank","sector":"Banking","size":"enterprise","hq":"Pune","tier":"regular","status":"prospect"}');
  perform plc.company_save(p_org, null, '{"name":"Demo — Coastal Circuits","sector":"Electronics","size":"medium","hq":"Mangaluru","tier":"regular","status":"prospect"}');

  -- the placed student (package D may replace this with a real accepted offer in its own demo hook)
  if to_regprocedure('plc.set_student_status(uuid,bigint,text,text)') is not null then
    perform plc.set_student_status(p_org, (select s.id from plc.student s where s.org_id = p_org and s.email = 'placed@plc-demo.example.test'), 'placed', 'Demo: offer accepted');
  end if;

  -- the recruiter (accepted through E's invitation) and a pending invitation whose link the demo button opens
  if to_regprocedure('plc.recruiter_invite_create(uuid,bigint,text,text,text)') is not null then
    j := plc.recruiter_invite_create(p_org, c1, 'recruiter@plc-demo.example.test', 'Demo Recruiter', 'company_admin');
    perform plc._demo_as(u_rec);
    perform plc.recruiter_invite_accept(j ->> 'token');
    perform plc._demo_as(u_head);
    j := plc.recruiter_invite_create(p_org, (select c.id from plc.company c where c.org_id = p_org and c.name = 'Demo — Deccan Analytics'), 'pending@plc-demo.example.test', 'Demo Invited Recruiter', 'member');
    update plc.demo_site set pending_token = j ->> 'token' where one;
  end if;
  perform plc._demo_as(null);
end $fn$;
revoke all on function plc.demo_extend_a(uuid, jsonb) from public, anon, authenticated, service_role;

-- The pending recruiter's demo button opens the invitation (the token exists only for the demo organisation).
create or replace function plc.demo_pending_token() returns text
language sql stable security definer set search_path = '' as $$ select pending_token from plc.demo_site where one $$;
revoke all on function plc.demo_pending_token() from public, anon, authenticated;
grant execute on function plc.demo_pending_token() to service_role;

-- ============================================================ console: raise every due invoice for a month
create or replace function plc.console_raise_all(p_month date default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare r record; v_n int := 0; v_month date := date_trunc('month', coalesce(p_month, plc.today()))::date;
begin
  perform plc._operator();
  for r in select s.org_id from core.subscription s
            where s.product_code = 'placement' and s.status in ('active', 'past_due', 'trial') and (s.status <> 'trial' or s.trial_ends_at <= now())
              and not exists (select 1 from plc.demo_site d where d.org_id = s.org_id)
              and not exists (select 1 from plc.invoice i where i.org_id = s.org_id and i.period_start = v_month and i.status <> 'void') loop
    if plc._raise_invoice(r.org_id, v_month) is not null then v_n := v_n + 1; end if;
  end loop;
  return v_n;
end $$;
revoke execute on function plc.console_raise_all(date) from public, anon;
grant execute on function plc.console_raise_all(date) to authenticated, service_role;

-- recruiter logins linked by E's functions get the membership too (the table exists now)
select plc.attach_link_member();

do $c$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'plc-demo-rebuild';
    perform cron.schedule('plc-demo-rebuild', '50 18 * * *', 'select plc.demo_rebuild();');
  end if;
end $c$;

notify pgrst, 'reload schema';
commit;
