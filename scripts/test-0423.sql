-- Self-test for 0423 (ops-review1.md M4, L12, M7, M8, L8, D-L9). Rolled back.
begin;
create or replace function pg_temp.act_as(p_user uuid, p_email text, p_slug text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated', 'email', p_email)::text, true),
         set_config('request.headers', json_build_object('x-campustwin-school', p_slug)::text, true);
$$;
create or replace function pg_temp.mk(p_school bigint, p_name text, p_email text, p_role text default 'support') returns table (u uuid, s bigint) language plpgsql as $$
declare v_u uuid := gen_random_uuid(); v_s bigint;
begin
  insert into public.staff (school_id, full_name, email, role) values (p_school, p_name, p_email, p_role::public.staff_role) returning id into v_s;
  insert into auth.users (id, email, aud, role) values (v_u, p_email, 'authenticated', 'authenticated');
  insert into public.profile (id, role, full_name, school_id, staff_id) values (v_u, 'staff', p_name, p_school, v_s);
  return query select v_u, v_s;
end $$;
do $$
declare
  v_slug text := 'sample-opsg-0423'; v_school bigint; wa record; mg record; fd record;
  h_a bigint; h_b bigint; u_a bigint; u_b bigint; r_a bigint; r_b bigint; s_a bigint; s_b bigint; g bigint; v_vis bigint; j jsonb; i int; v_tok text := repeat('ab', 32);
begin
  insert into public.school (name, slug, is_sample) values ('Sample — Ops G 0423', v_slug, true) returning id into v_school;
  select * into wa from pg_temp.mk(v_school, 'QA Warden A', 'qa-opsg-23-wa@example.com');
  select * into mg from pg_temp.mk(v_school, 'QA Management', 'qa-opsg-23-mg@example.com', 'management');
  select * into fd from pg_temp.mk(v_school, 'QA Desk', 'qa-opsg-23-fd@example.com');
  insert into public.hostel (school_id, name, kind) values (v_school, 'QA H-A', 'boys') returning id into h_a;
  insert into public.hostel (school_id, name, kind) values (v_school, 'QA H-B', 'boys') returning id into h_b;
  select id into u_a from public.ops_unit where legacy_ref = h_a and kind = 'hostel';
  select id into u_b from public.ops_unit where legacy_ref = h_b and kind = 'hostel';
  insert into public.ops_unit_staff (school_id, unit_id, staff_id, unit_role) values (v_school, u_a, wa.s, 'head');
  insert into public.hostel_room (school_id, hostel_id, name, beds) values (v_school, h_a, 'A-101', 2) returning id into r_a;
  insert into public.hostel_room (school_id, hostel_id, name, beds) values (v_school, h_b, 'B-101', 2) returning id into r_b;
  insert into public.student (school_id, admission_no, full_name) values (v_school, 'QA-23-1', 'QA Resident A') returning id into s_a;
  insert into public.student (school_id, admission_no, full_name) values (v_school, 'QA-23-2', 'QA Resident B') returning id into s_b;
  insert into public.hostel_allocation (school_id, room_id, bed_no, student_id, from_date) values (v_school, r_a, 1, s_a, current_date - 10), (v_school, r_b, 1, s_b, current_date - 10);
  insert into public.hostel_complaint (school_id, unit_id, hostel_id, student_id, kind, title) values
    (v_school, u_a, h_a, s_a, 'discipline', 'QA late return'), (v_school, u_a, h_a, s_a, 'complaint', 'QA fan broken');

  ---------------------------------------------------------------- M8: warden A sees only Hostel A (set-based rules)
  perform pg_temp.act_as(wa.u, 'qa-opsg-23-wa@example.com', v_slug); set local role authenticated;
  if (select count(*) from public.hostel_room where id in (r_a, r_b)) <> 1 or not exists (select 1 from public.hostel_room where id = r_a) then raise exception 'FAIL M8 warden room scope'; end if;
  if (select count(*) from public.hostel_allocation where student_id in (s_a, s_b)) <> 1 then raise exception 'FAIL M8 warden allocation scope'; end if;
  if (select count(*) from public.hostel where id in (h_a, h_b)) <> 1 then raise exception 'FAIL M8 warden hostel scope'; end if;
  if (select count(*) from public.hostel_complaint where hostel_id = h_a) <> 2 then raise exception 'FAIL warden lost own complaints'; end if;
  -- M4: a delete for another unit's file is refused, for its own unit accepted
  begin perform public.ops_file_note('ops/' || v_school || '/hostel/' || u_b || '/x.jpg', 'delete'); raise exception 'FAIL M4 queued another unit''s file';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform public.ops_file_note('ops/' || v_school || '/hostel/' || u_a || '/x.jpg', 'delete');
  perform public.ops_file_note('ops/' || v_school || '/hostel/' || u_b || '/y.jpg', 'upload');
  perform public.ops_file_used('ops/' || v_school || '/hostel/' || u_b || '/y.jpg');
  reset role;
  if not exists (select 1 from public.ops_file_purge where key = 'ops/' || v_school || '/hostel/' || u_b || '/y.jpg') then raise exception 'FAIL L12 cleared another unit''s upload mark'; end if;

  ---------------------------------------------------------------- L8: management reads hostels, not discipline notes
  perform pg_temp.act_as(mg.u, 'qa-opsg-23-mg@example.com', v_slug); set local role authenticated;
  if (select count(*) from public.hostel where id in (h_a, h_b)) <> 2 then raise exception 'FAIL management lost hostel reads'; end if;
  if exists (select 1 from public.hostel_complaint where kind = 'discipline' and hostel_id = h_a) then raise exception 'FAIL L8 management reads discipline notes'; end if;
  if not exists (select 1 from public.hostel_complaint where kind = 'complaint' and hostel_id = h_a) then raise exception 'FAIL management lost complaints'; end if;
  reset role;

  ---------------------------------------------------------------- D-L9: visitor details at staff level; brief list for read-only heads
  insert into public.ops_unit (school_id, kind, name) values (v_school, 'gate', 'QA Desk') returning id into g;
  insert into public.ops_unit_staff (school_id, unit_id, staff_id, unit_role) values (v_school, g, fd.s, 'staff');
  insert into public.visitor (school_id, name, phone, id_proof, ops_unit_id) values (v_school, 'QA Guest', '9999999999', 'DL-1', g) returning id into v_vis;
  perform pg_temp.act_as(fd.u, 'qa-opsg-23-fd@example.com', v_slug); set local role authenticated;
  if not exists (select 1 from public.visitor where id = v_vis) then raise exception 'FAIL desk staff lost visitors'; end if;
  reset role;
  perform pg_temp.act_as(mg.u, 'qa-opsg-23-mg@example.com', v_slug); set local role authenticated;
  if exists (select 1 from public.visitor where id = v_vis) then raise exception 'FAIL D-L9 management reads visitor phone and ID'; end if;
  if not exists (select 1 from public.opsg_visitors_brief(g) where id = v_vis) then raise exception 'FAIL brief visitor list'; end if;
  reset role;

  ---------------------------------------------------------------- M7: an address sending unknown secrets is stopped in the database
  for i in 1 .. 21 loop j := public.opsg_gps_ingest(v_tok, '[]'::jsonb, '203.0.113.77'); end loop;
  if j ->> 'status' <> 'rate' then raise exception 'FAIL M7 unknown-secret address not limited: %', j; end if;
  raise notice 'test-0423 passed';
end $$;
rollback;
