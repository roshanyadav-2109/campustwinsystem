do $$ begin
  if public.demo_login_school('principal@kv.demo') is distinct from 1 then raise exception 'snm principal should map to school 1'; end if;
  if public.demo_login_school('nobody@example.org') is not null then raise exception 'non-demo must give null'; end if;
  if has_function_privilege('authenticated', 'public.demo_login_school(text)', 'execute') then raise exception 'must be server only'; end if;
  raise notice 'demo_login_school OK';
end $$;
