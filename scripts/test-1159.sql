-- Self-test for 1159 (the own-data copy has the details kept from the earlier software). Rolled back. Any failure raises 'FAIL ...'.
begin;
do $$
declare ua uuid := gen_random_uuid(); us uuid := gen_random_uuid(); o uuid; m bigint; m2 bigint; s bigint; s2 bigint; r jsonb;
begin
  insert into auth.users (id, email, aud, role) values (ua, 'qa-1159-a@example.com', 'authenticated', 'authenticated'), (us, 'qa-1159-s@example.com', 'authenticated', 'authenticated');
  insert into core.organisation (name, kind) values ('Sample — Own data', 'college') returning id into o;
  insert into core.subscription (org_id, product_code, status) values (o, 'placement', 'active'), (o, 'alumni', 'active');
  insert into alum.member (org_id, full_name, user_id, status) values (o, 'Sample Asha', ua, 'verified') returning id into m;
  insert into alum.member (org_id, full_name) values (o, 'Sample Other') returning id into m2;
  insert into alum.member_detail (org_id, member_id, heading, value, imported, restricted, removed) values
    (o, m, 'House', 'Blue', 'Blue', false, false), (o, m, 'Caste', 'Sample', 'Sample', true, false), (o, m, 'Gone', 'x', 'x', false, true), (o, m2, 'House', 'Not mine', 'Not mine', false, false);
  insert into plc.student (org_id, roll_number, full_name, user_id) values (o, 'R1', 'Sample Ravi', us) returning id into s;
  insert into plc.student (org_id, roll_number, full_name) values (o, 'R2', 'Sample Other') returning id into s2;
  insert into plc.student_detail (org_id, student_id, heading, value, imported, restricted, removed) values
    (o, s, 'House', 'Red', 'Red', false, false), (o, s, 'Gone', 'x', 'x', false, true), (o, s2, 'House', 'Not mine', 'Not mine', false, false);

  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  r := alum.my_data_export(o) -> 'other_details';
  if r is distinct from '[{"heading":"Caste","value":"Sample"},{"heading":"House","value":"Blue"}]'::jsonb then raise exception 'FAIL 1: %', r; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', us, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  r := plc.my_data_export(o) -> 'other_details';
  if r is distinct from '[{"heading":"House","value":"Red"}]'::jsonb then raise exception 'FAIL 2: %', r; end if;
  raise notice 'OK 1159';
end $$;
rollback;
