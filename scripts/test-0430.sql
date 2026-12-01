-- Self-test for 0430 (public.ops_my_access). Rolled back. Uses the demo logins (scripts/demo-ops.mjs, demo-higher-ed.mjs, KV demo).
--  * Operations staff get their own areas only (warden-a: hostel, never library; gatekeeper: gate; bus crew: transport)
--  * the office gets every area that is switched on and admin = true
--  * students, parents and a teacher with no Operations role get null (CampusTwin pages unchanged)
--  * a module switched off drops its area
--  * anon cannot call it
begin;
create function pg_temp.act(p_email text, p_slug text) returns void language plpgsql as $$
declare u uuid;
begin
  perform set_config('role', 'postgres', true);
  u := (select id from auth.users where lower(email) = lower(p_email));
  if u is null then raise exception 'FAIL demo login % missing', p_email; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal2', 'app_metadata', json_build_object('demo', true))::text, true);
  perform set_config('request.headers', json_build_object('x-campustwin-school', p_slug)::text, true);
  perform set_config('role', 'authenticated', true);
end $$;
grant execute on function pg_temp.act(text, text) to authenticated;

do $$ declare j jsonb; a text[];
begin
  -- Westbridge North has hostels on (demo-ops.mjs); make sure for the test, and gate/front desk on by default
  update public.school set modules = coalesce(modules, '{}'::jsonb) || '{"hostel": true, "library": true, "transport": true}'::jsonb where slug = 'westbridge-north';

  perform pg_temp.act('warden-a@westbridge.kv.demo', 'westbridge-north');
  j := public.ops_my_access();
  if j is null then raise exception 'FAIL warden-a has no Operations access'; end if;
  a := array(select jsonb_array_elements_text(j -> 'areas'));
  if not ('hostel' = any(a)) or 'library' = any(a) or 'inventory' = any(a) then raise exception 'FAIL warden-a areas %', a; end if;
  if (j ->> 'admin')::boolean then raise exception 'FAIL warden-a is admin'; end if;

  perform pg_temp.act('gatekeeper@westbridge.kv.demo', 'westbridge-north');
  a := array(select jsonb_array_elements_text(public.ops_my_access() -> 'areas'));
  if a <> array['gate'] then raise exception 'FAIL gatekeeper areas %', a; end if;

  perform pg_temp.act('librarian-branch@westbridge.kv.demo', 'westbridge-north');
  a := array(select jsonb_array_elements_text(public.ops_my_access() -> 'areas'));
  if a <> array['library'] then raise exception 'FAIL branch librarian areas %', a; end if;

  perform pg_temp.act('student@westbridge.kv.demo', 'westbridge-north');
  if public.ops_my_access() is not null then raise exception 'FAIL student has Operations access'; end if;
  perform pg_temp.act('parent@westbridge.kv.demo', 'westbridge-north');
  if public.ops_my_access() is not null then raise exception 'FAIL parent has Operations access'; end if;
  perform pg_temp.act('professor@westbridge.kv.demo', 'westbridge-north');
  if public.ops_my_access() is not null then raise exception 'FAIL professor has Operations access'; end if;

  perform pg_temp.act('office@kv.demo', 'snm');
  j := public.ops_my_access();
  a := array(select jsonb_array_elements_text(j -> 'areas'));
  if j is null or not (j ->> 'admin')::boolean or not ('inventory' = any(a)) or not ('gate' = any(a)) then raise exception 'FAIL school office %', j; end if;

  perform pg_temp.act('conductor@kv.demo', 'snm');
  j := public.ops_my_access();
  if (select coalesce((modules ->> 'transport')::boolean, false) from public.school where slug = 'snm')
     and (j is null or not ('transport' = any(array(select jsonb_array_elements_text(j -> 'areas'))))) then raise exception 'FAIL conductor %', j; end if;
  if j is not null and 'inventory' = any(array(select jsonb_array_elements_text(j -> 'areas'))) then raise exception 'FAIL conductor has inventory'; end if;

  perform pg_temp.act('parent@kv.demo', 'snm');
  if public.ops_my_access() is not null then raise exception 'FAIL school parent has Operations access'; end if;
  perform pg_temp.act('teacher@kv.demo', 'snm');
  if public.ops_my_access() is not null then raise exception 'FAIL school teacher has Operations access'; end if;

  -- a module switched off drops its area
  perform set_config('role', 'postgres', true);
  update public.school set modules = coalesce(modules, '{}'::jsonb) || '{"gate": false}'::jsonb where slug = 'westbridge-north';
  perform pg_temp.act('gatekeeper@westbridge.kv.demo', 'westbridge-north');
  if cardinality(array(select jsonb_array_elements_text(public.ops_my_access() -> 'areas'))) <> 0 then raise exception 'FAIL gate still listed with the module off'; end if;
  perform set_config('role', 'postgres', true);
end $$;

