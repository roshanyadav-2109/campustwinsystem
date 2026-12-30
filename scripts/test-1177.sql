-- Self-test for 1177 (call summaries). Rolled back.
begin;
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal2')::text, true); end $$;
do $$
declare a record; b record; v bigint; j jsonb;
begin
  select p.id u, p.student_id s, p.school_id c into a from public.profile p join auth.users x on x.id = p.id where p.student_id is not null and p.role = 'student' order by p.created_at limit 1;
  if a.u is null then raise notice 'no student to test with'; return; end if;
  select p.id u, p.student_id s into b from public.profile p join auth.users x on x.id = p.id where p.student_id <> a.s and p.role = 'student' and p.school_id = a.c limit 1;
  perform pg_temp.as_user(a.u);
  v := public.call_save(a.s, 98, 'You asked about attendance.');
  j := public.call_past(a.s); if j -> 0 ->> 'body' <> 'You asked about attendance.' or (j -> 0 ->> 'seconds')::int <> 98 then raise exception 'FAIL 1 %', j; end if;
  begin perform public.call_save(b.s, 5, 'x'); raise exception 'FAIL 2: saved for another student'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  if b.u is not null then perform pg_temp.as_user(b.u);
    if public.call_past(a.s) <> '[]'::jsonb then raise exception 'FAIL 3: another person saw it'; end if;
    if public.call_forget(v) then raise exception 'FAIL 4: another person deleted it'; end if; end if;
  perform pg_temp.as_user(a.u); for i in 1..65 loop perform public.call_save(a.s, i, 'call ' || i); end loop;
  if (select count(*) from acad.call_summary where user_id = a.u) <> 60 or jsonb_array_length(public.call_past(a.s)) <> 10 then raise exception 'FAIL 5'; end if;
  if public.call_past(a.s) -> 0 ->> 'body' <> 'call 65' then raise exception 'FAIL 6'; end if;
  if not public.call_forget((public.call_past(a.s) -> 0 ->> 'id')::bigint) then raise exception 'FAIL 7'; end if;
  if has_table_privilege('authenticated', 'acad.call_summary', 'select') or has_function_privilege('anon', 'public.call_past(bigint)', 'execute') then raise exception 'FAIL 8: too open'; end if;
  raise notice 'ALL CALL SUMMARY TESTS RAN';
end $$;
rollback;
