-- Self-test for 0425 (remaining Medium/Low findings). Rolled back. Key regressions: copy status, purchase self-approval,
-- stock-check head rule and duplicates, inventory_move forged fields, visitor column edits, own hall booking, hall
-- approval default, demo warden change, member cards scope.
begin;
create or replace function pg_temp.act_as(p_user uuid, p_email text, p_slug text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated', 'email', p_email)::text, true),
         set_config('request.headers', json_build_object('x-campustwin-school', p_slug)::text, true);
$$;
create or replace function pg_temp.mk(p_school bigint, p_name text, p_email text, p_role text default 'support') returns table (u uuid, s bigint) language plpgsql as $$
declare v_u uuid := gen_random_uuid(); v_s bigint;
begin
  insert into public.staff (school_id, full_name, email, role, employee_code) values (p_school, p_name, p_email, p_role::public.staff_role, upper(left(md5(p_email), 6))) returning id into v_s;
  insert into auth.users (id, email, aud, role) values (v_u, p_email, 'authenticated', 'authenticated');
  insert into public.profile (id, role, full_name, school_id, staff_id) values (v_u, 'staff', p_name, p_school, v_s);
  return query select v_u, v_s;
end $$;
do $$
declare
  v_slug text := 'sample-opsg-0425'; v_school bigint; lb record; sh record; ss record; zs record; dem record;
  v_lib bigint; v_book bigint; v_copy bigint; v_store bigint; v_item bigint; v_pr bigint; v_zone bigint; v_hall bigint; v_g bigint; v_vis bigint; j jsonb; v_h bigint;
begin
  insert into public.school (name, slug, is_sample) values ('Sample — Ops G 0425', v_slug, true) returning id into v_school;
  select * into lb from pg_temp.mk(v_school, 'QA Branch Staff', 'qa-opsg-25-lb@example.com');
  select * into sh from pg_temp.mk(v_school, 'QA Store Head', 'qa-opsg-25-sh@example.com');
  select * into ss from pg_temp.mk(v_school, 'QA Store Staff', 'qa-opsg-25-ss@example.com');
  select * into zs from pg_temp.mk(v_school, 'QA Zone Staff', 'qa-opsg-25-zs@example.com');
  select * into dem from pg_temp.mk(v_school, 'QA Demo Office', 'qa-opsg-25@x.kv.demo', 'office');
  insert into ops.ops_unit (school_id, kind, name) values (v_school, 'library', 'QA Lib') returning id into v_lib;
  insert into ops.ops_unit_staff (school_id, unit_id, staff_id, unit_role) values (v_school, v_lib, lb.s, 'staff');
  insert into ops.library_book (school_id, accession_no, title, author, category, copies_total, library_branch_id) values (v_school, 'QA-25', 'QA Chem', 'QA', 'Sci', 0, v_lib) returning id into v_book;
  insert into ops.library_copy (book_id, copy_no, barcode) values (v_book, 1, 'QA25-1') returning id into v_copy;
  insert into ops.library_copy (book_id, copy_no, barcode) values (v_book, 2, 'QA25-2');

  ---------------------------------------------------------------- D-M1 / D-M2
  perform pg_temp.act_as(lb.u, 'qa-opsg-25-lb@example.com', v_slug); set local role authenticated;
  begin update ops.library_copy set status = 'lost' where id = v_copy; raise exception 'FAIL D-M1 direct status write';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform public.opsg_lib_copy_status(v_copy, 'lost'); raise exception 'FAIL D-M1 staff marked lost';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform public.opsg_lib_copy_status(v_copy, 'repair', 'QA spine');
  if (select count(*) from public.opsg_lib_member_cards(v_lib, 'QA')) < 1 then raise exception 'FAIL member cards'; end if;
  reset role;
  update ops.library_copy set status = 'lost' where id = v_copy;
  update ops.library_copy set status = 'available' where id = v_copy;
  update ops.library_copy set status = 'lost' where id = v_copy;
  update ops.library_copy set status = 'available' where id = v_copy;
  if (select copies_total from ops.library_book where id = v_book) <> 2 then raise exception 'FAIL D-M2 count drifted to %', (select copies_total from ops.library_book where id = v_book); end if;

  ---------------------------------------------------------------- D-M3 / D-M4 / D-M5 stores
  insert into ops.ops_unit (school_id, kind, name) values (v_school, 'store', 'QA Store') returning id into v_store;
  insert into ops.ops_unit_staff (school_id, unit_id, staff_id, unit_role) values (v_school, v_store, sh.s, 'head'), (v_school, v_store, ss.s, 'staff');
  insert into ops.inventory_item (school_id, store_unit_id, name, unit, stock) values (v_school, v_store, 'QA Bulb', 'pcs', 0) returning id into v_item;
  -- 0850: store requests moved to ops.pur_request (the old table is a read-only archive); the head still cannot approve their own
  insert into ops.pur_setting (school_id, approvals_on) values (v_school, true) on conflict (school_id) do update set approvals_on = true;
  perform pg_temp.act_as(sh.u, 'qa-opsg-25-sh@example.com', v_slug); set local role authenticated;
  v_pr := public.pur_request_save(jsonb_build_object('store_unit_id', v_store, 'purpose', 'QA bulbs', 'lines', jsonb_build_array(jsonb_build_object('item_id', v_item, 'qty', 10))));
  perform public.pur_request_submit(v_pr);
  begin perform public.pur_request_decide(v_pr, 'approve'); raise exception 'FAIL D-M3 approved own request';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  if exists (select 1 from ops.pur_step where request_id = v_pr and decided_by = sh.s) then raise exception 'FAIL D-M3 head decided own request'; end if;
  perform pg_temp.act_as(ss.u, 'qa-opsg-25-ss@example.com', v_slug); set local role authenticated;
  begin update ops.pur_request_line set qty = 999 where request_id = v_pr; if found then raise exception 'FAIL D-M3 staff edited another''s request'; end if;
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin insert into ops.inventory_move (item_id, kind, qty, by_staff) values (v_item, 'received', 5, sh.s); raise exception 'FAIL D-M4 forged by_staff';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  insert into ops.inventory_move (item_id, kind, qty) values (v_item, 'received', 5);
  begin perform public.ops_inv_count(v_store, jsonb_build_array(jsonb_build_object('item_id', v_item, 'counted', '9'))); raise exception 'FAIL D-M5 staff posted a surplus';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform pg_temp.act_as(sh.u, 'qa-opsg-25-sh@example.com', v_slug); set local role authenticated;
  begin perform public.ops_inv_count(v_store, jsonb_build_array(jsonb_build_object('item_id', v_item, 'counted', '4'), jsonb_build_object('item_id', v_item, 'counted', '3'))); raise exception 'FAIL D-M5 duplicate lines';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;

  ---------------------------------------------------------------- D-M8 visitor edits
  insert into ops.ops_unit (school_id, kind, name) values (v_school, 'gate', 'QA Gate') returning id into v_g;
  insert into ops.ops_unit_staff (school_id, unit_id, staff_id, unit_role) values (v_school, v_g, ss.s, 'staff');
  insert into ops.visitor (school_id, name, ops_unit_id) values (v_school, 'QA Visitor', v_g) returning id into v_vis;
  perform pg_temp.act_as(ss.u, 'qa-opsg-25-ss@example.com', v_slug); set local role authenticated;
  begin update ops.visitor set name = 'Someone else' where id = v_vis; raise exception 'FAIL D-M8 visitor name rewritten';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  update ops.visitor set out_at = now() where id = v_vis;
  reset role;

  ---------------------------------------------------------------- E-M4 / E-L5
  insert into ops.ops_unit (school_id, kind, name) values (v_school, 'facility_zone', 'QA Zone') returning id into v_zone;
  insert into ops.ops_unit_staff (school_id, unit_id, staff_id, unit_role) values (v_school, v_zone, zs.s, 'staff');
  insert into ops.facility (school_id, zone_unit_id, name, kind) values (v_school, v_zone, 'QA Hall', 'hall') returning id into v_hall;
  if not (select needs_approval from ops.facility where id = v_hall) then raise exception 'FAIL E-L5 hall approval default'; end if;
  perform pg_temp.act_as(zs.u, 'qa-opsg-25-zs@example.com', v_slug); set local role authenticated;
  j := public.book_facility(v_hall, now() + interval '2 days', now() + interval '2 days 1 hour', 'QA own event');
  if j ->> 'status' <> 'requested' then raise exception 'FAIL E-M4 own hall booking approved'; end if;
  reset role;

  ---------------------------------------------------------------- L10 demo warden change
  insert into ops.hostel (school_id, name, kind) values (v_school, 'QA H', 'boys') returning id into v_h;
  perform pg_temp.act_as(dem.u, 'qa-opsg-25@x.kv.demo', v_slug);
  begin update ops.hostel set warden_staff_id = zs.s where id = v_h; raise exception 'FAIL L10 demo changed the warden';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform set_config('request.jwt.claims', '', true);
  raise notice 'test-0425 passed';
end $$;
rollback;
