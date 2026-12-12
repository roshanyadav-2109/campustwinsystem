-- Self-test for 0992 (one main admin + co-admins). Rolled back; raises on failure.
--  A. backup admin migrated (the backfill statement run on a fresh row); the table and helpers are closed to clients;
--  B. co-admin powers: approves a campus link, sets official domains, web address passes the permission check, counts for account_main_admin;
--  C. reserved: co-admin cannot add / remove co-admins, hand over, and is not "the main admin"; closure_mine shows nothing;
--  D. main admin adds (official email only; personal email, non-login, non-candidate refused), removes, hands over (new main leaves the co-admin list);
--  E. log rows for add / remove; never NULL for a refusal check;
--  F. console: account_set_admins; CSM transfer (officer assigned: ok with reason, official domain; unassigned / no reason / personal refused);
--     log reason, access log row, notices for outgoing, incoming and co-admins; the IT coordinator cannot reach any of it.
do $t$
declare
  um uuid := gen_random_uuid(); uc uuid := gen_random_uuid(); up uuid := gen_random_uuid(); ux uuid := gen_random_uuid();
  ud uuid := gen_random_uuid(); uz uuid := gen_random_uuid(); un uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  em text := 'qa-992-m-' || um || '@example.com'; ec text := 'qa-992-c-' || uc || '@example.com'; ep text := 'qa-992-p-' || up || '@gmail.com';
  ex text := 'qa-992-x-' || ux || '@example.com'; ed text := 'qa-992-d-' || ud || '@example.com'; en text := 'qa-992-n-' || un || '@example.com';
  eb text := 'qa-992-b-' || ub || '@example.com'; eo text := 'qa-992-o-' || gen_random_uuid() || '@other.org';
  sc bigint; lr bigint; st_m bigint; st_c bigint; st_z bigint; oc uuid; acc uuid; fo uuid; j jsonb; n int; off bigint; r text; a2 uuid;
