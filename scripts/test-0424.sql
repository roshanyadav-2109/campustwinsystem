-- Self-test for 0424 (Ops G gaps: respond-within, monthly bookings, library links and copy moves, demo rebuild guard,
-- area switches). Rolled back.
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
  v_slug text := 'sample-opsg-0424'; v_school bigint; zs record; rep record; libh record; libb record; off record; dem record;
  v_zone bigint; v_fac bigint; v_req bigint; j jsonb; l1 bigint; l2 bigint; v_book bigint; v_copy bigint; v_copy2 bigint; n int;
begin
  insert into public.school (name, slug, is_sample) values ('Sample — Ops G 0424', v_slug, true) returning id into v_school;
  select * into zs from pg_temp.mk(v_school, 'QA Zone Staff', 'qa-opsg-24-zs@example.com');
  select * into rep from pg_temp.mk(v_school, 'QA Teacher', 'qa-opsg-24-te@example.com', 'subject_teacher');
  select * into libh from pg_temp.mk(v_school, 'QA Library Head', 'qa-opsg-24-lh@example.com');
  select * into libb from pg_temp.mk(v_school, 'QA Branch Staff', 'qa-opsg-24-lb@example.com');
  select * into off from pg_temp.mk(v_school, 'QA Office', 'qa-opsg-24-of@example.com', 'office');
  select * into dem from pg_temp.mk(v_school, 'QA Demo Office', 'qa-opsg-24@x.kv.demo', 'office');
  insert into public.ops_unit (school_id, kind, name) values (v_school, 'facility_zone', 'QA Zone') returning id into v_zone;
  insert into public.ops_unit_staff (school_id, unit_id, staff_id, unit_role) values (v_school, v_zone, zs.s, 'staff');

  ---------------------------------------------------------------- 6. respond within
  insert into public.facility (school_id, zone_unit_id, name, kind) values (v_school, v_zone, 'QA Seminar Room', 'seminar') returning id into v_fac;
  perform pg_temp.act_as(rep.u, 'qa-opsg-24-te@example.com', v_slug); set local role authenticated;
  v_req := public.raise_maintenance('QA tap leaking', 'plumbing', 'high', null, v_fac);
  reset role;
  if (select respond_due_at - created_at from public.maintenance_request where id = v_req) <> interval '4 hours' then raise exception 'FAIL respond_due_at for high'; end if;
  if (select first_response_at from public.maintenance_request where id = v_req) is not null then raise exception 'FAIL reporter''s own log counted as a response'; end if;
  update public.maintenance_request set respond_due_at = now() - interval '1 hour', created_at = now() - interval '5 hours' where id = v_req;
  perform pg_temp.act_as(zs.u, 'qa-opsg-24-zs@example.com', v_slug); set local role authenticated;
  if not exists (select 1 from public.opsg_response_late() where id = v_req) then raise exception 'FAIL late list'; end if;
  perform public.assign_work_order(v_req, zs.s);
  if exists (select 1 from public.opsg_response_late() where id = v_req) then raise exception 'FAIL still late after assignment'; end if;
  j := public.opsg_response_stats(30);
  if (j ->> 'answered')::int <> 1 then raise exception 'FAIL stats %', j; end if;
  reset role;

  ---------------------------------------------------------------- 6b. monthly bookings
  perform pg_temp.act_as(rep.u, 'qa-opsg-24-te@example.com', v_slug); set local role authenticated;
  j := public.opsg_book_facility_monthly(v_fac, date_trunc('day', now()) + interval '2 days 10 hours', date_trunc('day', now()) + interval '2 days 11 hours', 'QA monthly review', 3);
  reset role;
  if (j ->> 'count')::int <> 4 or (select count(distinct date_trunc('month', starts_at)) from public.facility_booking where series_id = (j ->> 'series')::uuid) <> 4 then raise exception 'FAIL monthly series %', j; end if;

  ---------------------------------------------------------------- 7. library links and moving one copy
  insert into public.ops_unit (school_id, kind, name, code) values (v_school, 'library', 'QA Main Library', 'ML') returning id into l1;
  insert into public.ops_unit (school_id, kind, name, code) values (v_school, 'library', 'QA Branch', 'BR') returning id into l2;
  insert into public.ops_role_grant (school_id, staff_id, role) values (v_school, libh.s, 'library_head');
  insert into public.ops_unit_staff (school_id, unit_id, staff_id, unit_role) values (v_school, l2, libb.s, 'staff');
  insert into public.library_book (school_id, accession_no, title, author, category, copies_total, library_branch_id) values (v_school, 'QA-1', 'QA Physics', 'QA Author', 'Science', 0, l1) returning id into v_book;
  insert into public.library_copy (book_id, copy_no, barcode) values (v_book, 1, 'QA-BC-1') returning id into v_copy;
  insert into public.library_copy (book_id, copy_no, barcode) values (v_book, 2, 'QA-BC-2') returning id into v_copy2;
  perform pg_temp.act_as(libb.u, 'qa-opsg-24-lb@example.com', v_slug); set local role authenticated;
  begin perform public.opsg_lib_link_save(v_book, 'E-book', 'https://example.org/b'); raise exception 'FAIL branch staff linked another branch''s title';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform public.opsg_lib_copy_move(v_copy, l2, 'QA'); raise exception 'FAIL branch staff moved a copy';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform pg_temp.act_as(libh.u, 'qa-opsg-24-lh@example.com', v_slug); set local role authenticated;
  begin perform public.opsg_lib_link_save(v_book, 'Bad', 'javascript:alert(1)'); raise exception 'FAIL javascript link accepted';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform public.opsg_lib_link_save(v_book, 'E-book', 'https://example.org/physics');
  j := public.opsg_lib_copy_move(v_copy, l2, 'More readers at the branch');
  reset role;
  if (select branch_unit_id from public.library_copy where id = v_copy) <> l2 then raise exception 'FAIL copy not at the branch'; end if;
  if (select copies_total from public.library_book where id = v_book) <> 1 or (select copies_total from public.library_book where id = (j ->> 'book')::bigint) <> 1 then raise exception 'FAIL copy counts after move'; end if;
  if (select branch_unit_id from public.library_copy where id = v_copy2) <> l1 then raise exception 'FAIL other copy moved too'; end if;
  if not exists (select 1 from public.ops_audit where school_id = v_school and action = 'copy_moved') then raise exception 'FAIL move not audited'; end if;
  begin update public.library_copy set book_id = v_book where id = v_copy; raise exception 'FAIL copy moved title without the function';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;

  ---------------------------------------------------------------- 8. the demo rebuild runs only for the owner
  perform pg_temp.act_as(off.u, 'qa-opsg-24-of@example.com', v_slug);
  begin perform app.opsg_demo_rebuild(); raise exception 'FAIL a signed-in session rebuilt the demo';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform set_config('request.jwt.claims', '', true);

  ---------------------------------------------------------------- 9. area switches
  perform pg_temp.act_as(zs.u, 'qa-opsg-24-zs@example.com', v_slug); set local role authenticated;
  begin perform public.opsg_set_area('facilities', false); raise exception 'FAIL zone staff switched an area';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform pg_temp.act_as(dem.u, 'qa-opsg-24@x.kv.demo', v_slug); set local role authenticated;
  begin perform public.opsg_set_area('mess', false); raise exception 'FAIL demo login switched an area';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform pg_temp.act_as(off.u, 'qa-opsg-24-of@example.com', v_slug); set local role authenticated;
  j := public.opsg_set_area('facilities', false);
  reset role;
  if (select (modules ->> 'facilities')::boolean from public.school where id = v_school) is not false then raise exception 'FAIL modules.facilities not off'; end if;
  update public.school set plan = plan, module_overrides = module_overrides where id = v_school;  -- the plan is applied again
  if (select (modules ->> 'facilities')::boolean from public.school where id = v_school) is not false then raise exception 'FAIL switch lost on plan change'; end if;
  perform pg_temp.act_as(off.u, 'qa-opsg-24-of@example.com', v_slug); set local role authenticated;
  j := public.opsg_set_area('facilities', true);
  reset role;
  if (select (modules ->> 'facilities')::boolean from public.school where id = v_school) is not true then raise exception 'FAIL facilities not back on'; end if;
  if exists (select 1 from public.ops_area_switch where school_id = v_school) then raise exception 'FAIL switch kept when back to the plan'; end if;
  if (select count(*) from public.ops_audit where school_id = v_school and action like 'area_switched_%') <> 2 then raise exception 'FAIL switches not audited'; end if;
  raise notice 'test-0424 passed';
end $$;
rollback;
