-- Self-test for 0645 (fee amounts of a billed class: office refused). Sample institution Meridian (school 11). Rolled back.
do $$
declare v_off uuid; r record; v_ok boolean := false;
begin
  select p.id into v_off from public.profile p join public.staff s on s.id = p.staff_id where s.school_id = 11 and s.role = 'office' order by s.id limit 1;
  select fs.* into r from fees.fee_structure fs where fs.school_id = 11 and fees._class_billed(fs.academic_year_id, fs.class_id) limit 1;
  if v_off is null or r.id is null then raise exception 'FAIL setup'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_off, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin update fees.fee_structure set amount = amount + 1 where id = r.id; exception when others then v_ok := sqlerrm like '%already been billed%'; end;
  execute 'reset role';
  if not v_ok then raise exception 'FAIL office changed a billed class amount'; end if;
  perform set_config('request.jwt.claims', '', true);
  raise notice 'test-0645 OK';
end $$;
