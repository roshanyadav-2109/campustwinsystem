-- Self-test for 1066 (a class's stage takes the institution's own word). Rolled back by the runner; raises on failure.
do $$
declare v_id bigint;
begin
  assert (select data_type from information_schema.columns where table_schema = 'public' and table_name = 'class' and column_name = 'stage') = 'text',
    'stage is not text';
  select id into v_id from public.class order by id limit 1;
  if v_id is null then return; end if;
  update public.class set stage = 'Primary' where id = v_id;
  assert (select stage from public.class where id = v_id) = 'Primary', 'own stage not saved';
  begin
    update public.class set stage = '  ' where id = v_id;
    raise exception 'an empty stage was accepted';
  exception when check_violation then null;
  end;
  update public.class set stage = 'middle'::public.nep_stage where id = v_id; -- the import still writes the old type
end $$;