-- CampusTwin family screens on existing functions (Hostel page Mess / Complaints tabs, transport bus pass, Facilities photo),
-- as the Westbridge demo student (hostel resident on a mess plan with a bus pass) and other demo roles.
do $$ declare st bigint; j jsonb; v_mess bigint; v_day date; v_meal text; v_bit int; n int; v_id bigint; v_room bigint; v_req bigint; v_unit bigint; v_school bigint; v_old text;
begin
  perform set_config('role', 'postgres', true);
  select p.student_id, p.school_id into st, v_school from public.profile p join auth.users u on u.id = p.id where u.email = 'student@westbridge.kv.demo';
  perform pg_temp.act('student@westbridge.kv.demo', 'westbridge-north');
  -- Facilities menu: a resident has a room (menu shown); in_hostel says so too
  select room_id into v_room from public.my_hostel_room();
  if v_room is null or not public.in_hostel() then raise exception 'FAIL resident has no room / not in hostel'; end if;
  -- my mess and the week menu
  j := public.my_mess(st);
  if j -> 'plan' is null or jsonb_typeof(j -> 'plan') <> 'object' then raise exception 'FAIL my_mess has no plan %', j; end if;
  v_mess := (j -> 'plan' ->> 'mess_id')::bigint; v_bit := (j -> 'plan' ->> 'meals')::int;
  perform count(*) from public.mess_week_menu(v_mess, app.opsb_today());
  -- skip a planned meal three days ahead, then undo
  v_day := app.opsb_today() + 3;
  v_meal := case when v_bit & 8 > 0 then 'dinner' when v_bit & 2 > 0 then 'lunch' when v_bit & 1 > 0 then 'breakfast' else 'snacks' end;
  perform public.mess_skip_meal(st, v_day, v_meal, true);
  if not exists (select 1 from jsonb_array_elements(public.my_mess(st) -> 'skips') x where (x ->> 'day')::date = v_day and x ->> 'meal' = v_meal) then raise exception 'FAIL skip not listed'; end if;
  perform public.mess_skip_meal(st, v_day, v_meal, false);
  if exists (select 1 from jsonb_array_elements(public.my_mess(st) -> 'skips') x where (x ->> 'day')::date = v_day and x ->> 'meal' = v_meal) then raise exception 'FAIL skip not undone'; end if;
  -- sick meals: ask, see own (row rule), cancel
  v_id := public.ops_mess_sick_request(st, app.opsb_today() + 1, app.opsb_today() + 2, 10, 'light_diet');
  if not exists (select 1 from public.mess_sick_meal where id = v_id and student_id = st) then raise exception 'FAIL student cannot see own sick request'; end if;
  perform public.ops_mess_sick_step(v_id, 'cancel');
  -- hostel complaint to the warden, listed back
  v_id := public.ops_hostel_complaint_raise('complaint', 'plumbing', 'QA 0430 tap leaking', 'test', st, null);
  if not exists (select 1 from public.my_hostel_complaints(st) c where c.id = v_id) then raise exception 'FAIL complaint not listed'; end if;
  begin perform public.ops_hostel_complaint_raise('discipline', 'conduct', 'QA 0430 no', null, st, null); raise exception 'FAIL student raised a discipline note';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  -- bus pass: the student reads their own
  if not exists (select 1 from public.bus_pass where student_id = st and status = 'active') then raise exception 'FAIL student cannot read own bus pass'; end if;
  -- report a problem in the room, then the photo key (Ops bucket path under the request's zone)
  v_req := public.raise_maintenance('QA 0430 fan not working', 'electrical', 'normal', null, null, v_room, null, null);
  select unit_id into v_unit from public.maintenance_request where id = v_req;
  v_old := public.maintenance_set_photo(v_req, 'ops/' || v_school || '/facilities/' || coalesce(v_unit, 0) || '/' || gen_random_uuid() || '.jpg');
  if (select photo_path from public.maintenance_request where id = v_req) is null then raise exception 'FAIL photo not recorded'; end if;
  begin perform public.maintenance_set_photo(v_req, 'ops/' || v_school || '/hostel/1/x.jpg'); raise exception 'FAIL foreign key accepted';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;

  -- another family cannot read this student's pass, mess or complaints, nor add a photo to the report
  perform pg_temp.act('student@meridian.kv.demo', 'meridian');
  if exists (select 1 from public.my_hostel_room()) or public.in_hostel() then raise exception 'FAIL non-resident shows as resident (Facilities menu)'; end if;
  perform pg_temp.act('professor@westbridge.kv.demo', 'westbridge-north');
  if exists (select 1 from public.bus_pass where student_id = st) then raise exception 'FAIL professor reads a bus pass'; end if;
  if public.my_mess(st) is not null then raise exception 'FAIL professor reads my_mess'; end if;
  if exists (select 1 from public.my_hostel_complaints(st)) then raise exception 'FAIL professor reads complaints'; end if;
  begin perform public.maintenance_set_photo(v_req, 'ops/' || v_school || '/facilities/' || coalesce(v_unit, 0) || '/y.jpg'); raise exception 'FAIL other person set the photo';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform public.mess_skip_meal(st, v_day, v_meal, true); raise exception 'FAIL professor skipped a meal';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform set_config('role', 'postgres', true);
end $$;

do $$ begin
  if has_function_privilege('anon', 'public.ops_my_access()', 'execute') then raise exception 'FAIL anon may call ops_my_access'; end if;
  raise notice 'test-0430 OK';
end $$;
rollback;
