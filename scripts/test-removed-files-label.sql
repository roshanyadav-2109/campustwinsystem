do $$ begin
  if (select column_default from information_schema.columns where table_schema='public' and table_name='homework_file_removed' and column_name='reason') not like '%Deleted by administrator%' then raise exception 'default not changed'; end if;
  if exists (select 1 from public.homework_file_removed where reason = 'Deleted by the retention rule') then raise exception 'old label left'; end if;
  perform * from public.homework_files_removed_many(array[]::bigint[], null);
  raise notice 'removed-files label OK';
end $$;
