-- Self-test for 1129 (equipment and room hours). Rolled back; raises on failure.
begin;
do $$
declare v_su uuid; v_office uuid; v_staff bigint; v_school bigint; v_zone bigint; v_room bigint; v_kit bigint; v_j jsonb; v_b bigint; v_ok boolean; v_d date;
begin
  select s.school_id, ps.id into v_school, v_su from public.student s join public.profile ps on ps.student_id = s.id and ps.role = 'student' where s.id = 3736 limit 1;
  select p.id, sf.id into v_office, v_staff from public.profile p join public.staff sf on sf.id = p.staff_id where sf.school_id = v_school and sf.role = 'office' and sf.left_on is null order by p.id limit 1;
  select id into v_zone from ops.ops_unit where school_id = v_school and kind = 'facility_zone' and active limit 1;
  if v_office is null or v_zone is null then raise exception 'FAIL setup'; end if;
  insert into ops.facility (school_id, zone_unit_id, name, open_from, open_to) values (v_school, v_zone, 'QA 1129 room', '09:00', '17:00') returning id into v_room;
  insert into ops.facility (school_id, zone_unit_id, name, kind, is_equipment) values (v_school, v_zone, 'QA 1129 projector', 'other', true) returning id into v_kit;
  v_d := (now() at time zone 'Asia/Kolkata')::date + 7;

  perform set_config('request.jwt.claims', json_build_object('sub', v_office, 'role', 'authenticated')::text, true);
  v_ok := false; begin perform public.book_facility(v_room, (v_d + time '18:00') at time zone 'Asia/Kolkata', (v_d + time '19:00') at time zone 'Asia/Kolkata', 'QA late');
  exception when others then v_ok := sqlerrm like '%is open from 09:00%'; end;
  if not v_ok then raise exception 'FAIL booked outside hours'; end if;
  perform public.book_facility(v_room, (v_d + time '10:00') at time zone 'Asia/Kolkata', (v_d + time '11:00') at time zone 'Asia/Kolkata', 'QA inside');
  -- equipment has no hours unless set, and cannot be booked twice
  v_j := public.book_facility(v_kit, now() + interval '1 hour', now() + interval '2 hours', 'QA use');
  v_ok := false; begin perform public.book_facility(v_kit, now() + interval '90 minutes', now() + interval '3 hours', 'QA clash'); exception when others then v_ok := sqlerrm like '%already booked%'; end;
  if not v_ok then raise exception 'FAIL double booking'; end if;
  select id into v_b from ops.facility_booking where series_id = (v_j ->> 'series')::uuid;
  if not coalesce(app.ops_in_unit(v_zone, 'staff'), false) then raise exception 'FAIL setup: office is not on the zone'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_su, 'role', 'authenticated')::text, true);
  v_ok := false; begin perform public.ops_booking_issue(v_b); exception when others then v_ok := sqlerrm like 'Only the facilities desk%'; end;
  if not v_ok then raise exception 'FAIL student gave it out'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_office, 'role', 'authenticated')::text, true);
  perform public.ops_booking_issue(v_b, 'QA with cable');
  v_ok := false; begin perform public.cancel_booking(v_b, false); exception when others then v_ok := sqlerrm like '%given out%'; end;
  if not v_ok then raise exception 'FAIL cancel not refused'; end if;
  if (select status from ops.facility_booking where id = v_b) <> 'approved' then raise exception 'FAIL cancelled while out'; end if;
  perform public.ops_booking_return(v_b, 'QA all fine');
  if (select returned_at from ops.facility_booking where id = v_b) is null then raise exception 'FAIL not returned'; end if;
  raise notice 'test-1129 OK';
end $$;
rollback;
