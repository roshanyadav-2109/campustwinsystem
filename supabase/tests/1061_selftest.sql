-- Self-test for 1061. Dry run: in one transaction, run the body of 1061 (without its begin/commit), then this, then
-- roll back. After 1061 is applied it can also run on its own: it ends in rollback and keeps nothing.
begin;

do $$
declare
  one jsonb := '{"url":"https://media.campustwin.org/files/public/schools/a/announcements/x.pdf","kind":"pdf","name":"Fee circular.pdf","size":1200}';
  v_school bigint; v_id bigint; v_files jsonb; bad jsonb;
begin
  assert comms.announcement_files_ok('[]'), 'an empty list';
  assert comms.announcement_files_ok(jsonb_build_array(one)), 'one file';
  assert comms.announcement_files_ok((select jsonb_agg(one) from generate_series(1, 10))), 'ten files';
  assert not comms.announcement_files_ok((select jsonb_agg(one) from generate_series(1, 11))), 'eleven files';
  foreach bad in array array[
    '{}'::jsonb, '"x"'::jsonb, '[1]'::jsonb, '[{}]'::jsonb,
    jsonb_build_array(one - 'url'), jsonb_build_array(one - 'kind'), jsonb_build_array(one - 'name'), jsonb_build_array(one - 'size'),
    jsonb_build_array(one || '{"url":"javascript:alert(1)"}'), jsonb_build_array(one || '{"kind":"video"}'),
    jsonb_build_array(one || jsonb_build_object('name', repeat('n', 201))), jsonb_build_array(one || '{"size":"1200"}')
  ] loop
    assert not comms.announcement_files_ok(bad), 'should be refused: ' || bad::text;
  end loop;

  -- the column itself: a default, a good list kept, a bad one refused
  select id into v_school from public.school order by id limit 1;
  if v_school is null then return; end if;
  insert into comms.announcement (school_id, title, body, scope) values (v_school, 'self-test 1061', 'self-test', 'school')
    returning id, files into v_id, v_files;
  assert v_files = '[]'::jsonb, 'the default is an empty list';
  update comms.announcement set files = jsonb_build_array(one) where id = v_id;
  begin
    update comms.announcement set files = '[{}]'::jsonb where id = v_id;
    raise exception 'a bad list was accepted';
  exception when check_violation then null;
  end;
  -- a picture in our own media store is kept now; a picture from anywhere else is not
  update comms.announcement set image_url = 'https://media-sbx.campustwin.org/files/public/schools/x/announcements/a.jpg' where id = v_id;
  update comms.announcement set image_url = 'https://res.cloudinary.com/demo/image/upload/a.jpg' where id = v_id;
  begin
    update comms.announcement set image_url = 'https://example.com/a.jpg' where id = v_id;
    raise exception 'a picture from another site was accepted';
  exception when check_violation then null;
  end;
end $$;

rollback;
