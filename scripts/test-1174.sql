-- Self-test for 1174 (photos beside names). Rolled back.
begin;
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal2')::text, true); end $$;
do $$
declare o uuid; mgr uuid; e bigint; n int; fo uuid; fu uuid; p bigint; st uuid := gen_random_uuid();
begin
  insert into auth.users (id, email, aud, role) values (st, 'stranger@qa1174.example.org', 'authenticated', 'authenticated');
  -- HR: someone with a role sees faces, a stranger none
  select g.org_id, g.user_id into o, mgr from hr.role_grant g where g.role = 'hr_head' and exists (select 1 from hr.employee x where x.org_id = g.org_id) limit 1;
  if o is not null then
    select id into e from hr.employee where org_id = o limit 1;
    perform pg_temp.as_user(mgr); select count(*) into n from hr.faces(o, array[e]);
    if n <> 1 then raise exception 'FAIL: HR head sees % faces', n; end if;
    select count(*) into n from hr.faces(o, '{}', array[(select code from hr.employee where id = e)]);
    if n <> 1 then raise exception 'FAIL: by number gives %', n; end if;
    perform pg_temp.as_user(st); select count(*) into n from hr.faces(o, array[e]);
    if n <> 0 then raise exception 'FAIL: a stranger sees HR faces'; end if;
  end if;
  -- Finance: the same for students
  select g.org_id, g.user_id, y.id into fo, fu, p from fin.role_grant g join fin.payer y on y.org_id = g.org_id and y.campus_student_id is not null where g.role = 'finance_head' limit 1;
  if fo is not null then
    perform pg_temp.as_user(fu); select count(*) into n from fin.payer_faces(fo, array[p]);
    if n <> 1 then raise exception 'FAIL: Finance head sees % faces', n; end if;
    perform pg_temp.as_user(st); select count(*) into n from fin.payer_faces(fo, array[p]);
    if n <> 0 then raise exception 'FAIL: a stranger sees student faces'; end if;
  end if;
  if has_function_privilege('anon', 'hr.faces(uuid,bigint[],text[])', 'execute') or has_function_privilege('anon', 'fin.payer_faces(uuid,bigint[],text[])', 'execute') then raise exception 'FAIL: open to everyone'; end if;
  raise notice 'checked: hr %, finance %', o is not null, fo is not null;
end $$;
rollback;
