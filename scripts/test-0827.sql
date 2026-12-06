-- Self-test for 0827 (my_course_boards worked out once per call). For every person with a membership: each board listed carries
-- exactly the role app.board_me gives for that course (the rule it must agree with),
-- and the slowest person (their boards plus a board_me check per board) stays under 5 s. Rolled back.
begin;
do $$
declare u record; r record; t timestamptz; ms numeric; worst numeric := 0; n int := 0; v text;
begin
  for u in select distinct m.user_id as id from public.person_membership m where m.user_id is not null loop
    perform set_config('request.jwt.claims', jsonb_build_object('sub', u.id, 'role', 'authenticated', 'aal', 'aal2', 'session_id', gen_random_uuid())::text, true);
    t := clock_timestamp();
    for r in select * from public.my_course_boards() loop
      select b.role into v from app.board_me(r.semester_id, r.course_id) b limit 1;
      if v is distinct from r.role then
        raise exception 'FAIL user % course %: my_course_boards says %, board_me says %', u.id, r.course_id, r.role, v;
      end if;
      n := n + 1;
    end loop;
    ms := extract(epoch from clock_timestamp() - t) * 1000;
    worst := greatest(worst, ms);
  end loop;
  if n = 0 then raise exception 'SKIP: no course boards in this database'; end if;
  raise notice 'test-0827 OK: % boards agree with board_me; slowest person % ms (incl. checks)', n, round(worst);
  if worst > 5000 then raise exception 'FAIL slow: % ms', round(worst); end if;
end $$;
rollback;
