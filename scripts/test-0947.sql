-- Self-test for 0947 (accounting export to TallyPrime and Zoho Books). Rolled-back dry run; raises on failure. Builds its own data.
-- One set of books keeps two campuses: receipts of a campus-1 and a campus-2 student and a hand-made journal. Then:
--   * grants: internal helpers closed to signed-in people, the screen functions open to them only (not anon / public);
--   * a cashier is refused; the check lists unmapped accounts and the export refuses them until mapped (or "use our names");
--   * name suggestions (their ledger list) and "accept suggestions"; the Tally file is well-formed, every voucher balances, our
--     own Tally importer stages it with no error, the campus goes out as a cost centre under its mapped name; the export is
--     recorded with the file's SHA-256 and every voucher is marked, so "only not yet exported" finds nothing; a re-export works;
--   * a voucher cancelled after export goes out once as its reversal;
--   * a campus-limited accountant: only their campus, no settings, no masters, sees only their exports;
--   * Zoho: journal CSV with the campus tag column, debits equal credits; masters files for both;
--   * a books-OFF (Finance Basic) organisation: fee receipts and a refund go out as Receipt / Payment vouchers to the chosen
--     ledgers (refused until they are chosen), a cancelled receipt as its reversal.
create function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal2', 'session_id', gen_random_uuid(),
    'amr', jsonb_build_array(jsonb_build_object('method', 'totp')))::text, true);
