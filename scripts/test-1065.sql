-- Self-test for 1065 (photos on by default, a school's own choice kept). Rolled back by the runner; raises on failure.
do $$
declare v_school bigint;
begin
  assert (app.file_kind_defaults() -> 'image' ->> 'on')::boolean, 'photos are not on by default';
  assert not (app.file_kind_defaults() -> 'video' ->> 'on')::boolean, 'video changed';
  select id into v_school from public.school order by id limit 1;
  if v_school is null then return; end if;
  delete from public.file_policy where school_id = v_school;
  assert (app.file_policy_of(v_school) -> 'kinds' -> 'image' ->> 'on')::boolean, 'school with no rules cannot attach photos';
  insert into public.file_policy (school_id, kinds) values (v_school, '{"image":{"on":false,"mb":10}}');
  assert not (app.file_policy_of(v_school) -> 'kinds' -> 'image' ->> 'on')::boolean, 'a school choice was overridden';
end $$;