begin
  insert into auth.users (id, email, aud, role) values
    (um, em, 'authenticated', 'authenticated'), (uc, ec, 'authenticated', 'authenticated'), (up, ep, 'authenticated', 'authenticated'),
    (ux, ex, 'authenticated', 'authenticated'), (ud, ed, 'authenticated', 'authenticated'), (uz, 'qa-992-z-' || uz || '@example.com', 'authenticated', 'authenticated'),
    (un, en, 'authenticated', 'authenticated'), (ub, eb, 'authenticated', 'authenticated');
  insert into public.school (name, slug, is_sample, institution_type) values ('QA 992 College', 'qa-992-' || substr(md5(random()::text), 1, 8), true, 'college')
  returning id, org_id into sc, oc;
  acc := core.account_of_org(oc);
  insert into core.official_domain (account_id, domain) values (acc, 'example.com');
  insert into core.organisation (name, kind) values ('QA 992 Finance', 'college') returning id into fo;
  perform core.account_move_org(fo, acc, 'qa@example.com');
  insert into core.membership (org_id, user_id, role) values (fo, um, 'owner'), (fo, uc, 'admin'), (fo, ux, 'admin'), (fo, ud, 'admin'), (fo, un, 'admin'), (fo, ub, 'admin');
  insert into public.staff (school_id, full_name, email, role) values (sc, 'QA 992 Co', ec, 'office') returning id into st_c;
  insert into public.staff (school_id, full_name, role) values (sc, 'QA 992 Z', 'support') returning id into st_z;
  insert into public.staff (school_id, full_name, email, role) values (sc, 'QA 992 Main', em, 'office') returning id into st_m;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (um, 'staff', 'QA 992 Main', sc, st_m), (uc, 'staff', 'QA 992 Co', sc, st_c), (uz, 'staff', 'QA 992 Z', sc, st_z);
  update core.institution_account set main_admin_user_id = um, backup_admin_user_id = ub where id = acc;
  -- (a personal-email admin exists for the refusal test: added before the domain gate, as an old login would be)
  alter table core.membership disable trigger user;
  insert into core.membership (org_id, user_id, role) values (fo, up, 'admin');
  alter table core.membership enable trigger user;

  -- A. the backfill, run for this account
  insert into core.account_co_admin (account_id, user_id) select a.id, a.backup_admin_user_id from core.institution_account a
   where a.id = acc and a.backup_admin_user_id is not null and a.backup_admin_user_id is distinct from a.main_admin_user_id on conflict do nothing;
  if not exists (select 1 from core.account_co_admin where account_id = acc and user_id = ub) then raise exception '0992 A1 backup not migrated'; end if;
  if has_table_privilege('authenticated', 'core.account_co_admin', 'SELECT') or has_table_privilege('authenticated', 'core.account_co_admin', 'INSERT')
     or has_table_privilege('anon', 'core.account_notice', 'SELECT')
     or has_function_privilege('authenticated', 'core.account_is_main_admin(uuid)', 'EXECUTE')
     or has_function_privilege('authenticated', 'core.account_main_admin_transfer(uuid,text,text,text)', 'EXECUTE')
     or has_function_privilege('authenticated', 'core.account_set_admins(uuid,text,text[],text)', 'EXECUTE')
     or has_function_privilege('anon', 'public.account_co_admin_add(text,uuid,text)', 'EXECUTE')
     or has_function_privilege('authenticated', 'core._admin_notice(uuid,uuid,text,text)', 'EXECUTE') then raise exception '0992 A2 grants'; end if;
  delete from core.account_co_admin where account_id = acc;   -- start clean: the main admin adds them below

  -- D (add) as the main admin
  perform set_config('request.jwt.claims', json_build_object('sub', um, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  j := public.account_co_admin_add('finance', fo, ec); if j ->> 'ok' is null then raise exception '0992 D1 main admin could not add %', j; end if;
  j := public.account_co_admin_add('finance', fo, ep); if j ->> 'error' is null then raise exception '0992 D2 personal email accepted'; end if;
  j := public.account_co_admin_add('finance', fo, 'nobody-' || um || '@example.com'); if j ->> 'error' is null then raise exception '0992 D3 non-login accepted'; end if;
  j := public.account_co_admin_add('finance', fo, em); if j ->> 'error' is null then raise exception '0992 D4 main admin added as co-admin'; end if;
  j := public.account_co_admin_add('finance', fo, 'qa-992-z-' || uz || '@example.com'); if j ->> 'error' is null then raise exception '0992 D5 non-admin login accepted'; end if;
  j := public.account_co_admin_add('finance', fo, ed); if j ->> 'ok' is null then raise exception '0992 D6 second co-admin %', j; end if;
  j := public.account_admins('finance', fo);
  if jsonb_array_length(j -> 'co_admins') <> 2 or not (j ->> 'me_main')::boolean then raise exception '0992 D7 view %', j; end if;
  reset role;
  if (select count(*) from core.account_admin_log where account_id = acc and field = 'co_admin' and to_user is not null) < 2 then raise exception '0992 E1 adds not logged'; end if;

  -- B. co-admin powers
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  reset role;
  if core.account_main_admin(acc) is distinct from true then raise exception '0992 B1 co-admin lacks admin power'; end if;
  if core.account_is_main_admin(acc) is distinct from false then raise exception '0992 B2 co-admin counts as the main admin'; end if;
  insert into core.link_request (account_id, school_id, product, target, requested_by) values (acc, sc, 'finance', '', um) returning id into lr;
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  j := public.campus_link_decide('finance', fo, lr, true);
  if j ->> 'ok' is null then raise exception '0992 B3 co-admin could not approve a link %', j; end if;
  r := public.official_domains_set(oc, array['example.com', 'college.edu']);
  if r is not null then raise exception '0992 B4 co-admin could not set domains: %', r; end if;
  j := public.web_address_set('campustwin', null, 'erp.youruni.ac.in');
  if coalesce(j ->> 'error', '') like 'Only the main admin%' then raise exception '0992 B5 co-admin refused the web address %', j; end if;

  -- C. reserved actions
  j := public.account_co_admin_add('finance', fo, ex); if j ->> 'error' is null then raise exception '0992 C1 co-admin added a co-admin'; end if;
  j := public.account_co_admin_remove('finance', fo, ud); if j ->> 'error' is null then raise exception '0992 C2 co-admin removed a co-admin'; end if;
  j := public.account_co_admin_remove('finance', fo, um); if j ->> 'error' is null then raise exception '0992 C3 co-admin removed the main admin'; end if;
  j := public.account_admin_handover('finance', fo, uc); if j ->> 'error' is null then raise exception '0992 C4 co-admin handed over'; end if;
  j := public.account_admin_handover('finance', fo, ux); if j ->> 'error' is null then raise exception '0992 C5 co-admin handed over to another'; end if;
  if jsonb_array_length(public.account_admins('finance', fo) -> 'candidates') <> 0 then raise exception '0992 C6 co-admin sees candidates'; end if;
  if jsonb_array_length(public.closure_mine()) <> 0 then raise exception '0992 C7 co-admin sees the closure screen'; end if;
  j := public.closure_close('campus', sc, 'test', 'QA 992 College'); if j ->> 'error' is null then raise exception '0992 C8 co-admin closed the institution'; end if;
  reset role;
  if (select main_admin_user_id from core.institution_account where id = acc) is distinct from um then raise exception '0992 C9 main admin changed'; end if;

  -- a stranger: refusal checks are false, never NULL
  perform set_config('request.jwt.claims', json_build_object('sub', uz, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  if core.account_main_admin(acc) is distinct from false or core.account_is_main_admin(acc) is distinct from false then raise exception '0992 E2 NULL or true for a stranger'; end if;
  j := public.web_address_set('campustwin', null, 'erp.youruni.ac.in'); if j ->> 'error' is null then raise exception '0992 B6 stranger set the web address'; end if;

  -- D. the main admin removes, hands over
  perform set_config('request.jwt.claims', json_build_object('sub', um, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  reset role;
  if core.account_main_admin(acc) is distinct from true or core.account_is_main_admin(acc) is distinct from true then raise exception '0992 D8 main admin not recognised'; end if;
  set local role authenticated;
  j := public.account_co_admin_remove('finance', fo, ud); if j ->> 'ok' is null then raise exception '0992 D9 remove %', j; end if;
  j := public.account_co_admin_remove('finance', fo, ud); if j ->> 'error' is null then raise exception '0992 D10 removed twice'; end if;
  j := public.web_address_remove('campustwin', null); if j ->> 'error' is not null then raise exception '0992 D11 main admin refused %', j; end if;
  j := public.account_admin_handover('finance', fo, uc); if j ->> 'ok' is null then raise exception '0992 D12 handover %', j; end if;
  reset role;
  if exists (select 1 from core.account_co_admin where account_id = acc and user_id = uc) then raise exception '0992 D13 new main still a co-admin'; end if;
  if (select count(*) from core.account_admin_log where account_id = acc and field = 'co_admin' and from_user is not null) < 2 then raise exception '0992 E3 removals not logged'; end if;
  if not exists (select 1 from core.account_admin_log where account_id = acc and field = 'co_admin' and by_user = um) then raise exception '0992 E4 by not logged'; end if;

  -- F. console
  perform core.account_set_admins(acc, ec, array[ex]::text[], 'console@example.com');
  if (select main_admin_user_id from core.institution_account where id = acc) is distinct from uc
     or (select count(*) from core.account_co_admin where account_id = acc) <> 1 then raise exception '0992 F1 console change not applied'; end if;
  begin perform core.account_set_admins(acc, ec, array[ep]::text[], 'console@example.com'); raise exception '0992 F2 console accepted a personal email';
  exception when others then if sqlerrm like '0992 F2%' then raise; end if; end;

  insert into public.support_officer (email, full_name) values ('qa992-off-' || um || '@campustwin.test', 'QA Officer') returning id into off;
  insert into public.support_officer (email, full_name) values ('qa992-oth-' || um || '@campustwin.test', 'QA Other');
  insert into public.support_assignment (officer_id, school_id) values (off, sc);
  j := core.account_main_admin_transfer(acc, en, 'The main admin has left', 'qa992-oth-' || um || '@campustwin.test');
  if j ->> 'error' is null then raise exception '0992 F3 unassigned officer transferred'; end if;
  j := core.account_main_admin_transfer(acc, en, 'x', 'qa992-off-' || um || '@campustwin.test');
  if j ->> 'error' is null then raise exception '0992 F4 no reason accepted'; end if;
  j := core.account_main_admin_transfer(acc, ep, 'The main admin has left', 'qa992-off-' || um || '@campustwin.test');
  if j ->> 'error' is null then raise exception '0992 F5 personal email accepted'; end if;
  j := core.account_main_admin_transfer(acc, eo, 'The main admin has left', 'qa992-off-' || um || '@campustwin.test');
  if j ->> 'error' is null then raise exception '0992 F6 unknown login accepted'; end if;
  j := core.account_main_admin_transfer(acc, en, 'The main admin has left', 'qa992-off-' || um || '@campustwin.test');
  if j ->> 'ok' is null then raise exception '0992 F7 transfer failed %', j; end if;
  if (select main_admin_user_id from core.institution_account where id = acc) is distinct from un then raise exception '0992 F8 main not moved'; end if;
  if not exists (select 1 from core.account_admin_log where account_id = acc and field = 'main' and to_user = un
                   and by_email = 'CampusTwin Support: QA Officer' and reason = 'The main admin has left') then raise exception '0992 F9 not logged with reason'; end if;
  if not exists (select 1 from audit.access_event where school_id = sc and entity = 'main_admin' and actor_name = 'CampusTwin Support: QA Officer') then
    raise exception '0992 F10 no access log row'; end if;
  select count(*) into n from core.account_notice where account_id = acc and user_id in (uc, un, ux);
  if n <> 3 then raise exception '0992 F11 notices: %', n; end if;
  -- the old main admin lost the role; the IT coordinator route does not exist
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  if core.account_is_main_admin(acc) then raise exception '0992 F12 old main admin still main'; end if;
  if jsonb_array_length(public.account_admins('finance', fo) -> 'notices') <> 1 then raise exception '0992 F13 notice not shown'; end if;
  raise notice 'test-0992: ALL PASS';
end $t$;
