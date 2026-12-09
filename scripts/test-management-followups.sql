-- Self-test for 0253 on Greenfield (8). Rolled back.
--  * before any Management, the office may make someone Management;
--  * after that, office and principal cannot give, take away or change the role; Management can;
--  * the last Management person cannot remove themselves; with two, one can step down;
--  * read-only functions admit Management; the overview has no staff numbers;
--  * tables made after 0249 carry the Management read rule.
begin;
do $$ declare mu uuid := gen_random_uuid(); m2u uuid := gen_random_uuid(); ou uuid := gen_random_uuid(); pu uuid := gen_random_uuid();
  v_m bigint; v_m2 bigint; v_o bigint; v_p bigint; v_t bigint; ok boolean; r jsonb; n int;
begin
  -- start clean: no Management at Greenfield inside this test
  update public.staff set role = 'office' where school_id = 8 and role = 'management';
  insert into auth.users (id, email, aud, role) values (mu, 'qa-mf-m@example.com', 'authenticated', 'authenticated'),
    (m2u, 'qa-mf-m2@example.com', 'authenticated', 'authenticated'), (ou, 'qa-mf-o@example.com', 'authenticated', 'authenticated'),
    (pu, 'qa-mf-p@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA MF Office', 'qa-mf-o@example.com', 'office') returning id into v_o;
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA MF Principal', 'qa-mf-p@example.com', 'principal') returning id into v_p;
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA MF Chair', 'qa-mf-m@example.com', 'subject_teacher') returning id into v_m;
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA MF Second', 'qa-mf-m2@example.com', 'subject_teacher') returning id into v_m2;
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA MF Teacher', null, 'subject_teacher') returning id into v_t;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (ou, 'staff', 'QA MF Office', 8, v_o), (pu, 'staff', 'QA MF Principal', 8, v_p),
    (mu, 'staff', 'QA MF Chair', 8, v_m), (m2u, 'staff', 'QA MF Second', 8, v_m2);

  -- no Management yet: the office makes the first one
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  update public.staff set role = 'management' where id = v_m;
  -- now the office cannot make another, nor take it away
  ok := false; begin update public.staff set role = 'management' where id = v_t; exception when others then ok := true; end;
  if not ok then raise exception 'FAIL office made a second Management person'; end if;
  ok := false; begin update public.staff set role = 'office' where id = v_m; exception when others then ok := true; end;
  if not ok then raise exception 'FAIL office removed Management'; end if;
  reset role;

  -- the principal cannot either
  perform set_config('request.jwt.claims', json_build_object('sub', pu, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin update public.staff set role = 'subject_teacher' where id = v_m; exception when others then ok := true; end;
  if not ok then raise exception 'FAIL principal removed Management'; end if;
  reset role;

  -- Management: cannot remove themselves while alone (checked in the database, with server rights for the write itself)
  perform set_config('request.jwt.claims', json_build_object('sub', mu, 'role', 'authenticated')::text, true);
  ok := false; begin update public.staff set role = 'subject_teacher' where id = v_m; exception when others then ok := sqlerrm like '%only Management person%'; end;
  if not ok then raise exception 'FAIL the last Management person removed themselves'; end if;
  -- adds a second (allowed for Management; the write itself is the office's job, so done here with server rights + their identity)
  update public.staff set role = 'management' where id = v_m2;
  -- now the first may step down
  update public.staff set role = 'subject_teacher' where id = v_m;
  if (select role from public.staff where id = v_m) <> 'subject_teacher' then raise exception 'FAIL step down'; end if;

  -- read-only functions admit Management; overview has no staff numbers
  perform set_config('request.jwt.claims', json_build_object('sub', m2u, 'role', 'authenticated')::text, true); set local role authenticated;
  r := public.management_overview();
  if r ? 'staff' then raise exception 'FAIL overview still carries staff numbers'; end if;
  if (r -> 'campuses') is not null and jsonb_typeof(r -> 'campuses') = 'array' and exists (select 1 from jsonb_array_elements(r -> 'campuses') c where c ? 'staff') then raise exception 'FAIL campus staff numbers'; end if;
  reset role;

  -- every table the app can read has the Management read rule
  select count(*) into n from pg_class c join pg_namespace ns on ns.oid = c.relnamespace
   where ns.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity and has_table_privilege('authenticated', c.oid, 'select')
     and not exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname and p.policyname = 'management_read');
  if n > 0 then raise exception 'FAIL % tables without the Management read rule', n; end if;
  -- no read-only reader left that admits principal/office but not Management
  select count(*) into n from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
   where ns.nspname = 'public' and p.provolatile in ('s', 'i') and p.prorettype <> 'boolean'::regtype
     and p.prosrc like '%app.is_admin_scope()%' and p.prosrc not like '%is_management%'
     -- not readers for Management: set-up and action helpers (0272 my_setup_roles, 0802 year_switch_check, 0810 talk_waiting moderation
     -- queue, 0699 my_announce_courses announce targets) and students' medicine log (0189/0260, nurse and office only)
     and p.proname not in ('my_setup_roles', 'year_switch_check', 'talk_waiting', 'my_announce_courses', 'medicine_due');
  if n > 0 then raise exception 'FAIL % readers still close Management out: %', n, (select string_agg(p.proname, ', ') from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
   where ns.nspname = 'public' and p.provolatile in ('s', 'i') and p.prorettype <> 'boolean'::regtype
     and p.prosrc like '%app.is_admin_scope()%' and p.prosrc not like '%is_management%'
     and p.proname not in ('my_setup_roles', 'year_switch_check', 'talk_waiting', 'my_announce_courses', 'medicine_due')); end if;

  raise notice 'management follow-ups OK';
end $$;
rollback;
