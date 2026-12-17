-- Self-test for 1059 (Eternity Admissions report builder: columns and filters from fixed lists, count by, sums, who may run, saving,
-- scheduled emails only to office people). Rolled back by migrate.sh.
create or replace function pg_temp.refused(p_sql text, p_pat text) returns boolean language plpgsql as $$
begin
  execute p_sql;
  return false;
exception when others then
  if sqlerrm ~* 'syntax error|does not exist|ambiguous|invalid input|unrecognized|column .* is of type' then raise exception 'TEST BUG: % in %', sqlerrm, p_sql; end if;
  if sqlerrm !~* p_pat then raise exception 'WRONG REASON for %: % (wanted %)', p_sql, sqlerrm, p_pat; end if;
  return true;
end $$;
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', case when u is null then '' else json_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal2')::text end, true);
  perform set_config('adm.wok', '', true);
end $$;

do $$
declare
  uown uuid := gen_random_uuid(); ucs uuid := gen_random_uuid(); o uuid; pb bigint; r jsonb; rid bigint; n int;
begin
  insert into auth.users (id, email, aud, role, raw_user_meta_data) values
    (uown, 'admissions@qa1059.example.org', 'authenticated', 'authenticated', '{"full_name":"Head"}'),
    (ucs, 'counsellor@qa1059.example.org', 'authenticated', 'authenticated', '{"full_name":"Neha"}');
  o := adm.signup_organisation('QA 1059 College', 'college', 'admissions@qa1059.example.org');
  insert into core.official_domain (account_id, domain) values (core.account_of_org(o), 'qa1059.example.org');
  perform pg_temp.as_user(uown);
  pb := adm.save_programme(o, '{"code":"BBA","name":"BBA"}');
  perform adm.grant_role(o, 'counsellor@qa1059.example.org', 'counsellor', '{"programmes":["BBA"]}');
  perform adm.add_lead(o, jsonb_build_object('full_name', 'Riya', 'phone', '9811900001', 'city', 'Jaipur', 'consent', true, 'programme_id', pb, 'utm', '{"utm_campaign":"bba-27"}'::jsonb));
  perform adm.add_lead(o, jsonb_build_object('full_name', 'Aman', 'phone', '9811900002', 'city', 'Jaipur', 'consent', true));
  perform adm.add_lead(o, jsonb_build_object('full_name', 'Kabir', 'phone', '9811900003', 'city', 'Kota', 'consent', true));

  -- A. count by city; filters; a plain list with chosen columns
  r := adm.report_run(o, '{"dataset":"enquiries","group_by":"city"}');
  if (r -> 'rows' -> 0 ->> 'key') <> 'Jaipur' or (r -> 'rows' -> 0 ->> 'value')::int <> 2 then raise exception 'FAIL A1 %', r; end if;
  r := adm.report_run(o, '{"dataset":"enquiries","columns":["name","city","ad_campaign"],"filters":[{"col":"city","op":"eq","value":"jaipur"},{"col":"ad_campaign","op":"filled"}]}');
  if jsonb_array_length(r -> 'rows') <> 1 or r -> 'rows' -> 0 ->> 'name' <> 'Riya' then raise exception 'FAIL A2 %', r; end if;
  r := adm.report_run(o, '{"dataset":"enquiries","group_by":"city","measure":"sum:score"}');
  if (r -> 'columns' -> 1 ->> 'label') <> 'Total score' then raise exception 'FAIL A3 %', r; end if;
  r := adm.report_run(o, '{"dataset":"enquiries","columns":["name"],"filters":[{"col":"city","op":"in","value":"Kota, Delhi"}]}');
  if jsonb_array_length(r -> 'rows') <> 1 then raise exception 'FAIL A4'; end if;

  -- B. nothing outside the fixed lists; numbers must be numbers
  if not pg_temp.refused(format('select adm.report_run(%L, %L)', o, '{"dataset":"enquiries","columns":["l.full_name; drop table x"]}'), 'Unknown column') then raise exception 'FAIL B1'; end if;
  if not pg_temp.refused(format('select adm.report_run(%L, %L)', o, '{"dataset":"enquiries","columns":["name"],"filters":[{"col":"score","op":"gt","value":"1; select"}]}'), 'needs a number') then raise exception 'FAIL B2'; end if;
  if not pg_temp.refused(format('select adm.report_run(%L, %L)', o, '{"dataset":"secrets","columns":["x"]}'), 'Choose what to count') then raise exception 'FAIL B3'; end if;
  r := adm.report_run(o, $j${"dataset":"enquiries","columns":["name"],"filters":[{"col":"city","op":"eq","value":"x' or '1'='1"}]}$j$);
  if jsonb_array_length(r -> 'rows') <> 0 then raise exception 'FAIL B4: a quote got through'; end if;

  -- C. a scoped counsellor cannot run reports; scheduled reports go only to office people
  perform pg_temp.as_user(ucs);
  if not pg_temp.refused(format('select adm.report_run(%L, %L)', o, '{"dataset":"enquiries","group_by":"city"}'), 'see every enquiry') then raise exception 'FAIL C1'; end if;
  perform pg_temp.as_user(uown);
  if not pg_temp.refused(format('select adm.save_report(%L, %L)', o, '{"name":"By city","spec":{"dataset":"enquiries","group_by":"city"},"schedule":"daily","send_to":["someone@gmail.com"]}'),
     'only to office people') then raise exception 'FAIL C2'; end if;
  rid := adm.save_report(o, '{"name":"By city","spec":{"dataset":"enquiries","group_by":"city"},"chart":"bar","schedule":"daily","send_to":["counsellor@qa1059.example.org"]}');
  perform pg_temp.as_user(null);
  n := adm.reports_send_due();
  if n < 1 or not exists (select 1 from adm.outbox where org_id = o and to_addr = 'counsellor@qa1059.example.org' and subject = 'Report: By city' and body like '%Jaipur | 2%') then
    raise exception 'FAIL C3 % %', n, (select body from adm.outbox where org_id = o and subject = 'Report: By city'); end if;
  if adm.reports_send_due() <> 0 then raise exception 'FAIL C4: sent twice'; end if;
  raise notice 'test-1059: all passed';
end $$;
