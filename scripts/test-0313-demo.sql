do $$
declare o uuid; n int;
begin
  perform set_config('request.jwt.claims', '', true);
  perform hr.demo_rebuild();
  select org_id into o from hr.demo_site where one;
  select count(*) into n from hr.chat_message where org_id = o;
  if n < 10 then raise exception 'FAIL demo chat rows %', n; end if;
  if not exists (select 1 from hr.chat_message where org_id = o and kind = 'card') then raise exception 'FAIL demo has no cards'; end if;
  raise notice 'demo ok %', n;
end $$;
