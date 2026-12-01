-- Self-test for 0314 (Eternity Operations unit and scope model) on a throwaway campus "Sample — ops". Rolled back.
-- Core acceptance: the warden of Hostel A cannot read Hostel B (units, rooms, passes, my_hostels) and cannot change
-- access; the chief warden sees both; management reads but never writes; a teacher has no Operations role at all.
begin;
create or replace function pg_temp.act_as(p_user uuid, p_email text, p_slug text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated', 'email', p_email)::text, true),
         set_config('request.headers', json_build_object('x-campustwin-school', p_slug)::text, true);
$$;
do $$
declare
  v_slug text := 'sample-ops-a-selftest'; v_school bigint; v_other bigint;
  u_wa uuid := gen_random_uuid(); u_wb uuid := gen_random_uuid(); u_chief uuid := gen_random_uuid(); u_office uuid := gen_random_uuid();
  u_mgmt uuid := gen_random_uuid(); u_teacher uuid := gen_random_uuid(); u_prin uuid := gen_random_uuid();
  s_wa bigint; s_wb bigint; s_chief bigint; s_office bigint; s_mgmt bigint; s_teacher bigint; s_prin bigint; s_left bigint;
  h_a bigint; h_b bigint; un_a bigint; un_b bigint; un_blk bigint; un_lib bigint; v_stu bigint; v bigint; n int; ok boolean; j jsonb; arr bigint[];
begin
  insert into public.school (name, slug, is_sample) values ('Sample — ops', v_slug, true) returning id into v_school;
  insert into public.school (name, slug, is_sample) values ('Sample — ops other', v_slug || '-x', true) returning id into v_other;
  insert into public.staff (school_id, full_name, email, role) values (v_school, 'QA Warden A', 'qa-ops-wa@example.com', 'support') returning id into s_wa;
  insert into public.staff (school_id, full_name, email, role) values (v_school, 'QA Warden B', 'qa-ops-wb@example.com', 'support') returning id into s_wb;
  insert into public.staff (school_id, full_name, email, role) values (v_school, 'QA Chief Warden', 'qa-ops-cw@example.com', 'support') returning id into s_chief;
  insert into public.staff (school_id, full_name, email, role) values (v_school, 'QA Office', 'qa-ops-of@example.com', 'office') returning id into s_office;
  insert into public.staff (school_id, full_name, email, role) values (v_school, 'QA Management', 'qa-ops-mg@example.com', 'management') returning id into s_mgmt;
  insert into public.staff (school_id, full_name, email, role) values (v_school, 'QA Teacher', 'qa-ops-t@example.com', 'subject_teacher') returning id into s_teacher;
  insert into public.staff (school_id, full_name, email, role) values (v_school, 'QA Principal', 'qa-ops-p@example.com', 'principal') returning id into s_prin;
  insert into public.staff (school_id, full_name, email, role, left_on) values (v_school, 'QA Left', 'qa-ops-l@example.com', 'support', current_date - 3) returning id into s_left;
  insert into auth.users (id, email, aud, role) values
    (u_wa, 'qa-ops-wa@example.com', 'authenticated', 'authenticated'), (u_wb, 'qa-ops-wb@example.com', 'authenticated', 'authenticated'),
    (u_chief, 'qa-ops-cw@example.com', 'authenticated', 'authenticated'), (u_office, 'qa-ops-of@example.com', 'authenticated', 'authenticated'),
    (u_mgmt, 'qa-ops-mg@example.com', 'authenticated', 'authenticated'), (u_teacher, 'qa-ops-t@example.com', 'authenticated', 'authenticated'),
    (u_prin, 'qa-ops-p@example.com', 'authenticated', 'authenticated');
  insert into public.profile (id, role, full_name, school_id, staff_id) values
    (u_wa, 'staff', 'QA Warden A', v_school, s_wa), (u_wb, 'staff', 'QA Warden B', v_school, s_wb), (u_chief, 'staff', 'QA Chief Warden', v_school, s_chief),
    (u_office, 'staff', 'QA Office', v_school, s_office), (u_mgmt, 'staff', 'QA Management', v_school, s_mgmt),
    (u_teacher, 'staff', 'QA Teacher', v_school, s_teacher), (u_prin, 'staff', 'QA Principal', v_school, s_prin);

  -- CampusTwin hostels: the triggers make their units and mirror the wardens as heads
  insert into public.hostel (school_id, name, kind, warden_staff_id) values (v_school, 'Boys Hostel A', 'boys', s_wa) returning id into h_a;
  insert into public.hostel (school_id, name, kind, warden_staff_id) values (v_school, 'Boys Hostel B', 'boys', s_wb) returning id into h_b;
  select id into un_a from public.ops_unit where school_id = v_school and kind = 'hostel' and legacy_ref = h_a;
  select id into un_b from public.ops_unit where school_id = v_school and kind = 'hostel' and legacy_ref = h_b;
  if un_a is null or un_b is null then raise exception 'FAIL hostel units not made'; end if;
  if not exists (select 1 from public.ops_unit_staff where unit_id = un_a and staff_id = s_wa and unit_role = 'head' and legacy) then raise exception 'FAIL warden A head row'; end if;
  insert into public.ops_unit (school_id, kind, name, parent_id) values (v_school, 'block', 'Block A1', un_a) returning id into un_blk;
  insert into public.hostel_room (school_id, hostel_id, name, beds) values (v_school, h_a, 'A101', 2), (v_school, h_b, 'B101', 2);
  insert into public.student (school_id, admission_no, full_name) values (v_school, 'QA-OPS-1', 'QA Boarder B') returning id into v_stu;
  insert into public.hostel_pass (school_id, student_id, hostel_id, kind, reason, out_at, back_by)
  values (v_school, v_stu, h_b, 'outing', 'Visiting a relative in town', now(), now() + interval '2 hours');
  insert into public.ops_role_grant (school_id, staff_id, role) values (v_school, s_chief, 'hostel_head');
  insert into public.hostel_pass (school_id, student_id, hostel_id, kind, reason, out_at, back_by)
  values (v_school, v_stu, h_a, 'outing', 'Visiting a relative in town', now() - interval '1 day', now() - interval '20 hours');

  -- one-level parents only, same area, same campus
  begin insert into public.ops_unit (school_id, kind, name, parent_id) values (v_school, 'block', 'Block deep', un_blk); raise exception 'FAIL two levels accepted';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin insert into public.ops_unit (school_id, kind, name, parent_id) values (v_school, 'store', 'Hostel store', un_a); raise exception 'FAIL cross-area parent accepted';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin insert into public.ops_unit_staff (unit_id, staff_id, unit_role, school_id) values (un_a, (select id from public.staff where school_id <> v_school limit 1), 'staff', v_school);
    raise exception 'FAIL staff of another campus accepted';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;

  ---------------------------------------------------------------- warden A: only Hostel A (and its block)
  perform pg_temp.act_as(u_wa, 'qa-ops-wa@example.com', v_slug); set local role authenticated;
  if public.current_school_id() is distinct from v_school then raise exception 'FAIL header did not choose the campus'; end if;
  if app.ops_in_unit(un_b) then raise exception 'FAIL warden A is in Hostel B'; end if;
  if not app.ops_in_unit(un_a, 'head') or not app.ops_in_unit(un_blk, 'staff') then raise exception 'FAIL warden A not head of A and its block'; end if;
  if array(select app.my_ops_units('hostel')) <> array[un_a] then raise exception 'FAIL my_ops_units(hostel) = %', array(select app.my_ops_units('hostel')); end if;
  if (select count(*) from public.ops_unit where id = un_b) <> 0 then raise exception 'FAIL warden A reads the Hostel B unit'; end if;
  if (select count(*) from public.ops_unit where id in (un_a, un_blk)) <> 2 then raise exception 'FAIL warden A cannot read own units'; end if;
  if (select count(*) from public.ops_unit_staff where unit_id = un_b) <> 0 then raise exception 'FAIL warden A reads Hostel B staff'; end if;
  if (select count(*) from public.hostel_room where hostel_id = h_b) <> 0 then raise exception 'FAIL warden A reads Hostel B rooms'; end if;
  if (select count(*) from public.hostel_pass where hostel_id = h_b) <> 0 then raise exception 'FAIL warden A reads Hostel B passes'; end if;
  if (select count(*) from public.hostel_pass where hostel_id = h_a) <> 1 then raise exception 'FAIL warden A cannot read Hostel A passes'; end if;
  if exists (select 1 from public.my_hostels() where id = h_b) or not exists (select 1 from public.my_hostels() where id = h_a) then raise exception 'FAIL my_hostels scope'; end if;
  if not ('unit_staff' = any(app.ops_roles())) then raise exception 'FAIL warden A roles %', app.ops_roles(); end if;
  j := public.ops_nav();
  if jsonb_array_length(j -> 'units') <> 2 or (j ->> 'read_only')::boolean or (j ->> 'admin')::boolean then raise exception 'FAIL warden A nav %', j; end if;
  if (select count(*) from public.ops_role_grant) <> 0 then raise exception 'FAIL warden A reads other people''s grants'; end if;
  if jsonb_array_length(public.ops_my_institutions()) <> 1 then raise exception 'FAIL institutions %', public.ops_my_institutions(); end if;
  begin perform public.ops_unit_staff_set(un_b, s_wa, 'staff'); raise exception 'FAIL warden A gave herself Hostel B';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform public.ops_unit_save(null, 'hostel', 'Rogue hostel'); raise exception 'FAIL warden A made a unit';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin insert into public.ops_unit (school_id, kind, name) values (v_school, 'gate', 'Direct insert'); raise exception 'FAIL direct table insert allowed';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform app.ops_audit_write('hostel', un_a, 'x', 'x', 'x'); raise exception 'FAIL session can write the audit trail';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;

  ---------------------------------------------------------------- chief warden: every hostel, can staff them, not other areas
  perform pg_temp.act_as(u_chief, 'qa-ops-cw@example.com', v_slug); set local role authenticated;
  if not (app.ops_in_unit(un_a, 'staff') and app.ops_in_unit(un_b, 'staff') and app.ops_in_unit(un_blk)) then raise exception 'FAIL chief warden does not see every hostel'; end if;
  if app.ops_manages('transport') or not app.ops_manages('hostel') then raise exception 'FAIL chief warden areas %', app.ops_head_areas(true); end if;
  v := public.ops_unit_staff_set(un_b, s_wb, 'staff');
  begin perform public.ops_unit_staff_set(un_a, s_chief, 'head'); raise exception 'FAIL self-assignment allowed';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform public.ops_unit_staff_set(un_a, s_left, 'staff'); raise exception 'FAIL staff who left accepted';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform public.ops_unit_save(null, 'library', 'Chief library'); raise exception 'FAIL chief warden made a library';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform public.ops_grant_set(s_wa, 'hostel_head'); raise exception 'FAIL chief warden gave a head role';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform public.ops_unit_staff_end((select id from public.ops_unit_staff where unit_id = un_a and legacy)); raise exception 'FAIL legacy warden row ended in Ops';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform public.ops_unit_staff_end(v);  -- starts today, so it is removed
  if exists (select 1 from public.ops_unit_staff where id = v) then raise exception 'FAIL end of a row starting today'; end if;
  reset role;

  ---------------------------------------------------------------- office: admin of everything
  perform pg_temp.act_as(u_office, 'qa-ops-of@example.com', v_slug); set local role authenticated;
  if not app.ops_admin() or not app.ops_manages('transport') or not app.ops_manages('library') then raise exception 'FAIL office not admin'; end if;
  un_lib := public.ops_unit_save(null, 'library', 'Branch Library', 'BR');
  perform public.ops_unit_staff_set(un_lib, s_wb, 'staff');
  v := public.ops_grant_set(s_chief, 'mess_head');
  begin perform public.ops_unit_save(un_a, 'hostel', 'Renamed A'); raise exception 'FAIL hostel unit renamed in Ops';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform public.ops_unit_save(null, 'library', 'Branch Library'); raise exception 'FAIL duplicate unit name';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  if (select count(*) from public.ops_unit where school_id = v_school) < 4 then raise exception 'FAIL office cannot read all units'; end if;
  reset role;
  -- the same office as a demo login: access changes are switched off
  perform pg_temp.act_as(u_office, 'qa-ops-of@x.kv.demo', v_slug); set local role authenticated;
  begin perform public.ops_unit_save(null, 'gate', 'Demo gate'); raise exception 'FAIL demo login changed units';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;

  ---------------------------------------------------------------- warden B: own hostel + the branch library, not Hostel A
  perform pg_temp.act_as(u_wb, 'qa-ops-wb@example.com', v_slug); set local role authenticated;
  arr := app.my_ops_unit_ids('viewer');
  if not (un_b = any(arr) and un_lib = any(arr)) or un_a = any(arr) or un_blk = any(arr) then raise exception 'FAIL warden B units %', arr; end if;
  if app.ops_in_unit(un_lib, 'head') then raise exception 'FAIL staff counted as head'; end if;
  reset role;

  ---------------------------------------------------------------- management reads all, writes nothing; principal keeps today's split
  perform pg_temp.act_as(u_mgmt, 'qa-ops-mg@example.com', v_slug); set local role authenticated;
  if not app.ops_head('hostel') or app.ops_manages('hostel') or app.ops_in_unit(un_a, 'staff') or not app.ops_in_unit(un_a) then raise exception 'FAIL management scope'; end if;
  if not (public.ops_nav() ->> 'read_only')::boolean then raise exception 'FAIL management not read-only'; end if;
  begin perform public.ops_unit_save(null, 'gate', 'Mgmt gate'); raise exception 'FAIL management made a unit';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform pg_temp.act_as(u_prin, 'qa-ops-p@example.com', v_slug); set local role authenticated;
  if app.ops_manages('transport') or app.ops_manages('library') or not app.ops_manages('hostel') or not app.ops_head('transport') then raise exception 'FAIL principal split %', app.ops_head_areas(true); end if;
  reset role;

  ---------------------------------------------------------------- a teacher has no Operations role and sees no unit
  perform pg_temp.act_as(u_teacher, 'qa-ops-t@example.com', v_slug); set local role authenticated;
  if cardinality(app.ops_roles()) <> 0 or cardinality(app.my_ops_unit_ids()) <> 0 then raise exception 'FAIL teacher has Operations access'; end if;
  if (select count(*) from public.ops_unit) <> 0 then raise exception 'FAIL teacher reads units'; end if;
  if jsonb_array_length(public.ops_nav() -> 'roles') <> 0 then raise exception 'FAIL teacher nav roles'; end if;
  reset role;
  -- another campus's header is ignored when the person is not a member there
  perform pg_temp.act_as(u_wa, 'qa-ops-wa@example.com', v_slug || '-x'); set local role authenticated;
  if public.current_school_id() is distinct from v_school then raise exception 'FAIL header to a foreign campus was honoured'; end if;
  reset role;

  ---------------------------------------------------------------- CampusTwin hostel changes follow into Ops
  update public.hostel set warden_staff_id = s_wa where id = h_b;
  if exists (select 1 from public.ops_unit_staff where unit_id = un_b and legacy and staff_id = s_wb)
     or not exists (select 1 from public.ops_unit_staff where unit_id = un_b and legacy and staff_id = s_wa) then raise exception 'FAIL warden mirror on change'; end if;
  update public.hostel set name = 'Boys Hostel B (new)' where id = h_b;
  if (select name from public.ops_unit where id = un_b) <> 'Boys Hostel B (new)' then raise exception 'FAIL hostel rename not mirrored'; end if;
  delete from public.hostel_pass where hostel_id = h_b;
  delete from public.hostel_room where hostel_id = h_b;
  delete from public.hostel where id = h_b;
  if (select active from public.ops_unit where id = un_b) then raise exception 'FAIL deleted hostel unit still active'; end if;
  -- Main units are made once per campus and kind
  if app.ops_main_unit(v_school, 'gate') <> app.ops_main_unit(v_school, 'gate') then raise exception 'FAIL main unit not stable'; end if;
  -- every Ops table has the change log, the demo guard (except the audit) and the tenant policy
  select count(*) into n from pg_trigger where tgname = 'trg_log_change' and tgrelid in ('public.ops_unit'::regclass, 'public.ops_unit_staff'::regclass, 'public.ops_role_grant'::regclass);
  if n <> 3 then raise exception 'FAIL change log triggers %', n; end if;
  select count(*) into n from pg_policies where policyname = 'tenant_isolation' and permissive = 'RESTRICTIVE' and tablename in ('ops_unit', 'ops_unit_staff', 'ops_role_grant', 'ops_audit');
  if n <> 4 then raise exception 'FAIL tenant policies %', n; end if;
  if has_function_privilege('anon', 'public.ops_nav()', 'execute') or has_function_privilege('authenticated', 'app._ops_my_grants()', 'execute')
     or has_function_privilege('authenticated', 'app.ops_audit_write(text, bigint, text, text, text, text, jsonb)', 'execute') then raise exception 'FAIL grants too wide'; end if;
  ---------------------------------------------------------------- stored-file clean-up queue
  perform pg_temp.act_as(u_wa, 'qa-ops-wa@example.com', v_slug); set local role authenticated;
  begin perform public.ops_file_note('ops/' || v_other || '/hostel/0/x.pdf'); raise exception 'FAIL another campus''s key queued';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform public.ops_file_note('ops/' || v_school || '/hostel/' || un_a || '/a.pdf', 'delete', 'test');
  if exists (select 1 from public.ops_file_due()) then raise exception 'FAIL unit staff can sweep'; end if;
  perform public.ops_file_note('ops/' || v_school || '/hostel/' || un_a || '/b.pdf', 'upload');
  perform public.ops_file_used('ops/' || v_school || '/hostel/' || un_a || '/b.pdf');
  begin perform count(*) from public.ops_file_purge; raise exception 'FAIL queue table readable';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform pg_temp.act_as(u_office, 'qa-ops-of@example.com', v_slug); set local role authenticated;
  if not exists (select 1 from public.ops_file_due() k where k = 'ops/' || v_school || '/hostel/' || un_a || '/a.pdf') then raise exception 'FAIL office does not see the due key'; end if;
  perform public.ops_file_done(array['ops/' || v_school || '/hostel/' || un_a || '/a.pdf'], '{}');
  reset role;
  if exists (select 1 from public.ops_file_purge where school_id = v_school) then raise exception 'FAIL done or used key still queued'; end if;
  raise notice '0314 ops scope ok';
end $$;
rollback;
