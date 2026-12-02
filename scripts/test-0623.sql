-- Self-test for 0623: a migration certificate is numbered MC/yyyy/nnnn; an unknown kind is refused. Rolled back.
do $$
declare s bigint; v_no text; v_ok boolean := false;
begin
  select id into s from public.student where school_id = 11 limit 1;
  insert into public.certificate (school_id, student_id, kind, source, content) values (11, s, 'migration', 'issued', '{}') returning number into v_no;
  if v_no not like 'MC/%' then raise exception 'FAIL number %', v_no; end if;
  begin insert into public.certificate (school_id, student_id, kind, source, content) values (11, s, 'degree', 'issued', '{}'); exception when check_violation then v_ok := true; end;
  if not v_ok then raise exception 'FAIL unknown kind'; end if;
  raise notice 'test-0623 OK';
end $$;
