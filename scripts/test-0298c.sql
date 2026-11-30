do $$ declare u uuid := gen_random_uuid(); s uuid := gen_random_uuid(); begin
  insert into auth.users (id, email, instance_id, aud, role) values (u, 'test-0298c@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  insert into auth.sessions (id, user_id) values (s, u);
  if not core.session_alive(s) then raise exception 'live session must be alive'; end if;
  delete from auth.sessions where id = s;
  if core.session_alive(s) then raise exception 'deleted session must not be alive'; end if;
end $$;
