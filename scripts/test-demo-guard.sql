-- 0255: a demo account is refused sensitive changes; a real account is not.
do $$
declare ok boolean;
begin
  -- pretend to be a demo user
  perform set_config('request.jwt.claims', json_build_object('email', 'vc@westbridge.kv.demo', 'role', 'authenticated')::text, true);
  if not app.is_demo() then raise exception 'is_demo should be true for a kv.demo email'; end if;
  ok := false;
  begin update public.school set name = name where id = 11; exception when others then ok := sqlerrm like '%demo account%'; end;
  if not ok then raise exception 'demo update of school was not refused'; end if;
  ok := false;
  begin delete from public.student where id = -1 or id = (select min(id) from public.student where school_id = 11); exception when others then ok := sqlerrm like '%demo account%'; end;
  if not ok then raise exception 'demo delete of a student was not refused'; end if;
  ok := false;
  begin update public.staff set role = role where id = (select min(id) from public.staff where school_id = 11); exception when others then ok := true; end;
  if ok then raise exception 'a no-op role update should be allowed'; end if;
  -- a real account
  perform set_config('request.jwt.claims', json_build_object('email', 'someone@example.org', 'role', 'authenticated')::text, true);
  if app.is_demo() then raise exception 'is_demo should be false for a real email'; end if;
  update public.school set name = name where id = 11;
  raise notice 'demo guard OK';
end $$;
