-- Self-test for 0421 (Ops G: unit heads manage their own unit's staff; university-level read-only roll-up). Rolled back.
begin;
create or replace function pg_temp.act_as(p_user uuid, p_email text, p_slug text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated', 'email', p_email)::text, true),
         set_config('request.headers', json_build_object('x-campustwin-school', p_slug)::text, true);
$$;
do $$
declare
  v_uni bigint; v_slug text := 'sample-opsg-uni-a'; v_slug2 text := 'sample-opsg-uni-b'; v_a bigint; v_b bigint;
  u_wh uuid := gen_random_uuid(); u_co uuid := gen_random_uuid(); u_x uuid := gen_random_uuid(); u_chief uuid := gen_random_uuid();
  u_uni uuid := gen_random_uuid(); u_central uuid := gen_random_uuid(); u_plain uuid := gen_random_uuid();
  s_wh bigint; s_co bigint; s_x bigint; s_y bigint; s_chief bigint; s_uni bigint; s_central bigint; s_plain bigint;
  h1 bigint; h2 bigint; blk bigint; v_row bigint; v_co_row bigint; v_t bigint; j jsonb; n int;
begin
  insert into public.university (name, slug) values ('Sample — Ops G University', 'sample-opsg-uni') returning id into v_uni;
  insert into public.school (name, slug, is_sample, university_id, institution_type) values ('Sample — Ops G campus A', v_slug, true, v_uni, 'college') returning id into v_a;
  insert into public.school (name, slug, is_sample, university_id, institution_type) values ('Sample — Ops G campus B', v_slug2, true, v_uni, 'college') returning id into v_b;
  insert into public.staff (school_id, full_name, email, role) values (v_a, 'QA Warden H1', 'qa-opsg-wh@example.com', 'support') returning id into s_wh;
  insert into public.staff (school_id, full_name, email, role) values (v_a, 'QA Co-warden H1', 'qa-opsg-co@example.com', 'support') returning id into s_co;
  insert into public.staff (school_id, full_name, email, role) values (v_a, 'QA Helper X', 'qa-opsg-x@example.com', 'support') returning id into s_x;
  insert into public.staff (school_id, full_name, email, role) values (v_a, 'QA Helper Y', 'qa-opsg-y@example.com', 'support') returning id into s_y;
  insert into public.staff (school_id, full_name, email, role) values (v_a, 'QA Chief Warden', 'qa-opsg-cw@example.com', 'support') returning id into s_chief;
  insert into public.staff (school_id, full_name, email, role) values (v_a, 'QA University Facilities', 'qa-opsg-uf@example.com', 'support') returning id into s_uni;
  insert into public.staff (school_id, full_name, email, role) values (v_a, 'QA Central Admin', 'qa-opsg-ca@example.com', 'office') returning id into s_central;
  insert into public.staff (school_id, full_name, email, role) values (v_a, 'QA Plain', 'qa-opsg-pl@example.com', 'support') returning id into s_plain;
  insert into auth.users (id, email, aud, role) values
    (u_wh, 'qa-opsg-wh@example.com', 'authenticated', 'authenticated'), (u_co, 'qa-opsg-co@example.com', 'authenticated', 'authenticated'),
    (u_x, 'qa-opsg-x@example.com', 'authenticated', 'authenticated'), (u_chief, 'qa-opsg-cw@example.com', 'authenticated', 'authenticated'),
    (u_uni, 'qa-opsg-uf@example.com', 'authenticated', 'authenticated'), (u_central, 'qa-opsg-ca@example.com', 'authenticated', 'authenticated'),
    (u_plain, 'qa-opsg-pl@example.com', 'authenticated', 'authenticated');
  insert into public.profile (id, role, full_name, school_id, staff_id) values
    (u_wh, 'staff', 'QA Warden H1', v_a, s_wh), (u_co, 'staff', 'QA Co-warden H1', v_a, s_co), (u_x, 'staff', 'QA Helper X', v_a, s_x),
    (u_chief, 'staff', 'QA Chief Warden', v_a, s_chief), (u_uni, 'staff', 'QA University Facilities', v_a, s_uni), (u_plain, 'staff', 'QA Plain', v_a, s_plain);
  insert into public.profile (id, role, full_name, school_id, staff_id, university_id) values (u_central, 'staff', 'QA Central Admin', v_a, s_central, v_uni);
  insert into public.ops_unit (school_id, kind, name) values (v_a, 'hostel', 'QA Hostel 1') returning id into h1;
  insert into public.ops_unit (school_id, kind, name) values (v_a, 'hostel', 'QA Hostel 2') returning id into h2;
  insert into public.ops_unit (school_id, kind, name, parent_id) values (v_a, 'block', 'QA Block 1A', h1) returning id into blk;
  insert into public.ops_unit_staff (school_id, unit_id, staff_id, unit_role) values (v_a, h1, s_wh, 'head');
  insert into public.ops_unit_staff (school_id, unit_id, staff_id, unit_role) values (v_a, h1, s_co, 'head') returning id into v_co_row;
  insert into public.ops_role_grant (school_id, staff_id, role) values (v_a, s_chief, 'hostel_head');
  -- maintenance on both campuses, for the roll-up
  insert into public.ops_unit (school_id, kind, name) values (v_b, 'facility_zone', 'QA Zone B');
  insert into public.maintenance_request (school_id, unit_id, category, title) values
    (v_a, app.ops_main_unit(v_a, 'facility_zone'), 'electrical', 'QA light out'),
    (v_b, (select id from public.ops_unit where school_id = v_b and name = 'QA Zone B'), 'plumbing', 'QA tap leaks'),
    (v_b, (select id from public.ops_unit where school_id = v_b and name = 'QA Zone B'), 'plumbing', 'QA tap leaks again');
  -- a university-scope Facilities Manager position held at campus A
  insert into public.position_title (school_id, name, access_type, scope_level) values (v_a, 'QA University Facilities Manager', 'facilities_head', 'university') returning id into v_t;
  insert into public.staff_position (school_id, staff_id, title_id, starts_on) values (v_a, s_uni, v_t, current_date - 1);

  ---------------------------------------------------------------- the warden of Hostel 1
  perform pg_temp.act_as(u_wh, 'qa-opsg-wh@example.com', v_slug); set local role authenticated;
  v_row := public.opsg_unit_staff_set(h1, s_x, 'staff');
  perform public.opsg_unit_staff_set(blk, s_y, 'viewer');
  if (select count(*) from public.opsg_staff_options(h1)) < 5 then raise exception 'FAIL unit head staff picker'; end if;
  if (select count(*) from public.opsg_staff_options(h2)) <> 0 then raise exception 'FAIL picker for another hostel'; end if;
  begin perform public.opsg_unit_staff_set(h1, s_wh, 'staff'); raise exception 'FAIL warden gave herself access';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform public.opsg_unit_staff_set(h1, s_y, 'head'); raise exception 'FAIL warden made someone in charge';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform public.opsg_unit_staff_set(h1, s_co, 'viewer'); raise exception 'FAIL warden changed the co-warden';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform public.opsg_unit_staff_set(h2, s_x, 'staff'); raise exception 'FAIL warden assigned on another hostel';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform public.ops_unit_staff_set(h1, s_y, 'staff'); raise exception 'FAIL A''s function let a unit head through';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform public.opsg_unit_staff_end(v_co_row, true); raise exception 'FAIL warden removed the co-warden';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform public.opsg_unit_staff_end(v_row, true);
  if public.opsg_university_overview() is not null then raise exception 'FAIL a warden sees the university roll-up'; end if;
  reset role;
  if exists (select 1 from public.ops_unit_staff where id = v_row) then raise exception 'FAIL row not removed'; end if;
  if (select count(*) from public.ops_audit where school_id = v_a and action like 'unit_staff_%by_unit_head') <> 3 then raise exception 'FAIL unit head changes not audited'; end if;

  ---------------------------------------------------------------- helper X (not in charge) cannot assign
  perform pg_temp.act_as(u_x, 'qa-opsg-x@example.com', v_slug); set local role authenticated;
  begin perform public.opsg_unit_staff_set(h1, s_y, 'staff'); raise exception 'FAIL plain staff assigned';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;

  ---------------------------------------------------------------- the chief warden (area head) goes through A's rules, may make heads
  perform pg_temp.act_as(u_chief, 'qa-opsg-cw@example.com', v_slug); set local role authenticated;
  perform public.opsg_unit_staff_set(h2, s_x, 'head');
  perform public.opsg_unit_staff_end(v_co_row, true);
  reset role;
  if exists (select 1 from public.ops_unit_staff where id = v_co_row) then raise exception 'FAIL chief warden could not remove'; end if;

  ---------------------------------------------------------------- university-level facilities head: both campuses, facilities + assets only
  perform pg_temp.act_as(u_uni, 'qa-opsg-uf@example.com', v_slug); set local role authenticated;
  j := public.opsg_university_overview();
  if j is null or jsonb_array_length(j -> 'campuses') <> 2 then raise exception 'FAIL university head roll-up %', j; end if;
  if (select (c ->> 'maintenance_open')::int from jsonb_array_elements(j -> 'campuses') c where (c ->> 'id')::bigint = v_b) <> 2 then raise exception 'FAIL campus B count %', j; end if;
  if (select c -> 'hostel_residents' from jsonb_array_elements(j -> 'campuses') c where (c ->> 'id')::bigint = v_a) <> 'null'::jsonb then raise exception 'FAIL hostel figures shown to a facilities head'; end if;
  if not (j -> 'areas') ? 'assets' or (j -> 'areas') ? 'hostel' then raise exception 'FAIL areas %', j -> 'areas'; end if;
  reset role;
  -- the central admin: every area
  perform pg_temp.act_as(u_central, 'qa-opsg-ca@example.com', v_slug); set local role authenticated;
  j := public.opsg_university_overview();
  if j is null or jsonb_array_length(j -> 'areas') <> 9 then raise exception 'FAIL central admin roll-up %', j; end if;
  reset role;
  -- someone with no Operations role
  perform pg_temp.act_as(u_plain, 'qa-opsg-pl@example.com', v_slug); set local role authenticated;
  if public.opsg_university_overview() is not null then raise exception 'FAIL plain staff sees the roll-up'; end if;
  reset role;
  raise notice 'test-0421 passed';
end $$;
rollback;
