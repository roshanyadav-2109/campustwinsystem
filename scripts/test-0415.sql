-- Self-test for 0415 (Placement D demo hook): rebuild the demo organisation (rolled back) and check D's part ran.
--   python scripts/dry-run.py supabase/migrations/0415_plc_d_demo.sql scripts/test-0415.sql
do $$
declare r jsonb; o uuid; n int;
begin
  r := plc.demo_rebuild();
  if jsonb_array_length(coalesce(r -> 'extensions_failed', '[]')) > 0 then raise exception 'FAIL 1: extensions failed %', r -> 'extensions_failed'; end if;
  select org_id into o from plc.demo_site;
  if (select count(*) from plc.policy where org_id = o and status = 'active') <> 1 then raise exception 'FAIL 2: policy'; end if;
  select count(*) into n from plc.offer where org_id = o; if n < 15 then raise exception 'FAIL 3: offers %', n; end if;
  if (select count(*) from plc.offer where org_id = o and status = 'issued') < 2 then raise exception 'FAIL 4: open offers'; end if;
  if (select count(*) from plc.internship where org_id = o) < 4 then raise exception 'FAIL 5: internships'; end if;
  if (select count(*) from plc.offer o2 join plc.student s on s.id = o2.student_id where o2.org_id = o and s.email = 'placed@plc-demo.example.test' and o2.status = 'accepted') <> 1 then raise exception 'FAIL 6: placed demo student'; end if;
  if (select count(*) from plc.outcome where org_id = o) < 3 or (select count(*) from plc.opt_out_request where org_id = o) <> 1 then raise exception 'FAIL 7: outcomes / opt-out'; end if;
  raise notice 'test-0415 OK %', r;
end $$;