end $$;
create function pg_temp.try(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'ok'; exception when others then return sqlerrm; end $$;
-- the AMOUNTs of a Tally file's ledger entries (direct children only, not the cost centre allocations)
create function pg_temp.tally_sum(p text) returns numeric language sql as $$
  select coalesce(sum((a::text)::numeric), 0) from unnest(xpath('//ALLLEDGERENTRIES.LIST/AMOUNT/text()', fin._xml_parse(p))) a
$$;
create function pg_temp.occurs(p text, p_what text) returns int language sql as $$
  select (length(p) - length(replace(p, p_what, ''))) / length(p_what)
$$;
grant execute on function pg_temp.as_user(uuid), pg_temp.try(text), pg_temp.tally_sum(text), pg_temp.occurs(text, text) to public;

do $t$
declare
  f uuid := gen_random_uuid(); own uuid := gen_random_uuid(); ac uuid := gen_random_uuid(); ca uuid := gen_random_uuid(); lim uuid := gen_random_uuid();
  bo uuid := gen_random_uuid(); ownb uuid := gen_random_uuid(); acb uuid := gen_random_uuid(); cab uuid := gen_random_uuid(); apb uuid := gen_random_uuid();
  s1 bigint; s2 bigint; o1 uuid; o2 uuid; a1 uuid; a2 uuid; inc bigint; bank bigint; p1 bigint; p2 bigint; rc1 bigint; rc2 bigint; v bigint;
  q1 bigint; rb1 bigint; rb2 bigint; ap bigint; n int; m int; x numeric; j jsonb; r jsonb; r2 jsonb; t text; b bigint; v_from date; v_to date;
  all_types text[] := array['receipt', 'payment', 'journal', 'contra', 'sales', 'purchase', 'credit_note', 'debit_note', 'fees']; lines text[]; cols text[];
  dr numeric := 0; cr numeric := 0; i int; h bigint; st bigint;
begin
  v_from := fin.today() - 30; v_to := fin.today();
  -- ============================================================ 1. grants
  select string_agg(p.oid::regprocedure::text, ', ') into t from pg_proc p join pg_namespace s on s.oid = p.pronamespace
   where s.nspname = 'fin' and (p.proname like '\_acx\_%' or p.proname like 'acx\_%')
     and (has_function_privilege('public', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute')
          or (p.proname like '\_%' and has_function_privilege('authenticated', p.oid, 'execute'))
          or (p.proname not like '\_%' and not has_function_privilege('authenticated', p.oid, 'execute')));
  if t is not null then raise exception 'FAIL 0947 grants: %', t; end if;
  if (select count(*) from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'fin' and p.proname like 'acx\_%') <> 8 then
    raise exception 'FAIL 0947: expected 8 screen functions';
  end if;
  if exists (select 1 from pg_class c where c.relnamespace = 'fin'::regnamespace and c.relname like 'acx\_%' and c.relkind = 'r' and not c.relrowsecurity)
     or has_table_privilege('authenticated', 'fin.acx_done', 'insert') or has_table_privilege('authenticated', 'fin.acx_map', 'update') then
    raise exception 'FAIL 0947: row security or table grants';
  end if;

  -- ============================================================ 2. books with two campuses
  insert into auth.users (id, email, instance_id, aud, role)
  select zz.u, 'qa-0947-' || zz.k || '@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'
    from unnest(array[own, ac, ca, lim, ownb, acb, cab, apb]) with ordinality zz(u, k);
  insert into public.school (name, slug, is_sample) values ('QA 947 Campus One', 'qa-947-' || substr(md5(random()::text), 1, 8), true) returning id, org_id into s1, o1;
  insert into public.school (name, slug, is_sample) values ('QA 947 Campus Two', 'qa-947-' || substr(md5(random()::text), 1, 8), true) returning id, org_id into s2, o2;
  a1 := core.account_of_org(o1); a2 := core.account_of_org(o2);
  perform core.account_merge(a1, a2, 'qa@example.com');
  insert into core.official_domain (account_id, domain) values (a1, 'example.test') on conflict do nothing;  -- fixture: the official-email rule (0988)
  insert into core.organisation (id, name, account_id) values (f, 'Sample - QA 0947 Books', a1);
  insert into core.subscription (org_id, product_code, status) values (f, 'finance', 'active');
  insert into core.membership (org_id, user_id, role, status) values (f, own, 'owner', 'active');
  insert into core.link_fin_route (account_id, source_ref, org_id) values (a1, 'school:' || s1, f), (a1, 'school:' || s2, f)
  on conflict (account_id, source_ref) do update set org_id = excluded.org_id;
  insert into fin.role_grant (org_id, user_id, role) values (f, ac, 'accountant'), (f, ca, 'cashier');
  insert into fin.role_grant (org_id, user_id, role, campuses) values (f, lim, 'accountant', array[s1]);
  perform pg_temp.as_user(own);
  perform fin.setup(f, '29', null);
  perform fin.fee_setup(f);
  select id into inc from fin.account where org_id = f and code = '4100';
  select id into bank from fin.account where org_id = f and code = '1121';
  perform pg_temp.as_user(ac);
  perform fin.add_payers(f, jsonb_build_array(jsonb_build_object('admission_no', 'E1', 'name', 'QA Esha', 'class_key', '5'),
                                              jsonb_build_object('admission_no', 'E2', 'name', 'QA Emil', 'class_key', '5')));
  select id into p1 from fin.payer where org_id = f and admission_no = 'E1';
  select id into p2 from fin.payer where org_id = f and admission_no = 'E2';
  update fin.payer set campus_school_id = s1, campus_student_id = -9471 where id = p1;
  update fin.payer set campus_school_id = s2, campus_student_id = -9472 where id = p2;
  -- a demand run: one fee journal per campus, income lines carrying the campus
  insert into fin.fee_head (org_id, name, kind, account_id) values (f, 'Tuition', 'fee', inc) returning id into h;
  insert into fin.fee_structure (org_id, name, fy, class_key) values (f, 'Class 5', fin.fy(fin.today()), '5') returning id into st;
  insert into fin.fee_structure_line (org_id, structure_id, head_id, amount, split) values (f, st, h, 1000, true);
  insert into fin.fee_instalment (org_id, structure_id, no, label, due_date, percent) values (f, st, 1, 'Year', fin.today(), 100);
  b := fin.generate_demands(f, st, 1::smallint);
  perform pg_temp.as_user(ca);
  rc1 := fin.collect_fee(f, p1, 600, 'cash');
  rc2 := fin.collect_fee(f, p2, 400, 'upi', null, 'UPI-947');
  perform pg_temp.as_user(own);
  insert into fin.voucher (org_id, kind, date, narration) values (f, 'journal', fin.today(), 'QA 0947 & <journal>') returning id into v;
  insert into fin.journal_line (org_id, voucher_id, line_no, account_id, debit, credit) values (f, v, 1, bank, 250, 0), (f, v, 2, inc, 0, 250);
  perform set_config('fin.system', '1', true); perform fin.post_voucher(v); perform set_config('fin.system', '', true);
  select count(*) into n from fin.voucher where org_id = f and status = 'posted' and kind not in ('opening', 'closing') and date between v_from and v_to;
  if n < 3 then raise exception 'FAIL 0947 setup: % vouchers', n; end if;

  -- ============================================================ 3. who may export; the check
  perform pg_temp.as_user(ca);
  t := pg_temp.try(format('select fin.acx_check(%L, %L, %L, %L, %L)', f, 'tally', v_from, v_to, all_types));
  if t !~ 'finance head or an accountant' then raise exception 'FAIL 0947: cashier not refused (%)', t; end if;
  perform pg_temp.as_user(ac);
  j := fin.acx_check(f, 'tally', v_from, v_to, all_types);
  if (j ->> 'docs')::int <> n or jsonb_array_length(j -> 'unmapped') = 0 then raise exception 'FAIL 0947 check: % (expected % vouchers)', j, n; end if;
  t := pg_temp.try(format('select fin.acx_run(%L, %L, %L, %L, %L)', f, 'tally', v_from, v_to, all_types));
  if t !~ 'no Tally ledger name' then raise exception 'FAIL 0947: unmapped accounts not refused (%)', t; end if;
  if pg_temp.try(format('select fin.acx_check(%L, %L, %L, %L, %L)', f, 'tally', v_from, v_to, array['bogus'])) !~ 'Unknown voucher type' then
    raise exception 'FAIL 0947: unknown type accepted';
  end if;

  -- ============================================================ 4. mapping: suggestions from their names, then the rest by hand
  perform fin.acx_names_save(f, 'tally', array[upper((select name from fin.account where id = bank)), 'Something Else Entirely', ' ']);
  j := fin.acx_overview(f);
  if (select e ->> 'suggest' from jsonb_array_elements(j -> 'accounts') e where (e ->> 'id')::bigint = bank) is distinct from upper((select name from fin.account where id = bank)) then
    raise exception 'FAIL 0947: suggestion for the bank account: %', (select e from jsonb_array_elements(j -> 'accounts') e where (e ->> 'id')::bigint = bank);
  end if;
  if (j -> 'names' ->> 'tally')::int <> 2 then raise exception 'FAIL 0947: names kept %', j -> 'names'; end if;
  if fin.acx_accept_suggestions(f, 'tally') < 1 then raise exception 'FAIL 0947: accept suggestions'; end if;
  if (select name from fin.acx_map where org_id = f and target = 'tally' and kind = 'account' and ref_id = bank) is distinct from upper((select name from fin.account where id = bank)) then
    raise exception 'FAIL 0947: suggestion not saved';
  end if;
  select jsonb_agg(jsonb_build_object('kind', 'account', 'id', a.id, 'name', 'T ' || a.name)) into r
    from fin.account a where a.org_id = f and a.id <> bank and exists (select 1 from fin.gl_entry g where g.account_id = a.id);
  r := r || jsonb_build_array(jsonb_build_object('kind', 'campus', 'id', s1, 'name', 'Campus North'));
  perform fin.acx_map_save(f, 'tally', r);
  if pg_temp.try(format('select fin.acx_map_save(%L, %L, %L)', f, 'tally', jsonb_build_array(jsonb_build_object('kind', 'account', 'id', -1, 'name', 'x')))) !~ 'not in these books' then
    raise exception 'FAIL 0947: a stranger account mapped';
  end if;
  perform fin.acx_setting_save(f, jsonb_build_object('target', 'tally', 'campus_cc', true, 'company', 'QA & Co'));
  j := fin.acx_check(f, 'tally', v_from, v_to, all_types);
  if jsonb_array_length(j -> 'unmapped') <> 0 then raise exception 'FAIL 0947: still unmapped %', j -> 'unmapped'; end if;

  -- ============================================================ 5. the Tally file
  r := fin.acx_run(f, 'tally', v_from, v_to, all_types);
  t := r ->> 'file';
  if (r ->> 'docs')::int <> n or pg_temp.occurs(t, '<VOUCHER ') <> n then raise exception 'FAIL 0947 tally: % docs, % vouchers in file', r ->> 'docs', pg_temp.occurs(t, '<VOUCHER '); end if;
  if pg_temp.tally_sum(t) <> 0 then raise exception 'FAIL 0947 tally: entries do not balance (%)', pg_temp.tally_sum(t); end if;
  if position('REMOTEID="eternity-finance-' || (select voucher_id from fin.fee_receipt where id = rc1) || '"' in t) = 0
     or position('<NAME>Campus North</NAME>' in t) = 0 or position('<NAME>QA 947 Campus Two</NAME>' in t) = 0
     or position('<SVCURRENTCOMPANY>QA &amp; Co</SVCURRENTCOMPANY>' in t) = 0 or position('QA 0947 &amp; &lt;journal&gt;' in t) = 0 then
    raise exception 'FAIL 0947 tally: ids, cost centres, company or escaping missing: %', left(t, 3000);
  end if;
  if (r ->> 'hash') <> encode(sha256(convert_to(t, 'UTF8')), 'hex')
     or not exists (select 1 from fin.acx_export e where e.id = (r ->> 'id')::bigint and e.org_id = f and e.docs = n and e.file_hash = r ->> 'hash' and e.created_by = ac)
     or (select count(*) from fin.acx_done d where d.export_id = (r ->> 'id')::bigint) <> n then
    raise exception 'FAIL 0947: export not recorded';
  end if;
  -- our own Tally importer reads it back: every voucher balanced, none in error
  b := fin.import_tally_stage(f, t, 'qa-947.xml');
  select counts into j from fin.import_batch where id = b;
  if (j ->> 'vouchers')::int <> n or (j ->> 'errors')::int <> 0 then raise exception 'FAIL 0947: Tally file read back as %', j; end if;
  perform fin.import_cancel(b);

  -- only not yet exported: nothing; a re-export takes them again
  if pg_temp.try(format('select fin.acx_run(%L, %L, %L, %L, %L)', f, 'tally', v_from, v_to, all_types)) !~ 'Nothing to export' then
    raise exception 'FAIL 0947: exported twice';
  end if;
  if (fin.acx_check(f, 'tally', v_from, v_to, all_types) ->> 'already')::int <> n then raise exception 'FAIL 0947: already-exported count'; end if;
  r2 := fin.acx_run(f, 'tally', v_from, v_to, all_types, null, false);
  if (r2 ->> 'docs')::int <> n or (select count(*) from fin.acx_done d where d.export_id = (r2 ->> 'id')::bigint) <> n then raise exception 'FAIL 0947: re-export'; end if;

  -- ============================================================ 6. cancelled after export: the reversal goes out once
  perform pg_temp.as_user(own);
  perform fin.cancel_voucher(v);
  perform pg_temp.as_user(ac);
  j := fin.acx_check(f, 'tally', v_from, v_to, all_types);
  if (j ->> 'docs')::int <> 1 or (j ->> 'cancels')::int <> 1 then raise exception 'FAIL 0947 cancel check: %', j; end if;
  r := fin.acx_run(f, 'tally', v_from, v_to, all_types);
  t := r ->> 'file';
  if position('REMOTEID="eternity-finance-' || v || '-cancel"' in t) = 0 or position('-X</VOUCHERNUMBER>' in t) = 0
     or position('<LEDGERNAME>' || fin._xesc(upper((select name from fin.account where id = bank))) || '</LEDGERNAME><ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE><AMOUNT>250.00</AMOUNT>' in t) = 0 then
    raise exception 'FAIL 0947: reversal of the cancelled journal: %', t;
  end if;
  if pg_temp.tally_sum(t) <> 0 then raise exception 'FAIL 0947: reversal does not balance'; end if;

  -- ============================================================ 7. a campus-limited accountant
  perform pg_temp.as_user(lim);
  if pg_temp.try(format('select fin.acx_check(%L, %L, %L, %L, %L, %s)', f, 'tally', v_from, v_to, all_types, s2)) !~ 'only your own campuses' then
    raise exception 'FAIL 0947: limited person exported another campus';
  end if;
  if pg_temp.try(format('select fin.acx_setting_save(%L, %L)', f, '{"target":"zoho"}')) !~ 'every campus'
     or pg_temp.try(format('select fin.acx_masters(%L, %L)', f, 'tally')) !~ 'every campus' then
    raise exception 'FAIL 0947: limited person changed settings or took the masters';
  end if;
  j := fin.acx_check(f, 'tally', v_from, v_to, all_types, null, false);
  select count(*) into m from fin.voucher vv join fin.voucher_campus vc on vc.voucher_id = vv.id
   where vv.org_id = f and vv.status = 'posted' and vc.school_id = s1 and vv.kind not in ('opening', 'closing');
  if (j ->> 'docs')::int <> m or (j ->> 'campus')::bigint is distinct from s1 or m < 1 then raise exception 'FAIL 0947 limited check: % (expected %)', j, m; end if;
  r := fin.acx_run(f, 'tally', v_from, v_to, all_types, null, false);
  if position('QA 947 Campus Two' in (r ->> 'file')) > 0 then raise exception 'FAIL 0947: other campus in a limited export'; end if;
  if jsonb_array_length(fin.acx_overview(f) -> 'accounts') <> 0 or jsonb_array_length(fin.acx_overview(f) -> 'history') <> 1 then
    raise exception 'FAIL 0947: limited overview %', fin.acx_overview(f) -> 'history';
  end if;
  execute 'set local role authenticated';
  select count(*) into n from fin.acx_export where org_id = f;
  select count(*) into m from fin.acx_done where org_id = f;
  execute 'reset role';
  if n <> 1 or m <> 0 then raise exception 'FAIL 0947: limited person sees % exports and % marks', n, m; end if;

  -- ============================================================ 8. Zoho journals and both masters files
  perform pg_temp.as_user(ac);
  perform fin.acx_setting_save(f, jsonb_build_object('target', 'zoho', 'campus_cc', true, 'zoho_tag', 'Campus'));
  j := fin.acx_check(f, 'zoho', v_from, v_to, all_types);
  if jsonb_array_length(j -> 'unmapped') = 0 then raise exception 'FAIL 0947: Zoho mapping is separate from Tally'; end if;
  r := fin.acx_run(f, 'zoho', v_from, v_to, all_types, null, true, true);
  lines := string_to_array(rtrim(r ->> 'file', E'\r\n'), E'\r\n');
  if lines[1] <> '"Journal Date","Journal Number","Reference Number","Notes","Currency","Account","Description","Contact Name","Debit","Credit","Status","Campus"' then
    raise exception 'FAIL 0947 zoho header: %', lines[1];
  end if;
  for i in 2 .. cardinality(lines) loop
    cols := string_to_array(substr(lines[i], 2, length(lines[i]) - 2), '","');
    if cardinality(cols) <> 12 then raise exception 'FAIL 0947 zoho row %: %', i, lines[i]; end if;
    dr := dr + coalesce(nullif(cols[9], '')::numeric, 0); cr := cr + coalesce(nullif(cols[10], '')::numeric, 0);
    if cols[11] <> 'Draft' then raise exception 'FAIL 0947 zoho status %', cols[11]; end if;
  end loop;
  if dr <> cr or dr = 0 or position('"QA Esha (E1)"' in r ->> 'file') = 0 or position('QA 947 Campus One' in r ->> 'file') = 0 then
    raise exception 'FAIL 0947 zoho: debit % credit %, contact or campus missing: %', dr, cr, r ->> 'file';
  end if;
  r := fin.acx_masters(f, 'zoho');
  if split_part(r ->> 'file', E'\r\n', 1) <> '"Account Name","Account Code","Account Type","Description"' or (r ->> 'docs')::int < 5 then
    raise exception 'FAIL 0947 zoho masters: %', left(r ->> 'file', 500);
  end if;
  perform fin.acx_setting_save(f, jsonb_build_object('target', 'tally', 'campus_cc', true, 'cc_category', 'Campuses', 'debtors_by_party', true));
  r := fin.acx_masters(f, 'tally', fin.today() + 1);
  t := r ->> 'file';
  perform fin._xml_parse(t);
  if position('<COSTCATEGORY NAME="Campuses"' in t) = 0 or position('<COSTCENTRE NAME="Campus North"' in t) = 0
     or position('<LEDGER NAME="QA Esha (E1)"' in t) = 0 or position('<PARENT>Sundry Debtors</PARENT>' in t) = 0
     or position('<LEDGER NAME="' || fin._xesc(upper((select name from fin.account where id = bank)))  in t) > 0 then
    raise exception 'FAIL 0947 tally masters: %', left(t, 4000);
  end if;
  if (select count(*) from fin.acx_export where org_id = f and kind = 'masters') <> 2 then raise exception 'FAIL 0947: masters not recorded'; end if;

  -- ============================================================ 9. books OFF: fee receipts and refunds
  insert into core.organisation (id, name) values (bo, 'Sample - QA 0947 Basic');
  perform core._fin_basic_provision(bo);
  insert into core.official_domain (account_id, domain) select core.account_of_org(bo), 'example.test' where core.account_of_org(bo) is not null on conflict do nothing;
  insert into core.membership (org_id, user_id, role, status) values (bo, ownb, 'owner', 'active');
  insert into fin.role_grant (org_id, user_id, role) values (bo, acb, 'accountant'), (bo, cab, 'cashier'), (bo, apb, 'approver');
  perform pg_temp.as_user(ownb);
  perform fin.fee_setup(bo);
  if fin.books_on(bo) then raise exception 'FAIL 0947 setup: Basic has books'; end if;
  perform pg_temp.as_user(acb);
  perform fin.add_payers(bo, jsonb_build_array(jsonb_build_object('admission_no', 'B1', 'name', 'QA Basic One', 'class_key', '5')));
  select id into q1 from fin.payer where org_id = bo and admission_no = 'B1';
  perform pg_temp.as_user(cab);
  rb1 := fin.collect_fee(bo, q1, 1000, 'cash');
  rb2 := fin.collect_fee(bo, q1, 500, 'upi', null, 'UPI-B');
  perform pg_temp.as_user(acb);
  ap := fin.fee_refund(bo, q1, null, 300, null, 'left early');
  if ap is not null then
    perform pg_temp.as_user(apb); perform fin.approval_decide(ap, true); perform pg_temp.as_user(acb);
    if fin.fee_refund(bo, q1, null, 300, null, 'left early') is not null then raise exception 'FAIL 0947 setup: refund not done'; end if;
  end if;
  if (fin.acx_overview(bo) ->> 'books')::boolean then raise exception 'FAIL 0947: overview says books on'; end if;
  j := fin.acx_check(bo, 'tally', v_from, v_to, array['fees']);
  if (j ->> 'docs')::int <> 3 or jsonb_array_length(j -> 'missing') = 0 then raise exception 'FAIL 0947 Basic check: %', j; end if;
  if pg_temp.try(format('select fin.acx_run(%L, %L, %L, %L, %L)', bo, 'tally', v_from, v_to, array['fees'])) !~ 'fee ledgers' then
    raise exception 'FAIL 0947: Basic export without fee ledgers';
  end if;
  perform fin.acx_setting_save(bo, jsonb_build_object('target', 'tally', 'fee_bank_ledger', 'HDFC Bank', 'fee_cash_ledger', 'Cash', 'fee_income_ledger', 'Fees Received'));
  r := fin.acx_run(bo, 'tally', v_from, v_to, array['fees']);
  t := r ->> 'file';
  if (r ->> 'docs')::int <> 3 or pg_temp.occurs(t, 'VCHTYPE="Receipt"') <> 2 or pg_temp.occurs(t, 'VCHTYPE="Payment"') <> 1 or pg_temp.tally_sum(t) <> 0
     or position('<LEDGERNAME>Cash</LEDGERNAME><ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE><AMOUNT>-1000.00</AMOUNT>' in t) = 0
     or position('<LEDGERNAME>HDFC Bank</LEDGERNAME><ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE><AMOUNT>300.00</AMOUNT>' in t) = 0
     or position('<LEDGERNAME>Fees Received</LEDGERNAME><ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE><AMOUNT>500.00</AMOUNT>' in t) = 0 then
    raise exception 'FAIL 0947 Basic file: %', t;
  end if;
  -- the UPI receipt is cancelled after export: its reversal goes out
  perform pg_temp.as_user(cab);
  ap := fin.fee_cancel_receipt(bo, rb2, 'entered twice');
  if ap is not null then
    perform pg_temp.as_user(apb); perform fin.approval_decide(ap, true); perform pg_temp.as_user(cab);
    perform fin.fee_cancel_receipt(bo, rb2, 'entered twice');
  end if;
  if (select status from fin.fee_receipt where id = rb2) <> 'cancelled' then raise exception 'FAIL 0947 setup: receipt not cancelled'; end if;
  perform pg_temp.as_user(acb);
  r := fin.acx_run(bo, 'tally', v_from, v_to, array['fees']);
  t := r ->> 'file';
  if (r ->> 'docs')::int <> 1 or position('REMOTEID="eternity-fee-receipt-' || rb2 || '-cancel"' in t) = 0
     or position('<LEDGERNAME>HDFC Bank</LEDGERNAME><ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE><AMOUNT>500.00</AMOUNT>' in t) = 0 then
    raise exception 'FAIL 0947 Basic reversal: %', t;
  end if;
  r := fin.acx_masters(bo, 'tally');
  if position('<LEDGER NAME="HDFC Bank"' in (r ->> 'file')) = 0 or position('<PARENT>Bank Accounts</PARENT>' in (r ->> 'file')) = 0 then
    raise exception 'FAIL 0947 Basic masters: %', r ->> 'file';
  end if;
  perform set_config('request.jwt.claims', '{}', true);
  if pg_temp.try(format('select fin.acx_overview(%L)', f)) = 'ok' then raise exception 'FAIL 0947: overview open to strangers'; end if;
  raise notice 'test-0947 passed';
end $t$;
