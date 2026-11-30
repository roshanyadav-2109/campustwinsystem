-- Eternity HR self-test for migration 0288: challans, allocation of TDS challans to people, Form 130 Part A, Form 138 file.
-- Run through scripts/dry-run.py with the migration (it rolls back). Any failure raises 'FAIL ...'.
begin;

create or replace function pg_temp.denied(p_sql text) returns boolean language plpgsql as $$
begin
  execute p_sql;
  return false;
exception when others then
  if sqlerrm ~* 'syntax error|does not exist|ambiguous|invalid input|unrecognized|TEST BUG' then raise exception 'TEST BUG: % in %', sqlerrm, p_sql; end if;
  return true;
end $$;
grant execute on function pg_temp.denied(text) to public;
-- the same, but the refusal must contain a phrase (so a wrong reason does not pass)
create or replace function pg_temp.denied_with(p_sql text, p_pat text) returns boolean language plpgsql as $$
begin
  execute p_sql;
  return false;
exception when others then
  if sqlerrm ~* 'syntax error|does not exist|ambiguous|invalid input|unrecognized' then raise exception 'TEST BUG: % in %', sqlerrm, p_sql; end if;
  if sqlerrm !~* p_pat then raise exception 'WRONG REASON: "%" does not match "%" for %', sqlerrm, p_pat, p_sql; end if;
  return true;
end $$;
grant execute on function pg_temp.denied_with(text, text) to public;
create or replace function pg_temp.g(n int) returns text language sql as $$ select repeat('^', n) $$;
create or replace function pg_temp.chk(lbl text, got numeric, want numeric) returns void language plpgsql as $$
begin
  if got is distinct from want then raise exception 'FAIL %: got %, wanted %', lbl, got, want; end if;
end $$;
-- number of ^-separated fields on the n-th line of a file
create or replace function pg_temp.fields(file text, n int) returns int language sql as $$
  select array_length(string_to_array((string_to_array(rtrim(file, E'\r\n'), E'\r\n'))[n], '^'), 1)
$$;
create or replace function pg_temp.field(file text, n int, f int) returns text language sql as $$
  select (string_to_array((string_to_array(rtrim(file, E'\r\n'), E'\r\n'))[n], '^'))[f]
$$;

do $$
declare
  ua uuid; ub uuid; o1 uuid; o2 uuid; ea bigint; eb bigint; ec bigint; ed bigint; fem bigint; x2 bigint;
  ch1 bigint; ch2 bigint; ch3 bigint; chp bigint; chq bigint; chs1 bigint; chs2 bigint; chv bigint; pf bigint; esi bigint; pt bigint; lwf bigint;
  r jsonb; f text; want text; j jsonb; i int; n int; t numeric; k text;
