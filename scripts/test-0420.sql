-- Self-test for 0420 (Ops G: stock drawn only from stores the person may use) on a throwaway campus "Sample — stores link".
-- Rolled back. The mess draws only from its linked store; a technician only from the zone's linked store; links are made
-- from the store side only; a one-store campus is linked automatically; demo logins cannot change links.
begin;
create or replace function pg_temp.act_as(p_user uuid, p_email text, p_slug text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated', 'email', p_email)::text, true),
         set_config('request.headers', json_build_object('x-campustwin-school', p_slug)::text, true);
$$;
do $$
declare
  v_slug text := 'sample-opsg-stores-selftest'; v_school bigint; v_slug2 text := 'sample-opsg-stores-one'; v_school2 bigint;
  u_mess uuid := gen_random_uuid(); u_tech uuid := gen_random_uuid(); u_sh uuid := gen_random_uuid(); u_demo uuid := gen_random_uuid();
  s_mess bigint; s_tech bigint; s_sh bigint; s_demo bigint;
  st_mess bigint; st_central bigint; v_mess bigint; v_zone bigint; it_m bigint; it_c bigint; v_wo bigint; n int; v bigint; v_store2 bigint; v_mess2 bigint;
begin
  insert into public.school (name, slug, is_sample) values ('Sample — stores link', v_slug, true) returning id into v_school;
  insert into public.staff (school_id, full_name, email, role) values (v_school, 'QA Mess Manager', 'qa-opsg-mm@example.com', 'support') returning id into s_mess;
  insert into public.staff (school_id, full_name, email, role) values (v_school, 'QA Technician', 'qa-opsg-te@example.com', 'support') returning id into s_tech;
  insert into public.staff (school_id, full_name, email, role) values (v_school, 'QA Central Store Head', 'qa-opsg-sh@example.com', 'support') returning id into s_sh;
  insert into public.staff (school_id, full_name, email, role) values (v_school, 'QA Demo Head', 'qa-opsg-demo@x.kv.demo', 'support') returning id into s_demo;
  insert into auth.users (id, email, aud, role) values
    (u_mess, 'qa-opsg-mm@example.com', 'authenticated', 'authenticated'), (u_tech, 'qa-opsg-te@example.com', 'authenticated', 'authenticated'),
    (u_sh, 'qa-opsg-sh@example.com', 'authenticated', 'authenticated'), (u_demo, 'qa-opsg-demo@x.kv.demo', 'authenticated', 'authenticated');
  insert into public.profile (id, role, full_name, school_id, staff_id) values
    (u_mess, 'staff', 'QA Mess Manager', v_school, s_mess), (u_tech, 'staff', 'QA Technician', v_school, s_tech),
    (u_sh, 'staff', 'QA Central Store Head', v_school, s_sh), (u_demo, 'staff', 'QA Demo Head', v_school, s_demo);
  -- two stores: no automatic links
  insert into public.ops_unit (school_id, kind, name) values (v_school, 'store', 'QA Mess Store') returning id into st_mess;
  insert into public.ops_unit (school_id, kind, name) values (v_school, 'store', 'QA Central Store') returning id into st_central;
  insert into public.ops_unit (school_id, kind, name) values (v_school, 'mess', 'QA Mess') returning id into v_mess;
  insert into public.ops_unit (school_id, kind, name) values (v_school, 'facility_zone', 'QA Zone') returning id into v_zone;
  if exists (select 1 from public.ops_unit_store where school_id = v_school) then raise exception 'FAIL a two-store campus was linked automatically'; end if;
  insert into public.ops_unit_staff (school_id, unit_id, staff_id, unit_role) values
    (v_school, v_mess, s_mess, 'head'), (v_school, v_zone, s_tech, 'staff'), (v_school, st_central, s_sh, 'head'), (v_school, st_central, s_demo, 'head');
  insert into public.inventory_item (school_id, name, unit, store_unit_id, stock) values (v_school, 'QA Rice', 'kg', st_mess, 0) returning id into it_m;
  insert into public.inventory_item (school_id, name, unit, store_unit_id, stock) values (v_school, 'QA Fuse', 'pcs', st_central, 0) returning id into it_c;
  insert into public.inventory_move (school_id, item_id, kind, qty) values (v_school, it_m, 'received', 100), (v_school, it_c, 'received', 50);
  insert into public.ops_unit_store (school_id, unit_id, store_unit_id) values (v_school, v_mess, st_mess);

  ---------------------------------------------------------------- the mess manager: Mess Store yes, Central Store no
  perform pg_temp.act_as(u_mess, 'qa-opsg-mm@example.com', v_slug); set local role authenticated;
  perform public.ops_mess_stock_issue(v_mess, it_m, 5, 'QA lunch');
  reset role;
  if (select stock from public.inventory_item where id = it_m) is distinct from 95 then raise exception 'FAIL mess draw from linked store'; end if;
  if (select to_unit_id from public.inventory_move where item_id = it_m and kind = 'issued' order by id desc limit 1) is distinct from v_mess then raise exception 'FAIL move not tagged with the mess'; end if;
  set local role authenticated;
  begin perform public.ops_mess_stock_issue(v_mess, it_c, 1); raise exception 'FAIL mess drew from an unlinked store';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  if exists (select 1 from public.ops_mess_items() where item_id = it_c) or not exists (select 1 from public.ops_mess_items() where item_id = it_m) then raise exception 'FAIL ops_mess_items scope'; end if;
  if exists (select 1 from public.opsg_draw_items(v_mess) where item_id = it_c) or (select count(*) from public.opsg_draw_items(v_mess)) <> 1 then raise exception 'FAIL opsg_draw_items mess'; end if;
  if (select count(*) from public.opsg_draw_items(v_zone)) <> 0 then raise exception 'FAIL mess manager sees zone items'; end if;
  -- a mess head cannot link a store to their own mess
  begin perform public.opsg_store_link(st_central, v_mess, true); raise exception 'FAIL mess head linked a store';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin insert into public.ops_unit_store (school_id, unit_id, store_unit_id) values (v_school, v_mess, st_central); raise exception 'FAIL direct link insert';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;

  ---------------------------------------------------------------- the technician: nothing until the store head links the zone
  perform pg_temp.act_as(u_tech, 'qa-opsg-te@example.com', v_slug); set local role authenticated;
  v_wo := public.create_work_order(v_zone, 'QA fuse blown', 'electrical');
  begin perform public.work_order_issue_part(v_wo, it_c, 1); raise exception 'FAIL technician drew before the link';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  if (select count(*) from public.fac_store_items()) <> 0 then raise exception 'FAIL fac_store_items before the link'; end if;
  reset role;

  perform pg_temp.act_as(u_sh, 'qa-opsg-sh@example.com', v_slug); set local role authenticated;
  perform public.opsg_store_link(st_central, v_zone, true);
  -- the store head of Central cannot link the Mess Store
  begin perform public.opsg_store_link(st_mess, v_zone, true); raise exception 'FAIL Central head linked the Mess Store';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  if not exists (select 1 from public.ops_audit where school_id = v_school and action = 'store_link_added' and unit_id = st_central) then raise exception 'FAIL link not audited'; end if;

  perform pg_temp.act_as(u_tech, 'qa-opsg-te@example.com', v_slug); set local role authenticated;
  perform public.work_order_issue_part(v_wo, it_c, 2);
  reset role;
  if (select stock from public.inventory_item where id = it_c) is distinct from 48 then raise exception 'FAIL technician draw'; end if;
  set local role authenticated;
  begin perform public.work_order_issue_part(v_wo, it_m, 1); raise exception 'FAIL technician drew from the Mess Store';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  if (select count(*) from public.opsg_draw_items(null, v_wo)) <> 1 or (select store_id from public.opsg_draw_items(null, v_wo)) <> st_central then raise exception 'FAIL opsg_draw_items work order'; end if;
  if exists (select 1 from public.fac_store_items() where id = it_m) then raise exception 'FAIL fac_store_items shows the Mess Store'; end if;
  if (select count(*) from public.ops_unit_store) <> 1 then raise exception 'FAIL technician reads links of other units'; end if;
  reset role;

  ---------------------------------------------------------------- demo logins cannot change links
  perform pg_temp.act_as(u_demo, 'qa-opsg-demo@x.kv.demo', v_slug); set local role authenticated;
  begin perform public.opsg_store_link(st_central, v_mess, true); raise exception 'FAIL demo login linked a store';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;

  ---------------------------------------------------------------- unlink: the technician is refused again
  perform pg_temp.act_as(u_sh, 'qa-opsg-sh@example.com', v_slug); set local role authenticated;
  perform public.opsg_store_link(st_central, v_zone, false);
  reset role;
  perform pg_temp.act_as(u_tech, 'qa-opsg-te@example.com', v_slug); set local role authenticated;
  begin perform public.work_order_issue_part(v_wo, it_c, 1); raise exception 'FAIL technician drew after unlink';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;

  ---------------------------------------------------------------- a one-store campus links itself
  insert into public.school (name, slug, is_sample) values ('Sample — stores one', v_slug2, true) returning id into v_school2;
  insert into public.ops_unit (school_id, kind, name) values (v_school2, 'mess', 'QA Mess 2') returning id into v_mess2;
  insert into public.ops_unit (school_id, kind, name) values (v_school2, 'store', 'QA Only Store') returning id into v_store2;
  if not exists (select 1 from public.ops_unit_store where unit_id = v_mess2 and store_unit_id = v_store2) then raise exception 'FAIL first store not linked to the existing mess'; end if;
  insert into public.ops_unit (school_id, kind, name) values (v_school2, 'facility_zone', 'QA Zone 2') returning id into v;
  if not exists (select 1 from public.ops_unit_store where unit_id = v and store_unit_id = v_store2) then raise exception 'FAIL new zone not linked to the only store'; end if;
  insert into public.ops_unit (school_id, kind, name) values (v_school2, 'store', 'QA Second Store') returning id into n;
  if exists (select 1 from public.ops_unit_store where store_unit_id = n) then raise exception 'FAIL second store linked automatically'; end if;

  raise notice 'test-0420 passed';
end $$;
rollback;
