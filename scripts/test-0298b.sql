do $$ begin
  if not exists (select 1 from information_schema.parameters where specific_schema = 'public' and parameter_mode = 'OUT' and parameter_name = 'device'
                  and specific_name in (select specific_name from information_schema.routines where routine_schema = 'public' and routine_name = 'access_events')) then raise exception 'device column missing'; end if;
  perform * from public.access_events(null, null, null, null, null, null, null, null, null, null, 1);
end $$;