begin
  select id into ua from auth.users order by created_at limit 1;
  select id into ub from auth.users where id <> ua order by created_at limit 1;
  if ub is null then raise exception 'SETUP: need two logins on this project'; end if;

  -- ============================================================ state codes
  if exists (select 1 from unnest(hr.states()) s where hr._f138_state(s) is null) then raise exception 'FAIL a state has no return code'; end if;
  if (select count(distinct hr._f138_state(s)) from unnest(hr.states()) s) <> cardinality(hr.states()) then raise exception 'FAIL two states share a code'; end if;
  if hr._f138_state('Karnataka') <> '15' or hr._f138_state('Delhi') <> '09' or hr._f138_state('Telangana') <> '36' or hr._f138_state('Ladakh') <> '37' then raise exception 'FAIL state code values'; end if;

  -- ============================================================ setup
  insert into core.organisation (name, kind) values ('Sample — HR challans one', 'business') returning id into o1;
  insert into core.organisation (name, kind) values ('Sample — HR challans two', 'business') returning id into o2;
  insert into core.subscription (org_id, product_code, status) values (o1, 'hr', 'active'), (o2, 'hr', 'active');
  insert into core.membership (org_id, user_id, role) values (o1, ua, 'owner'), (o2, ub, 'owner');
  insert into hr.role_grant (org_id, user_id, role) values (o1, ua, 'payroll');
  insert into hr.settings (org_id, brand_name, default_state) values (o1, 'Sample challans', 'Karnataka');

  insert into hr.employee (org_id, code, full_name, date_of_joining) values (o1, 'A1', 'Asha Patel', '2022-01-01') returning id into ea;
  insert into hr.employee (org_id, code, full_name, date_of_joining) values (o1, 'B1', 'Bina Shah', '2022-01-01') returning id into eb;
  insert into hr.employee (org_id, code, full_name, date_of_joining) values (o1, 'C1', 'Chandan Rao', '2022-01-01') returning id into ec;
  insert into hr.employee (org_id, code, full_name, date_of_joining) values (o1, 'D1', 'Divya Nair', '2022-01-01') returning id into ed;
  insert into hr.employee (org_id, code, full_name, date_of_joining, user_id) values (o1, 'F1', 'Fem Login', '2022-01-01', ub) returning id into fem;
  insert into hr.employee (org_id, code, full_name, date_of_joining) values (o2, 'X1', 'Other Org', '2022-01-01') returning id into x2;
  insert into hr.employee_secret (org_id, employee_id, pan_enc) values (o1, ea, hr._enc('ABCPA1234A', hr._org_key(o1))), (o1, eb, hr._enc('BCDPB2345B', hr._org_key(o1)));
  -- C1 has no PAN on record

  -- what payroll posted: tax deducted by month (gross is the pay of the month)
  insert into hr.stat_ledger (org_id, employee_id, month, gross, taxable, tds) values
    (o1, ea, '2026-04-01', 100000, 100000, 5000), (o1, ea, '2026-05-01', 100000, 100000, 5000),
    (o1, eb, '2026-04-01', 60000, 60000, 2000), (o1, ec, '2026-05-01', 50000, 50000, 1500),
    (o1, ed, '2026-07-01', 90000, 90000, 3000), (o1, fem, '2026-04-01', 40000, 40000, 0),
    (o2, x2, '2026-04-01', 40000, 40000, 900);

  perform hr.save_stat_setting(o1, '{"tan":"BLRF02329F","employer_pan":"AAACE1234F","legal_name":"Sample Traders Pvt Ltd"}');

  -- ============================================================ challans: PF, ESI, PT, LWF
  if not pg_temp.denied_with(format('select hr.save_challan(%L, null, %L)', o1, '{"kind":"pf","period":"2026-04-01","paid_on":"2026-05-10","amount":5000,"trrn":"12345"}'), 'TRRN') then raise exception 'FAIL short TRRN'; end if;
  pf := hr.save_challan(o1, null, '{"kind":"pf","period":"2026-04-15","paid_on":"2026-05-10","amount":5000,"trrn":"1234567890123","note":"April ECR"}');
  if (select period from hr.challan where id = pf) <> date '2026-04-01' then raise exception 'FAIL pf period not first of month'; end if;
  if not pg_temp.denied_with(format('select hr.save_challan(%L, null, %L)', o1, '{"kind":"pf","period":"2026-04-01","paid_on":"2026-05-11","amount":10,"trrn":"1234567890123"}'), 'already recorded') then raise exception 'FAIL duplicate TRRN'; end if;
  esi := hr.save_challan(o1, null, '{"kind":"esi","period":"2026-04-01","paid_on":"2026-05-11","amount":1200.50,"challan_no":"ESI-77"}');
  pt := hr.save_challan(o1, null, '{"kind":"pt","period":"2026-04-01","state":"Karnataka","paid_on":"2026-05-12","amount":200,"ref_no":"GRN 5"}');
  lwf := hr.save_challan(o1, null, '{"kind":"lwf","period":"2026-06-01","state":"Karnataka","paid_on":"2026-07-12","amount":40}');
  if not pg_temp.denied_with(format('select hr.save_challan(%L, null, %L)', o1, '{"kind":"pt","period":"2026-04-01","state":"Atlantis","paid_on":"2026-05-12","amount":200}'), 'state') then raise exception 'FAIL unknown state'; end if;
  if not pg_temp.denied_with(format('select hr.save_challan(%L, null, %L)', o1, '{"kind":"esi","period":"2026-04-01","paid_on":"2027-12-31","amount":5,"challan_no":"E"}'), 'future') then raise exception 'FAIL future date'; end if;
  perform pg_temp.chk('challans listed', jsonb_array_length(hr.challans_list(o1)), 4);
  perform pg_temp.chk('pt filter', jsonb_array_length(hr.challans_list(o1, 'pt')), 1);
  perform pg_temp.chk('date filter', jsonb_array_length(hr.challans_list(o1, null, '2026-05-11', '2026-05-31')), 2);
  if not pg_temp.denied(format('select hr.set_challan_alloc(%s, %s, %L, 100)', pf, ea, '2026-04-01')) then raise exception 'FAIL allocating a non-TDS challan'; end if;
  perform hr.void_challan(lwf, 'entered twice');
  if (select void_at from hr.challan where id = lwf) is null then raise exception 'FAIL void'; end if;
  if not pg_temp.denied_with(format('select hr.void_challan(%s, %L)', pf, ' '), 'why') then raise exception 'FAIL void needs a reason'; end if;

  -- ============================================================ TDS challans
  if not pg_temp.denied_with(format('select hr.save_challan(%L, null, %L)', o1, '{"kind":"tds","fy_start":"2026-04-01","quarter":1,"bsr_code":"051030","serial_no":"17","tax_amt":7000,"paid_on":"2026-05-07"}'), 'BSR') then raise exception 'FAIL short BSR'; end if;
  if not pg_temp.denied_with(format('select hr.save_challan(%L, null, %L)', o1, '{"kind":"tds","fy_start":"2026-04-01","quarter":1,"bsr_code":"0510308","serial_no":"17","tax_amt":7000.50,"paid_on":"2026-05-07"}'), 'whole rupees') then raise exception 'FAIL paise on a challan'; end if;
  ch1 := hr.save_challan(o1, null, '{"kind":"tds","fy_start":"2026-04-01","quarter":1,"bsr_code":"0510308","serial_no":"17","tax_amt":7000,"paid_on":"2026-05-07"}');
  ch2 := hr.save_challan(o1, null, '{"kind":"tds","fy_start":"2026-04-01","quarter":1,"bsr_code":"6360208","serial_no":"281","tax_amt":6500,"interest_amt":100,"paid_on":"2026-06-07"}');
  if not pg_temp.denied_with(format('select hr.save_challan(%L, null, %L)', o1, '{"kind":"tds","fy_start":"2026-04-01","quarter":1,"bsr_code":"0510308","serial_no":"17","tax_amt":10,"paid_on":"2026-05-07"}'), 'already recorded') then raise exception 'FAIL duplicate challan'; end if;
  perform pg_temp.chk('total with interest', (select amount from hr.challan where id = ch2), 6600);
  if (select minor_head from hr.challan where id = ch1) <> '200' then raise exception 'FAIL default minor head'; end if;

  -- ============================================================ allocation
  -- ch1 (7,000) cannot take April and May both (5000 + 2000 + 5000 + 1500 ...): April alone is exactly 7,000
  j := hr.allocate_challan_month(ch1, '2026-04-15');
  perform pg_temp.chk('april people', (j ->> 'people')::numeric, 2);
  perform pg_temp.chk('april amount', (j ->> 'amount')::numeric, 7000);
  perform pg_temp.chk('again takes nothing more', (hr.allocate_challan_month(ch1, '2026-04-01') ->> 'people')::numeric, 0);
  -- May's 6,500 does not fit on a challan with 0 room left: all or nothing
  if not pg_temp.denied_with(format('select hr.allocate_challan_month(%s, %L)', ch1, '2026-05-01'), 'room for') then raise exception 'FAIL challan full'; end if;
  if (select count(*) from hr.challan_alloc where challan_id = ch1 and month = '2026-05-01') <> 0 then raise exception 'FAIL partial allocation left behind'; end if;
  j := hr.allocate_challan_month(ch2, '2026-05-01');
  perform pg_temp.chk('may people', (j ->> 'people')::numeric, 2);
  perform pg_temp.chk('may amount', (j ->> 'amount')::numeric, 6500);
  perform pg_temp.chk('allocated on challan', (hr.challan_get(ch2) ->> 'allocated')::numeric, 6500);
  -- guards
  if not pg_temp.denied_with(format('select hr.set_challan_alloc(%s, %s, %L, 6000)', ch1, ea, '2026-04-01'), 'more than') then raise exception 'FAIL over the tax deducted'; end if;
  if not pg_temp.denied_with(format('select hr.set_challan_alloc(%s, %s, %L, 100)', ch1, ea, '2026-07-01'), 'outside the quarter') then raise exception 'FAIL month outside quarter'; end if;
  if not pg_temp.denied_with(format('select hr.set_challan_alloc(%s, %s, %L, 100)', ch1, x2, '2026-04-01'), 'no tax was deducted') then raise exception 'FAIL other organisation person'; end if;
  if not pg_temp.denied_with(format('select hr.set_challan_alloc(%s, %s, %L, 100)', ch1, fem, '2026-04-01'), 'no tax was deducted') then raise exception 'FAIL person with no tax'; end if;
  if not pg_temp.denied_with(format('select hr.set_challan_alloc(%s, %s, %L, 100, %L)', ch2, ea, '2026-06-01', '2026-09-30'), 'no tax was deducted') then raise exception 'FAIL no tax in June'; end if;
  if not pg_temp.denied_with(format('select hr.save_challan(%L, %s, %L)', o1, ch2, '{"tax_amt":6000,"paid_on":"2026-06-07","bsr_code":"6360208","serial_no":"281","fy_start":"2026-04-01","quarter":1}'), 'less than what is already allocated') then raise exception 'FAIL lowering a challan below its allocations'; end if;
  if not pg_temp.denied_with(format('select hr.save_challan(%L, %s, %L)', o1, ch2, '{"tax_amt":6500,"paid_on":"2026-06-07","bsr_code":"6360208","serial_no":"281","fy_start":"2026-04-01","quarter":2}'), 'another quarter') then raise exception 'FAIL moving an allocated challan'; end if;
  -- another organisation's challan cannot be saved against this organisation, nor read
  if not pg_temp.denied(format('select hr.save_challan(%L, %s, %L)', o2, ch1, '{"tax_amt":7000,"paid_on":"2026-05-07","bsr_code":"0510308","serial_no":"17","fy_start":"2026-04-01","quarter":1}')) then raise exception 'FAIL challan of another organisation'; end if;

  -- ============================================================ Form 138 file, Q1 by hand
  -- missing deductor details first
  r := hr.form138_file(o1, '2026-04-01', 1, '2026-07-01', 77);
  if (r ->> 'ready')::boolean then raise exception 'FAIL ready without deductor details'; end if;
  if not exists (select 1 from jsonb_array_elements_text(r -> 'problems') p where p ~ 'Fill in the deductor') then raise exception 'FAIL missing deductor problem'; end if;
  perform hr.save_tds_deductor(o1, '{"deductor_type":"K","addr1":"12 MG ROAD","state":"Karnataka","pincode":"560001","email":"hr@example.com","phone":"8012345678",
    "resp_name":"Ravi Kumar","resp_designation":"Finance Head","resp_pan":"abcpk1234k","resp_addr1":"12 MG ROAD","resp_state":"Karnataka","resp_pincode":"560001",
    "resp_email":"ravi@example.com","resp_phone":"9876543210"}');
  r := hr.form138_file(o1, '2026-04-01', 1, '2026-07-01', 77);
  if jsonb_array_length(r -> 'problems') <> 0 then raise exception 'FAIL unexpected problems: %', r -> 'problems'; end if;
  if not (r ->> 'ready')::boolean then raise exception 'FAIL not ready'; end if;
  f := r ->> 'file';
  want := '1^FH^SL1^R^01072026^77^D^BLRF02329F^1^Eternity HR' || pg_temp.g(8) || E'\r\n'
    || '2^BH^1^2^138' || pg_temp.g(8) || 'BLRF02329F' || pg_temp.g(2) || 'AAACE1234F^202728^202627^Q1^SAMPLE TRADERS PVT LTD^INDIA^12 MG ROAD' || pg_temp.g(5)
    || '15^560001^hr@example.com^91^8012345678' || pg_temp.g(2) || 'K^RAVI KUMAR^FINANCE HEAD^12 MG ROAD' || pg_temp.g(5)
    || '15^560001^ravi@example.com^INDIA^91^9876543210' || pg_temp.g(2) || '13600.00' || pg_temp.g(5) || 'N' || pg_temp.g(7) || 'ABCPK1234K' || pg_temp.g(13) || E'\r\n'
    || '3^CD^1^1^2^N^^7000.00^0.00^0.00^0.00^7000.00^C^^0510308^^17^^07052026^^7000.00^7000.00^200^0.00^0.00' || pg_temp.g(5) || E'\r\n'
    || '4^DD^1^1^1^O^^ABCPA1234A^ASHA PATEL' || pg_temp.g(6) || '1002' || pg_temp.g(3) || 'Y^30042026^100000.00' || pg_temp.g(4) || '5000.00^5000.00' || pg_temp.g(2) || '30042026' || pg_temp.g(2) || '07052026' || pg_temp.g(16) || E'\r\n'
    || '5^DD^1^2^1^O^^BCDPB2345B^BINA SHAH' || pg_temp.g(6) || '1002' || pg_temp.g(3) || 'Y^30042026^60000.00' || pg_temp.g(4) || '2000.00^2000.00' || pg_temp.g(2) || '30042026' || pg_temp.g(2) || '07052026' || pg_temp.g(16) || E'\r\n'
    || '6^CD^1^2^2^N^^6500.00^100.00^0.00^0.00^6600.00^C^^6360208^^281^^07062026^^6500.00^6500.00^200^100.00^0.00' || pg_temp.g(5) || E'\r\n'
    || '7^DD^1^3^2^O^^ABCPA1234A^ASHA PATEL' || pg_temp.g(6) || '1002' || pg_temp.g(3) || 'Y^31052026^100000.00' || pg_temp.g(4) || '5000.00^5000.00' || pg_temp.g(2) || '31052026' || pg_temp.g(2) || '07062026' || pg_temp.g(16) || E'\r\n'
    || '8^DD^1^4^2^O^^PANNOTAVBL^CHANDAN RAO' || pg_temp.g(6) || '1002' || pg_temp.g(3) || 'Y^31052026^50000.00' || pg_temp.g(4) || '1500.00^1500.00' || pg_temp.g(2) || '31052026' || pg_temp.g(2) || '07062026' || pg_temp.g(16) || E'\r\n';
  if f is distinct from want then raise exception E'FAIL whole file differs.\nGOT:\n%\nWANT:\n%', replace(f, E'\r', '<CR>'), replace(want, E'\r', '<CR>'); end if;
  -- the layout rules, checked independently of the literal above
  perform pg_temp.chk('FH fields', pg_temp.fields(f, 1), 18);
  perform pg_temp.chk('BH fields', pg_temp.fields(f, 2), 72);
  perform pg_temp.chk('CD fields', pg_temp.fields(f, 3), 30);
  perform pg_temp.chk('DD fields', pg_temp.fields(f, 4), 45);
  perform pg_temp.chk('CD2 fields', pg_temp.fields(f, 6), 30);
  perform pg_temp.chk('DD4 fields', pg_temp.fields(f, 8), 45);
  if right(f, 2) <> E'\r\n' or f ~ E'[^\r]\n' or f ~ '[^ -~\r\n]' then raise exception 'FAIL line endings or characters'; end if;
  perform pg_temp.chk('BH 47 = sum of CD 12', pg_temp.field(f, 2, 47)::numeric, pg_temp.field(f, 3, 12)::numeric + pg_temp.field(f, 6, 12)::numeric);
  perform pg_temp.chk('CD1 21 = sum of its DD', pg_temp.field(f, 3, 21)::numeric, pg_temp.field(f, 4, 25)::numeric + pg_temp.field(f, 5, 25)::numeric);
  perform pg_temp.chk('CD2 22 = sum of its DD', pg_temp.field(f, 6, 22)::numeric, pg_temp.field(f, 7, 24)::numeric + pg_temp.field(f, 8, 24)::numeric);
  perform pg_temp.chk('DD count in CD1', pg_temp.field(f, 3, 5)::numeric, 2);
  perform pg_temp.chk('lines', (r -> 'counts' ->> 'lines')::numeric, 8);
  if not exists (select 1 from jsonb_array_elements_text(r -> 'warnings') w where w ~ 'PANNOTAVBL' and w ~ 'C1 Chandan Rao') then raise exception 'FAIL PAN warning'; end if;

  -- a payroll re-post deletes and re-writes the ledger: allocations survive and the file is unchanged
  delete from hr.stat_ledger where org_id = o1 and month = '2026-04-01';
  perform pg_temp.chk('allocations survive a re-post', (select count(*) from hr.challan_alloc where challan_id = ch1), 2);
  insert into hr.stat_ledger (org_id, employee_id, month, gross, taxable, tds) values
    (o1, ea, '2026-04-01', 100000, 100000, 5000), (o1, eb, '2026-04-01', 60000, 60000, 2000), (o1, fem, '2026-04-01', 40000, 40000, 0);
  if (hr.form138_file(o1, '2026-04-01', 1, '2026-07-01', 77) ->> 'file') is distinct from want then raise exception 'FAIL file changed after a re-post'; end if;
  -- ... and a re-post that changes the tax is reported, not hidden
  update hr.stat_ledger set tds = 4500 where org_id = o1 and employee_id = ea and month = '2026-04-01';
  r := hr.form138_file(o1, '2026-04-01', 1, '2026-07-01', 77);
  if (r ->> 'ready')::boolean or not exists (select 1 from jsonb_array_elements_text(r -> 'problems') p where p ~ 'A1 Asha Patel, Apr 2026: tax deducted 4500') then raise exception 'FAIL changed tax not reported: %', r -> 'problems'; end if;
  update hr.stat_ledger set tds = 5000 where org_id = o1 and employee_id = ea and month = '2026-04-01';
  -- tax deducted but not on any challan
  update hr.stat_ledger set tds = 5500 where org_id = o1 and employee_id = ea and month = '2026-05-01';
  r := hr.form138_file(o1, '2026-04-01', 1, '2026-07-01', 77);
  if (r ->> 'ready')::boolean or not exists (select 1 from jsonb_array_elements_text(r -> 'problems') p where p ~ 'May 2026: tax deducted 5500, on challans 5000') then raise exception 'FAIL unallocated tax not reported'; end if;
  perform pg_temp.chk('quarter view: May open people', (hr.tds_quarter(o1, '2026-04-01', 1) -> 'months' -> 1 ->> 'people_open')::numeric, 1);
  update hr.stat_ledger set tds = 5000 where org_id = o1 and employee_id = ea and month = '2026-05-01';
  perform pg_temp.chk('quarter view: April allocated', (hr.tds_quarter(o1, '2026-04-01', 1) -> 'months' -> 0 ->> 'allocated')::numeric, 7000);
  perform pg_temp.chk('quarter view: nothing open', (select sum((m ->> 'people_open')::numeric) from jsonb_array_elements(hr.tds_quarter(o1, '2026-04-01', 1) -> 'months') m), 0);

  -- ============================================================ Form 130 Part A
  j := hr.form130_part_a(o1, ea, '2026-04-01');
  perform pg_temp.chk('part a q1 deducted', (j -> 'quarters' -> 0 ->> 'tax_deducted')::numeric, 10000);
  perform pg_temp.chk('part a q1 on challans', (j -> 'quarters' -> 0 ->> 'tax_on_challans')::numeric, 10000);
  perform pg_temp.chk('part a q1 deposits', jsonb_array_length(j -> 'quarters' -> 0 -> 'deposits'), 2);
  if j -> 'quarters' -> 0 -> 'deposits' -> 0 ->> 'bsr_code' <> '0510308' or j -> 'quarters' -> 0 -> 'deposits' -> 0 ->> 'serial_no' <> '17'
     or j -> 'quarters' -> 0 -> 'deposits' -> 1 ->> 'paid_on' <> '2026-06-07' then raise exception 'FAIL part a challan details: %', j -> 'quarters' -> 0; end if;
  perform pg_temp.chk('part a other quarters empty', jsonb_array_length(j -> 'quarters' -> 1 -> 'deposits'), 0);

  -- ============================================================ Q2: a split month, and the token of the earlier statement
  chs1 := hr.save_challan(o1, null, '{"kind":"tds","fy_start":"2026-04-01","quarter":2,"bsr_code":"0510308","serial_no":"31","tax_amt":1000,"paid_on":"2026-08-07"}');
  chs2 := hr.save_challan(o1, null, '{"kind":"tds","fy_start":"2026-04-01","quarter":2,"bsr_code":"0510308","serial_no":"32","tax_amt":2000,"paid_on":"2026-08-08"}');
  perform hr.set_challan_alloc(chs1, ed, '2026-07-01', 1000);
  perform hr.set_challan_alloc(chs2, ed, '2026-07-01', 2000);
  if not pg_temp.denied_with(format('select hr.set_challan_alloc(%s, %s, %L, 2001)', chs2, ed, '2026-07-01'), 'more than') then raise exception 'FAIL splitting past the tax'; end if;
  r := hr.form138_file(o1, '2026-04-01', 2, '2026-10-01', 78);
  if (r ->> 'ready')::boolean or not exists (select 1 from jsonb_array_elements_text(r -> 'problems') p where p ~ 'token number of the regular statement filed for Q1') then raise exception 'FAIL token required for Q2: %', r -> 'problems'; end if;
  if not pg_temp.denied_with(format('select hr.save_tds_filing(%L, %L, 1, %L)', o1, '2026-04-01', '12345'), 'tds_filing|check|violates') then raise exception 'FAIL short token'; end if;
  perform hr.save_tds_filing(o1, '2026-04-01', 1, '123456789012345', '2026-07-30');
  r := hr.form138_file(o1, '2026-04-01', 2, '2026-10-01', 78);
  if not (r ->> 'ready')::boolean then raise exception 'FAIL q2 not ready: %', r -> 'problems'; end if;
  f := r ->> 'file';
  if pg_temp.field(f, 2, 9) <> '123456789012345' or pg_temp.field(f, 2, 52) <> 'Y' or pg_temp.field(f, 2, 18) <> 'Q2' then raise exception 'FAIL q2 header: %', split_part(f, E'\r\n', 2); end if;
  -- the 90,000 gross is shared in proportion to the tax: 30,000 and 60,000
  if pg_temp.field(f, 4, 20) <> '30000.00' or pg_temp.field(f, 6, 20) <> '60000.00' then raise exception 'FAIL gross split: % / %', pg_temp.field(f, 4, 20), pg_temp.field(f, 6, 20); end if;
  if not exists (select 1 from jsonb_array_elements_text(r -> 'warnings') w where w ~ 'split over more than one challan') then raise exception 'FAIL split warning'; end if;
  -- the earlier quarter's file has nothing of Q2
  perform pg_temp.chk('q1 unchanged by q2 challans', pg_temp.fields(hr.form138_file(o1, '2026-04-01', 1, '2026-07-01', 79) ->> 'file', 2), 72);

  -- Q4, and years before the new form
  r := hr.form138_file(o1, '2026-04-01', 4);
  if (r ->> 'available')::boolean or r ->> 'reason' !~ 'not published' then raise exception 'FAIL q4 must say not available'; end if;
  r := hr.form138_file(o1, '2025-04-01', 1);
  if (r ->> 'available')::boolean or r ->> 'reason' !~ '24Q' then raise exception 'FAIL old year'; end if;

  -- ============================================================ void releases people
  chv := hr.save_challan(o1, null, '{"kind":"tds","fy_start":"2026-04-01","quarter":3,"bsr_code":"0510308","serial_no":"90","tax_amt":50,"paid_on":"2026-10-07"}');
  insert into hr.stat_ledger (org_id, employee_id, month, gross, taxable, tds) values (o1, ea, '2026-10-01', 10000, 10000, 50);
  perform hr.set_challan_alloc(chv, ea, '2026-10-01', 50);
  perform hr.void_challan(chv, 'wrong BSR');
  perform pg_temp.chk('void releases allocations', (select count(*) from hr.challan_alloc where challan_id = chv), 0);
  if not pg_temp.denied_with(format('select hr.set_challan_alloc(%s, %s, %L, 50)', chv, ea, '2026-10-01'), 'cancelled') then raise exception 'FAIL allocating on a cancelled challan'; end if;
  if not pg_temp.denied_with(format('select hr.save_challan(%L, %s, %L)', o1, chv, '{"tax_amt":60,"paid_on":"2026-10-07","bsr_code":"0510308","serial_no":"90","fy_start":"2026-04-01","quarter":3}'), 'cancelled') then raise exception 'FAIL editing a cancelled challan'; end if;
  -- the same BSR, date and serial may be entered again after a cancellation
  perform hr.save_challan(o1, null, '{"kind":"tds","fy_start":"2026-04-01","quarter":3,"bsr_code":"0510308","serial_no":"90","tax_amt":50,"paid_on":"2026-10-07"}');

  -- ============================================================ receipts
  k := 'hr/' || o1 || '/challan/' || ch1 || '/abc.pdf';
  if not pg_temp.denied_with(format('select hr.set_challan_receipt(%s, %L, %L, %L)', ch1, 'hr/' || o2 || '/challan/' || ch1 || '/abc.pdf', 'application/pdf', 'x'), 'does not belong') then raise exception 'FAIL receipt key of another organisation'; end if;
  if not pg_temp.denied_with(format('select hr.set_challan_receipt(%s, %L, %L, %L)', ch1, 'hr/' || o1 || '/challan/' || ch2 || '/abc.pdf', 'application/pdf', 'x'), 'does not belong') then raise exception 'FAIL receipt key of another challan'; end if;
  if hr.set_challan_receipt(ch1, k, 'application/pdf', 'Challan 17.pdf') is not null then raise exception 'FAIL first receipt returned an old key'; end if;
  if hr.challan_receipt(ch1) ->> 'key' <> k then raise exception 'FAIL receipt read'; end if;
  if (hr.challan_get(ch1) ->> 'has_receipt')::boolean is not true or hr.challan_get(ch1) ? 'receipt_key' then raise exception 'FAIL challan_get must not expose the key'; end if;
  if hr.set_challan_receipt(ch1, 'hr/' || o1 || '/challan/' || ch1 || '/def.pdf', 'application/pdf', 'again.pdf') <> k then raise exception 'FAIL replaced receipt does not return the old key'; end if;
  if hr.clear_challan_receipt(ch1) is null then raise exception 'FAIL clear receipt'; end if;
  if hr.challan_receipt(ch1) is not null then raise exception 'FAIL receipt after clearing'; end if;

  -- ============================================================ people without a role, and the closed tables
  perform hr.set_challan_receipt(ch1, 'hr/' || o1 || '/challan/' || ch1 || '/zzz.pdf', 'application/pdf', 'z');
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  -- the employee sees only their own Part A
  j := hr.form130_part_a(o1, fem, '2026-04-01');
  perform pg_temp.chk('own part a', jsonb_array_length(j -> 'quarters'), 4);
  if not pg_temp.denied(format('select hr.form130_part_a(%L, %s, %L)', o1, ea, '2026-04-01')) then raise exception 'FAIL part a of another person'; end if;
  if not pg_temp.denied(format('select hr.challans_list(%L)', o1)) then raise exception 'FAIL challan list by employee'; end if;
  if hr.challan_get(ch1) is not null then raise exception 'FAIL challan read by employee'; end if;
  if not pg_temp.denied(format('select hr.save_challan(%L, null, %L)', o1, '{"kind":"esi","period":"2026-04-01","paid_on":"2026-05-11","amount":5,"challan_no":"Z"}')) then raise exception 'FAIL challan written by employee'; end if;
  if not pg_temp.denied(format('select hr.set_challan_alloc(%s, %s, %L, 1)', ch1, ea, '2026-04-01')) then raise exception 'FAIL allocation by employee'; end if;
  if not pg_temp.denied(format('select hr.form138_file(%L, %L, 1)', o1, '2026-04-01')) then raise exception 'FAIL file by employee'; end if;
  if hr.challan_receipt(ch1) is not null then raise exception 'FAIL receipt by employee'; end if;
  if not pg_temp.denied(format('select hr.save_tds_deductor(%L, %L)', o1, '{"resp_name":"X"}')) then raise exception 'FAIL deductor by employee'; end if;
  if not pg_temp.denied(format('select hr.save_tds_filing(%L, %L, 2, %L)', o1, '2026-04-01', '123456789012345')) then raise exception 'FAIL filing token by employee'; end if;
  if not pg_temp.denied('select count(*) from hr.challan') then raise exception 'FAIL challan table readable directly'; end if;
  if not pg_temp.denied('select count(*) from hr.challan_alloc') then raise exception 'FAIL alloc table readable directly'; end if;
  if not pg_temp.denied('select count(*) from hr.tds_deductor') then raise exception 'FAIL deductor table readable directly'; end if;
  if not pg_temp.denied('select count(*) from hr.tds_filing') then raise exception 'FAIL filing table readable directly'; end if;
  if not pg_temp.denied(format('insert into hr.challan_alloc (org_id, challan_id, employee_id, month, amount, deducted_on) values (%L, %s, %s, %L, 1, %L)', o1, ch1, ea, '2026-04-01', '2026-04-30')) then raise exception 'FAIL direct allocation insert'; end if;
  reset role;

  -- an Accounts login may record challans and read them, but not change deductor details
  insert into hr.role_grant (org_id, user_id, role) values (o1, ub, 'accounts');
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform hr.save_challan(o1, null, '{"kind":"esi","period":"2026-05-01","paid_on":"2026-06-11","amount":5,"challan_no":"ACC-1"}');
  perform pg_temp.chk('accounts reads challans', jsonb_array_length(hr.challans_list(o1, 'esi')), 2);
  if not pg_temp.denied(format('select hr.save_tds_deductor(%L, %L)', o1, '{"resp_name":"X"}')) then raise exception 'FAIL deductor by accounts'; end if;
  reset role;

  raise notice 'test-0288 OK';
end $$;

rollback;
