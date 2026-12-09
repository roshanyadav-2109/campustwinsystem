-- Self-test for 0850 (store and purchase workflow). Builds two schools of its own (no sample data needed) and checks:
-- the whole flow (vendors, slabs, request, approval chain, quotations, choice, order, goods receipt into the inventory, Finance bill,
-- store issue with acknowledgement and returns, reorder suggestions), the refusals (own approval, wrong approver, over-receiving, a blacklisted
-- vendor, a choice that is not L1, stock below zero, a direct write), who sees what (requester, other staff, head of department, store desk,
-- principal, Management) and that one school never sees or touches another's rows. Rolled back.
begin;
-- 0874 switched Basic auto-provisioning on (a new campus would be routed to its own Basic org); this test builds its own
-- Finance orgs, so it is switched off inside this rolled-back transaction
update core.fin_basic_config set auto_provision = false where id; update core.ops_basic_config set auto_provision = false where id;
create function pg_temp.act(p_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform set_config('request.headers', '{}', true);
  perform set_config('role', 'authenticated', true);
end $$;
create function pg_temp.su() returns void language plpgsql as $$
begin perform set_config('role', 'postgres', true); perform set_config('request.jwt.claims', '{}', true); end $$;
create function pg_temp.try(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'ok'; exception when others then return sqlerrm; end $$;

do $$
declare
  s1 bigint; s2 bigint; d1 bigint; o1 bigint; o2 bigint; pr1 bigint; m1 bigint; t1 bigint; t2 bigint; h1 bigint; k1 bigint; ttl_h bigint; ttl_k bigint;
  uo1 uuid := gen_random_uuid(); uo2 uuid := gen_random_uuid(); upr uuid := gen_random_uuid(); um uuid := gen_random_uuid(); ut1 uuid := gen_random_uuid();
  ut2 uuid := gen_random_uuid(); uh uuid := gen_random_uuid(); uk uuid := gen_random_uuid();
  v1 bigint; v2 bigint; v3 bigint; v4 bigint; it_paper bigint; it_pens bigint; req bigint; req2 bigint; req3 bigint; req4 bigint; req5 bigint; q1 bigint; q2 bigint; q3 bigint;
  rl1 bigint; rl2 bigint; po bigint; pol1 bigint; pol2 bigint; g1 bigint; g2 bigint; iss bigint; r text; n int; v numeric; st text; vno text;
begin
  insert into public.school (name, slug, is_sample, institution_type) values ('Sample - QA 0850 One', 'sample-qa-0850-one', true, 'college') returning id into s1;  -- part 1 runs as a college (departments, HoD positions); part 2 makes it a school
  insert into public.school (name, slug, is_sample) values ('Sample - QA 0850 Two', 'sample-qa-0850-two', true) returning id into s2;
  insert into public.department (school_id, code, name) values (s1, 'QA50', 'QA Science 0850') returning id into d1;
  insert into auth.users (id, email, aud, role) values
    (uo1, 'qa-0850-o1@example.com', 'authenticated', 'authenticated'), (uo2, 'qa-0850-o2@example.com', 'authenticated', 'authenticated'),
    (upr, 'qa-0850-pr@example.com', 'authenticated', 'authenticated'), (um, 'qa-0850-m@example.com', 'authenticated', 'authenticated'),
    (ut1, 'qa-0850-t1@example.com', 'authenticated', 'authenticated'), (ut2, 'qa-0850-t2@example.com', 'authenticated', 'authenticated'),
    (uh, 'qa-0850-h@example.com', 'authenticated', 'authenticated'), (uk, 'qa-0850-k@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (s1, 'QA Office One', 'qa-0850-o1@example.com', 'office') returning id into o1;
  insert into public.staff (school_id, full_name, email, role) values (s2, 'QA Office Two', 'qa-0850-o2@example.com', 'office') returning id into o2;
  insert into public.staff (school_id, full_name, email, role) values (s1, 'QA Principal', 'qa-0850-pr@example.com', 'principal') returning id into pr1;
  insert into public.staff (school_id, full_name, email, role) values (s1, 'QA Management', 'qa-0850-m@example.com', 'management') returning id into m1;
  insert into public.staff (school_id, full_name, email, role) values (s1, 'QA Teacher One', 'qa-0850-t1@example.com', 'subject_teacher') returning id into t1;
  insert into public.staff (school_id, full_name, email, role) values (s1, 'QA Teacher Two', 'qa-0850-t2@example.com', 'subject_teacher') returning id into t2;
  insert into public.staff (school_id, full_name, email, role) values (s1, 'QA Head of Dept', 'qa-0850-h@example.com', 'subject_teacher') returning id into h1;
  insert into public.staff (school_id, full_name, email, role) values (s1, 'QA Store Keeper', 'qa-0850-k@example.com', 'subject_teacher') returning id into k1;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (uo1, 'staff', 'QA Office One', s1, o1), (uo2, 'staff', 'QA Office Two', s2, o2),
    (upr, 'staff', 'QA Principal', s1, pr1), (um, 'staff', 'QA Management', s1, m1), (ut1, 'staff', 'QA Teacher One', s1, t1), (ut2, 'staff', 'QA Teacher Two', s1, t2),
    (uh, 'staff', 'QA Head of Dept', s1, h1), (uk, 'staff', 'QA Store Keeper', s1, k1);
  insert into public.position_title (school_id, name, access_type, scope_level) values (s1, 'QA Head of Department', 'dept_head', 'department') returning id into ttl_h;
  insert into public.position_title (school_id, name, access_type, scope_level) values (s1, 'QA Stores Officer', 'inventory_head', 'campus') returning id into ttl_k;
  insert into public.staff_position (school_id, staff_id, title_id, department_id) values (s1, h1, ttl_h, d1);
  insert into public.staff_position (school_id, staff_id, title_id) values (s1, k1, ttl_k);
  -- stock: one item already in the store (5 reams), reorder level 10
  insert into ops.inventory_item (school_id, name, category, unit, min_stock) values (s1, 'QA Paper 0850', 'Stationery', 'ream', 10) returning id into it_paper;
  insert into ops.inventory_move (school_id, item_id, kind, qty, note) values (s1, it_paper, 'received', 5, 'QA opening');

  -- ---- approval slabs: the office (an Operations admin, app.ops_admin) and Management set them; a teacher cannot
  perform pg_temp.act(uo1);
  r := pg_temp.try($q$select public.pur_slabs_save('[{"chain":["head"]}]')$q$);
  if r <> 'ok' then raise exception 'FAIL the office could not set the slabs: %', r; end if;
  perform pg_temp.su(); perform pg_temp.act(ut1);
  r := pg_temp.try($q$select public.pur_slabs_save('[{"chain":["head"]}]')$q$);
  if r not like '%Only the Operations head, the office, the principal or Management%' then raise exception 'FAIL teacher set slabs: %', r; end if;
  perform pg_temp.su(); perform pg_temp.act(um);
  r := pg_temp.try($q$select public.pur_slabs_save('[{"up_to":10000,"chain":["dept_head"]},{"up_to":5000,"chain":["head"]},{"chain":["head"]}]')$q$);
  if r not like '%higher than the one before%' then raise exception 'FAIL slab limits out of order: %', r; end if;
  r := pg_temp.try($q$select public.pur_slabs_save('[{"up_to":10000,"chain":["dept_head"]},{"up_to":50000,"chain":["head"]}]')$q$);
  if r not like '%leave its limit empty%' then raise exception 'FAIL last slab with a limit: %', r; end if;
  r := pg_temp.try($q$select public.pur_slabs_save('[{"chain":["head","head"]}]')$q$);
  if r not like '%only once%' then raise exception 'FAIL a repeated approver: %', r; end if;
  r := pg_temp.try($q$select public.pur_slabs_save('[{"chain":["janitor"]}]')$q$);
  if r not like '%Check the slabs%' then raise exception 'FAIL an unknown approver level: %', r; end if;
  perform public.pur_slabs_save('[{"up_to":10000,"chain":["dept_head"]},{"up_to":100000,"chain":["dept_head","head"]},{"chain":["dept_head","head","management"]}]'::jsonb);
  perform public.pur_setting_save(25000, 2, 10);  -- the rules part 1 checks (two quotations above Rs 25,000), not the college standard
  perform pg_temp.su();
  select count(*) into n from ops.pur_slab where school_id = s1; if n <> 3 then raise exception 'FAIL % slabs saved', n; end if;

  -- ---- vendors: the store keeper; a teacher cannot; formats and duplicates
  perform pg_temp.act(uk);
  v1 := public.pur_vendor_save('{"name":"QA Alpha Traders","gstin":"27aapfu0939f1zv","pan":"aapfu0939f","phone":"9800000001","categories":["Stationery","Lab"]}'::jsonb);
  v2 := public.pur_vendor_save('{"name":"QA Beta Supplies","categories":["Stationery"]}'::jsonb);
  v3 := public.pur_vendor_save('{"name":"QA Gamma Mart"}'::jsonb);
  v4 := public.pur_vendor_save('{"name":"QA Delta Bad"}'::jsonb);
  perform public.pur_vendor_status(v4, 'blacklisted', 'Supplied damaged goods twice');
  r := pg_temp.try($q$select public.pur_vendor_save('{"name":"QA Bad Gst","gstin":"12345"}')$q$);
  if r not like '%GSTIN is not in the right format%' then raise exception 'FAIL bad GSTIN allowed: %', r; end if;
  r := pg_temp.try($q$select public.pur_vendor_save('{"name":"QA Bad Pan","pan":"123"}')$q$);
  if r not like '%PAN is not in the right format%' then raise exception 'FAIL bad PAN allowed: %', r; end if;
  r := pg_temp.try($q$select public.pur_vendor_save('{"name":"qa alpha traders"}')$q$);
  if r not like '%already exists%' then raise exception 'FAIL duplicate vendor name allowed: %', r; end if;
  r := pg_temp.try(format($q$select public.pur_vendor_status(%s, 'blacklisted')$q$, v3));
  if r not like '%Say why%' then raise exception 'FAIL blacklisted without a reason: %', r; end if;
  r := pg_temp.try($q$insert into ops.pur_vendor (school_id, name) values (1, 'Direct')$q$);
  if r not like '%permission denied%' then raise exception 'FAIL a direct write was allowed: %', r; end if;
  perform pg_temp.su();
  if (select gstin from ops.pur_vendor where id = v1) <> '27AAPFU0939F1ZV' then raise exception 'FAIL GSTIN not upper-cased'; end if;
  perform pg_temp.act(ut1);
  r := pg_temp.try($q$select public.pur_vendor_save('{"name":"QA Teacher Vendor"}')$q$);
  if r not like '%Only the store desk%' then raise exception 'FAIL a teacher saved a vendor: %', r; end if;
  if exists (select 1 from ops.pur_vendor) then raise exception 'FAIL a teacher reads the vendors'; end if;
  perform pg_temp.su();

  -- ---- a teacher raises a request: 20 reams (from the stock list) at 300 and free-text pens
  perform pg_temp.act(ut1);
  req := public.pur_request_save(jsonb_build_object('department_id', d1, 'purpose', 'Practical exams', 'lines', jsonb_build_array(
    jsonb_build_object('item_id', it_paper, 'qty', 20, 'est_rate', 300), jsonb_build_object('description', 'QA Marker pens', 'unit', 'box', 'qty', 10, 'est_rate', 50, 'category', 'Stationery'))));
  select est_total, status, req_no into v, st, vno from ops.pur_request where id = req;
  if v <> 6500 or st <> 'draft' or vno is not null then raise exception 'FAIL draft: total %, status %, number %', v, st, vno; end if;
  r := pg_temp.try($q$select public.pur_request_save('{"purpose":"No items","dept_name":"X","lines":[]}')$q$);
  if r not like '%at least one item%' then raise exception 'FAIL empty request allowed: %', r; end if;
  r := pg_temp.try($q$select public.pur_request_save('{"purpose":"x","dept_name":"X","lines":[{"description":"a","qty":1}]}')$q$);
  if r not like '%what it is needed for%' then raise exception 'FAIL no purpose allowed: %', r; end if;
  r := pg_temp.try($q$select public.pur_request_save('{"purpose":"Bad qty","dept_name":"X","lines":[{"description":"a","qty":0}]}')$q$);
  if r not like '%enter the quantity%' then raise exception 'FAIL zero quantity allowed: %', r; end if;
  perform public.pur_request_submit(req);
  select status, req_no into st, vno from ops.pur_request where id = req;
  if st <> 'pending' or vno not like 'PR/%/0001' then raise exception 'FAIL submitted: %, %', st, vno; end if;
  r := pg_temp.try(format('select public.pur_request_submit(%s)', req));
  if r not like '%already been sent%' then raise exception 'FAIL submitted twice: %', r; end if;
  r := pg_temp.try(format($q$select public.pur_request_save('{"id":%s,"purpose":"Changed","dept_name":"X","lines":[{"description":"a","qty":1}]}')$q$, req));
  if r not like '%Only a draft%' then raise exception 'FAIL edited a sent request: %', r; end if;
  r := pg_temp.try(format($q$select public.pur_request_decide(%s, 'approve')$q$, req));
  if r not like '%own request%' then raise exception 'FAIL approved own request: %', r; end if;
  perform pg_temp.su();
  select count(*) into n from ops.pur_step where request_id = req and status = 'pending'; if n <> 1 then raise exception 'FAIL % pending steps (HoD only)', n; end if;

  -- ---- the stock list for the form: names for any staff member, figures only for the store desk
  perform pg_temp.act(ut1);
  select count(*) into n from public.pur_item_list() where name = 'QA Paper 0850' and stock is null; if n <> 1 then raise exception 'FAIL the stock list: a teacher sees stock figures or no item (%)', n; end if;
  perform pg_temp.su(); perform pg_temp.act(uk);
  select count(*) into n from public.pur_item_list() where name = 'QA Paper 0850' and stock = 5; if n <> 1 then raise exception 'FAIL the store keeper does not see the stock figures'; end if;
  perform pg_temp.su();

  -- ---- who sees the request
  perform pg_temp.act(ut2);
  if exists (select 1 from ops.pur_request) or exists (select 1 from ops.pur_request_line) or exists (select 1 from ops.pur_step) then raise exception 'FAIL another teacher sees the request'; end if;
  r := pg_temp.try(format($q$select public.pur_request_decide(%s, 'approve')$q$, req));
  if r not like '%Head of Department, not for you%' then raise exception 'FAIL another teacher approved: %', r; end if;
  perform pg_temp.su(); perform pg_temp.act(uh);
  select count(*) into n from ops.pur_request where id = req; if n <> 1 then raise exception 'FAIL the head of department does not see the request'; end if;
  select count(*) into n from ops.pur_request_line where request_id = req; if n <> 2 then raise exception 'FAIL head of department sees % lines', n; end if;
  r := pg_temp.try(format($q$select public.pur_request_decide(%s, 'reject')$q$, req));
  if r not like '%Say why%' then raise exception 'FAIL rejected without a reason: %', r; end if;
  perform public.pur_request_decide(req, 'approve', 'Needed for practicals');
  perform pg_temp.su();
  select status into st from ops.pur_request where id = req; if st <> 'approved' then raise exception 'FAIL not approved: %', st; end if;
  perform pg_temp.act(uh);
  r := pg_temp.try(format($q$select public.pur_request_decide(%s, 'approve')$q$, req));
  if r not like '%not waiting%' then raise exception 'FAIL approved twice: %', r; end if;
  perform pg_temp.su(); perform pg_temp.act(ut1);
  r := pg_temp.try(format($q$select public.pur_quote_save('{"request_id":%s,"vendor_id":%s,"rates":[]}')$q$, req, v1));
  if r not like '%Only the store desk%' then raise exception 'FAIL requester saved a quotation: %', r; end if;
  perform pg_temp.su();

  -- ---- quotations
  perform pg_temp.act(uk);
  select id into rl1 from ops.pur_request_line where request_id = req and line_no = 1; select id into rl2 from ops.pur_request_line where request_id = req and line_no = 2;
  r := pg_temp.try(format($q$select public.pur_quote_save('{"request_id":%s,"vendor_id":%s,"rates":[{"line_id":%s,"rate":290}]}')$q$, req, v1, rl1));
  if r not like '%Enter the rate for item 2%' then raise exception 'FAIL a quotation without every rate: %', r; end if;
  r := pg_temp.try(format($q$select public.pur_quote_save('{"request_id":%s,"vendor_id":%s,"rates":[{"line_id":%s,"rate":290},{"line_id":%s,"rate":48}]}')$q$, req, v4, rl1, rl2));
  if r not like '%blacklisted%' then raise exception 'FAIL a blacklisted vendor quoted: %', r; end if;
  r := pg_temp.try(format($q$select public.pur_quote_save('{"request_id":%s,"vendor_id":%s,"doc_url":"http://x.example/q.pdf","rates":[{"line_id":%s,"rate":290},{"line_id":%s,"rate":48}]}')$q$, req, v1, rl1, rl2));
  if r not like '%https://%' then raise exception 'FAIL a non-https document link: %', r; end if;
  q1 := public.pur_quote_save(format($q$ {"request_id":%s,"vendor_id":%s,"gst_percent":12,"terms":"Net 30","delivery_days":7,"doc_url":"https://drive.example/q1","rates":[{"line_id":%s,"rate":290},{"line_id":%s,"rate":48}]} $q$, req, v1, rl1, rl2)::jsonb);
  q2 := public.pur_quote_save(format($q$ {"request_id":%s,"vendor_id":%s,"gst_percent":12,"rates":[{"line_id":%s,"rate":300},{"line_id":%s,"rate":50}]} $q$, req, v2, rl1, rl2)::jsonb);
  q3 := public.pur_quote_save(format($q$ {"request_id":%s,"vendor_id":%s,"gst_percent":18,"rates":[{"line_id":%s,"rate":280},{"line_id":%s,"rate":55}]} $q$, req, v3, rl1, rl2)::jsonb);
  perform pg_temp.su();
  select amount into v from ops.pur_quote where id = q1; if v <> 6280 then raise exception 'FAIL quote one amount %', v; end if;
  select amount into v from ops.pur_quote where id = q3; if v <> 6150 then raise exception 'FAIL quote three amount %', v; end if;
  perform pg_temp.act(uk);
  r := pg_temp.try(format($q$select public.pur_quote_save('{"request_id":%s,"vendor_id":%s,"rates":[{"line_id":%s,"rate":1},{"line_id":%s,"rate":1}]}')$q$, req, v1, rl1, rl2));
  if r not like '%already quoted%' then raise exception 'FAIL a second quote by the same vendor: %', r; end if;
  -- L1 including GST is quote one (7033.60); quote three is 7257, quote two 7280
  r := pg_temp.try(format('select public.pur_quote_choose(%s, %s)', req, q3));
  if r not like '%not the lowest%' then raise exception 'FAIL chose a dearer quotation without a reason: %', r; end if;
  perform public.pur_quote_choose(req, q3, 'Faster delivery and the lab asked for this brand');
  select chosen_quote_id into v from ops.pur_request where id = req; if v <> q3 then raise exception 'FAIL choice not kept'; end if;
  perform public.pur_quote_choose(req, q1);
  perform pg_temp.su();
  if (select choice_reason from ops.pur_request where id = req) is not null then raise exception 'FAIL old reason kept'; end if;

  -- ---- purchase order: made from the chosen quotation; a draft cannot receive; cancel and make again
  perform pg_temp.act(uk);
  po := public.pur_po_create(jsonb_build_object('request_id', req, 'delivery_date', (current_date + 10)::text, 'delivery_terms', 'At the main store', 'payment_terms', '30 days'));
  perform pg_temp.su();
  select po_no, status, total into vno, st, v from ops.pur_po where id = po;
  if vno not like 'PO/%/0001' or st <> 'draft' or v <> 7033.60 then raise exception 'FAIL order: %, %, %', vno, st, v; end if;
  if (select status from ops.pur_request where id = req) <> 'ordered' then raise exception 'FAIL request not marked ordered'; end if;
  perform pg_temp.act(uk);
  r := pg_temp.try(format($q$select public.pur_grn_create('{"po_id":%s,"lines":[]}')$q$, po));
  if r not like '%issued order%' then raise exception 'FAIL received against a draft: %', r; end if;
  r := pg_temp.try(format($q$select public.pur_po_create('{"request_id":%s}')$q$, req));
  if r not like '%approved request that has no order%' then raise exception 'FAIL second order for the request: %', r; end if;
  r := pg_temp.try(format($q$select public.pur_quote_delete(%s)$q$, q2));
  if r not like '%already has an order%' then raise exception 'FAIL a quotation removed after the order: %', r; end if;
  perform public.pur_po_cancel(po, 'Wrong delivery address');
  perform pg_temp.su();
  if (select status from ops.pur_request where id = req) <> 'approved' then raise exception 'FAIL request not back to approved after the cancel'; end if;
  perform pg_temp.act(uk);
  po := public.pur_po_create(jsonb_build_object('request_id', req, 'delivery_terms', 'At the main store'));
  perform public.pur_po_issue(po);
  perform pg_temp.su();
  select po_no into vno from ops.pur_po where id = po; if vno not like 'PO/%/0002' then raise exception 'FAIL second number %', vno; end if;
  select id into pol1 from ops.pur_po_line where po_id = po and line_no = 1; select id into pol2 from ops.pur_po_line where po_id = po and line_no = 2;
  select tax into v from ops.pur_po_line where id = pol1; if v <> 696 then raise exception 'FAIL GST on line one %', v; end if;

  -- ---- goods receipt: partial, rejected qty, a free-text line becomes a stock item; over-receipt refused
  perform pg_temp.act(uk);
  g1 := public.pur_grn_create(format($q$ {"po_id":%s,"challan_no":"CH-77","lines":[{"po_line_id":%s,"accepted":15,"rejected":2,"remarks":"2 reams wet"},{"po_line_id":%s,"accepted":10,"new_item_name":"QA Marker pens"}]} $q$, po, pol1, pol2)::jsonb);
  perform pg_temp.su();
  select status into st from ops.pur_po where id = po; if st <> 'partly_received' then raise exception 'FAIL status after a partial receipt: %', st; end if;
  select stock into v from ops.inventory_item where id = it_paper; if v <> 20 then raise exception 'FAIL paper stock % (5 + 15 accepted)', v; end if;
  select id, stock into it_pens, v from ops.inventory_item where school_id = s1 and name = 'QA Marker pens'; if it_pens is null or v <> 10 then raise exception 'FAIL pens stock %', v; end if;
  select received_qty, rejected_qty into v, n from ops.pur_po_line where id = pol1; if v <> 15 or n <> 2 then raise exception 'FAIL line received % rejected %', v, n; end if;
  if (select count(*) from ops.pur_grn_line where grn_id = g1 and move_id is not null) <> 2 then raise exception 'FAIL grn lines not linked to stock moves'; end if;
  perform pg_temp.act(uk);
  r := pg_temp.try(format($q$select public.pur_grn_create('{"po_id":%s,"lines":[{"po_line_id":%s,"accepted":10}]}')$q$, po, pol1));
  if r not like '%more is due on this order%' then raise exception 'FAIL over-receipt allowed: %', r; end if;
  r := pg_temp.try(format($q$select public.pur_po_close_short(%s, 'x')$q$, po));
  if r not like '%Say why%' then raise exception 'FAIL closed short with no reason: %', r; end if;
  g2 := public.pur_grn_create(format($q$ {"po_id":%s,"lines":[{"po_line_id":%s,"accepted":5}]} $q$, po, pol1)::jsonb);
  perform pg_temp.su();
  select status into st from ops.pur_po where id = po; if st <> 'received' then raise exception 'FAIL status after full receipt: %', st; end if;
  select stock into v from ops.inventory_item where id = it_paper; if v <> 25 then raise exception 'FAIL paper stock after the second receipt %', v; end if;
  select count(*) into n from ops.inventory_move where item_id = it_paper and kind = 'received'; if n <> 3 then raise exception 'FAIL % received movements for paper (opening + 2 GRNs)', n; end if;
  select grn_no into vno from ops.pur_grn where id = g2; if vno not like 'GRN/%/0002' then raise exception 'FAIL GRN number %', vno; end if;

  -- ---- store issue, acknowledgement, returns
  perform pg_temp.act(uk);
  r := pg_temp.try(format($q$select public.pur_issue_create('{"item_id":%s,"qty":1000,"dept_name":"Science","to_name":"x"}')$q$, it_paper));
  if r not like '%Not enough in stock%' then raise exception 'FAIL issued more than the stock: %', r; end if;
  iss := public.pur_issue_create(jsonb_build_object('item_id', it_paper, 'qty', 8, 'department_id', d1, 'to_staff_id', t1, 'purpose', 'Practical exam'));
  perform pg_temp.su();
  select stock into v from ops.inventory_item where id = it_paper; if v <> 17 then raise exception 'FAIL stock after the issue %', v; end if;
  perform pg_temp.act(ut2);
  if exists (select 1 from ops.store_issue) then raise exception 'FAIL another teacher sees the issue'; end if;
  r := pg_temp.try(format('select public.pur_issue_ack(%s)', iss));
  if r not like '%Only the person who received it%' then raise exception 'FAIL another teacher acknowledged: %', r; end if;
  perform pg_temp.su(); perform pg_temp.act(ut1);
  select count(*) into n from ops.store_issue; if n <> 1 then raise exception 'FAIL the receiver sees % issues', n; end if;
  perform public.pur_issue_ack(iss, 'Received 8 reams');
  r := pg_temp.try(format('select public.pur_issue_ack(%s)', iss));
  if r not like '%already acknowledged%' then raise exception 'FAIL acknowledged twice: %', r; end if;
  perform pg_temp.su();
  if (select status from ops.store_issue where id = iss) <> 'acknowledged' then raise exception 'FAIL issue not acknowledged'; end if;
  perform pg_temp.act(uk);
  perform public.pur_issue_return(iss, 3, 'good', null);
  r := pg_temp.try(format($q$select public.pur_issue_return(%s, 6, 'good')$q$, iss));
  if r not like '%still out%' then raise exception 'FAIL returned more than issued: %', r; end if;
  r := pg_temp.try(format($q$select public.pur_issue_return(%s, 2, 'damaged')$q$, iss));
  if r not like '%what is wrong%' then raise exception 'FAIL damaged return without a note: %', r; end if;
  perform public.pur_issue_return(iss, 2, 'damaged', 'Torn wrappers');
  perform public.pur_issue_return(iss, 3, 'good', null);
  perform pg_temp.su();
  select stock into v from ops.inventory_item where id = it_paper; if v <> 23 then raise exception 'FAIL stock after returns % (17 + 3 + 3; damaged not stocked)', v; end if;
  select status into st from ops.store_issue where id = iss; if st <> 'returned' then raise exception 'FAIL issue status %', st; end if;

  -- ---- reorder suggestions: paper is at 23 (above its level of 10); issue down to 8 and it is listed
  perform pg_temp.act(uk);
  select count(*) into n from public.pur_reorder_list(); if n <> 0 then raise exception 'FAIL % items listed while stock is fine', n; end if;
  perform public.pur_issue_create(jsonb_build_object('item_id', it_paper, 'qty', 15, 'dept_name', 'Office', 'to_name', 'QA Clerk'));
  select suggested into v from public.pur_reorder_list() where item_id = it_paper;
  if v <> 12 then raise exception 'FAIL suggested % (min 10 x 2 - 8 in stock)', v; end if;
  req2 := public.pur_reorder_draft(array[it_paper]);
  select count(*) into n from public.pur_reorder_list() where suggested > 0; if n <> 0 then raise exception 'FAIL still suggested while a draft request exists'; end if;
  r := pg_temp.try(format('select public.pur_reorder_draft(array[%s])', it_paper));
  if r not like '%already on order%' then raise exception 'FAIL a second reorder draft: %', r; end if;
  perform pg_temp.su(); perform pg_temp.act(ut1);
  r := pg_temp.try('select * from public.pur_reorder_list()');
  if r not like '%Only the store desk%' then raise exception 'FAIL a teacher sees reorder suggestions: %', r; end if;
  perform pg_temp.su();
  if not (select reorder from ops.pur_request where id = req2) then raise exception 'FAIL reorder flag'; end if;

  -- ---- a large request goes HoD, principal, Management in order; the wrong person cannot jump the queue
  perform pg_temp.act(ut1);
  req3 := public.pur_request_save(jsonb_build_object('department_id', d1, 'purpose', 'Lab equipment', 'lines', jsonb_build_array(jsonb_build_object('description', 'QA Microscopes', 'qty', 10, 'est_rate', 20000))));
  perform public.pur_request_submit(req3);
  perform pg_temp.su();
  select count(*) into n from ops.pur_step where request_id = req3 and status = 'pending'; if n <> 3 then raise exception 'FAIL % steps for 200000', n; end if;
  perform pg_temp.act(uh);
  select count(*) into n from public.pur_my_queue() q where q = req3; if n <> 1 then raise exception 'FAIL the HoD queue lacks the request (%)', n; end if;
  if not (public.pur_my_access() ->> 'staff')::boolean or (public.pur_my_access() ->> 'desk')::boolean then raise exception 'FAIL access summary of the HoD'; end if;
  perform pg_temp.su(); perform pg_temp.act(upr);
  select count(*) into n from public.pur_my_queue() q where q = req3; if n <> 0 then raise exception 'FAIL the principal has the request in the queue before the HoD decided'; end if;
  r := pg_temp.try(format($q$select public.pur_request_decide(%s, 'approve')$q$, req3));
  if r not like '%Head of Department, not for you%' then raise exception 'FAIL the principal jumped the HoD step: %', r; end if;
  perform pg_temp.su(); perform pg_temp.act(uh); perform public.pur_request_decide(req3, 'approve');
  perform pg_temp.su(); perform pg_temp.act(um);
  r := pg_temp.try(format($q$select public.pur_request_decide(%s, 'approve')$q$, req3));
  if r not like '%Principal, not for you%' then raise exception 'FAIL Management jumped the principal step: %', r; end if;
  perform pg_temp.su(); perform pg_temp.act(upr); perform public.pur_request_decide(req3, 'approve');
  perform pg_temp.su();
  select status into st from ops.pur_request where id = req3; if st <> 'pending' then raise exception 'FAIL approved before Management: %', st; end if;
  perform pg_temp.act(um);
  select count(*) into n from ops.pur_request; if n < 3 then raise exception 'FAIL Management sees % requests', n; end if;
  perform public.pur_request_decide(req3, 'approve');
  perform pg_temp.su();
  select status into st from ops.pur_request where id = req3; if st <> 'approved' then raise exception 'FAIL not approved by the full chain: %', st; end if;
  -- a quotation far above the estimate cannot become an order
  perform pg_temp.act(uk);
  select id into rl1 from ops.pur_request_line where request_id = req3;
  q1 := public.pur_quote_save(format($q$ {"request_id":%s,"vendor_id":%s,"gst_percent":18,"rates":[{"line_id":%s,"rate":30000}]} $q$, req3, v1, rl1)::jsonb);
  r := pg_temp.try(format('select public.pur_quote_choose(%s, %s)', req3, q1));
  if r not like '%rule is 2 quotations%' then raise exception 'FAIL one quotation accepted above the limit without a reason: %', r; end if;
  perform public.pur_quote_choose(req3, q1, 'Only one supplier stocks this model (single source)');
  r := pg_temp.try(format($q$select public.pur_po_create('{"request_id":%s}')$q$, req3));
  if r not like '%percent above the approved estimate%' then raise exception 'FAIL an order far above the approved estimate: %', r; end if;
  perform pg_temp.su();

  -- ---- a small request with no approver in its chain, a rejection, a cancel
  perform pg_temp.act(ut1);
  req4 := public.pur_request_save('{"dept_name":"Library","purpose":"New shelves","lines":[{"description":"Shelf","qty":1,"est_rate":5000}]}'::jsonb);
  perform public.pur_request_submit(req4);
  perform pg_temp.su();
  select count(*) into n from ops.pur_step where request_id = req4 and status = 'skipped'; if n <> 1 then raise exception 'FAIL the HoD step is not skipped when the department has none (%)', n; end if;
  select status into st from ops.pur_request where id = req4; if st <> 'approved' then raise exception 'FAIL small request with no approver in the chain: %', st; end if;
  -- the head of department raises one himself: his own step is skipped, the principal decides
  perform pg_temp.act(uh);
  req5 := public.pur_request_save(jsonb_build_object('department_id', d1, 'purpose', 'Lab coats', 'lines', jsonb_build_array(jsonb_build_object('description', 'QA Lab coats', 'qty', 30, 'est_rate', 1000))));
  perform public.pur_request_submit(req5);
  perform pg_temp.su();
  select count(*) into n from ops.pur_step where request_id = req5 and status = 'pending'; if n <> 1 then raise exception 'FAIL HoD request: % pending steps (principal only)', n; end if;
  perform pg_temp.act(upr);
  perform public.pur_request_decide(req5, 'reject', 'Use the existing coats first');
  perform pg_temp.su();
  select status into st from ops.pur_request where id = req5; if st <> 'rejected' then raise exception 'FAIL rejected request: %', st; end if;
  perform pg_temp.act(uh);
  r := pg_temp.try(format($q$select public.pur_request_cancel(%s)$q$, req5));
  if r not like '%can no longer be cancelled%' then raise exception 'FAIL cancelled a rejected request: %', r; end if;
  perform pg_temp.su(); perform pg_temp.act(ut1);
  perform public.pur_request_cancel(req4, 'Not needed');
  perform pg_temp.su();

  -- ---- a college principal has no purchase screens (owner, 7 Dec); a school principal reads everything and changes nothing
  perform pg_temp.act(upr);
  if exists (select 1 from ops.pur_vendor) or exists (select 1 from ops.pur_po) then raise exception 'FAIL a college principal reads purchases'; end if;
  r := pg_temp.try($q$select public.pur_vendor_save('{"name":"QA Principal Vendor"}')$q$);
  if r not like '%Only the store desk%' then raise exception 'FAIL a college principal saved a vendor: %', r; end if;
  perform pg_temp.su();
  update public.school set institution_type = 'school' where id = s1;
  perform pg_temp.act(upr);
  select count(*) into n from ops.pur_vendor; if n <> 4 then raise exception 'FAIL the school principal sees % vendors', n; end if;
  select count(*) into n from ops.pur_po; if n <> 2 then raise exception 'FAIL the school principal sees % orders (one cancelled, one received)', n; end if;
  r := pg_temp.try($q$select public.pur_vendor_save('{"name":"QA Principal Vendor"}')$q$);
  if r not like '%Only the store desk%' then raise exception 'FAIL the school principal saved a vendor: %', r; end if;
  perform pg_temp.su();
  update public.school set institution_type = 'college' where id = s1;

  -- ---- the other school sees and touches nothing of school one
  perform pg_temp.act(uo2);
  if exists (select 1 from ops.pur_vendor) or exists (select 1 from ops.pur_request) or exists (select 1 from ops.pur_request_line) or exists (select 1 from ops.pur_step)
     or exists (select 1 from ops.pur_quote) or exists (select 1 from ops.pur_quote_line) or exists (select 1 from ops.pur_po) or exists (select 1 from ops.pur_po_line)
     or exists (select 1 from ops.pur_grn) or exists (select 1 from ops.pur_grn_line) or exists (select 1 from ops.store_issue)
     or exists (select 1 from ops.store_return) or exists (select 1 from ops.pur_slab) then raise exception 'FAIL school two sees school one''s purchase rows'; end if;
  r := pg_temp.try(format($q$select public.pur_request_decide(%s, 'approve')$q$, req5));
  if r not like '%not waiting%' then raise exception 'FAIL school two decided school one''s request: %', r; end if;
  r := pg_temp.try(format($q$select public.pur_po_create('{"request_id":%s}')$q$, req));
  if r not like '%could not be found%' then raise exception 'FAIL school two made an order for school one''s request: %', r; end if;
  r := pg_temp.try(format($q$select public.pur_grn_create('{"po_id":%s,"lines":[{"po_line_id":%s,"accepted":1}]}')$q$, po, pol1));
  if r not like '%could not be found%' then raise exception 'FAIL school two received goods on school one''s order: %', r; end if;
  r := pg_temp.try(format($q$select public.pur_issue_create('{"item_id":%s,"qty":1,"dept_name":"X","to_name":"Y"}')$q$, it_paper));
  if r not like '%Choose an item%' then raise exception 'FAIL school two issued school one''s stock: %', r; end if;
  r := pg_temp.try(format($q$select public.pur_issue_return(%s, 1, 'good')$q$, iss));
  if r not like '%could not be found%' then raise exception 'FAIL school two took a return on school one''s issue: %', r; end if;
  r := pg_temp.try(format($q$select public.pur_vendor_status(%s, 'blacklisted', 'because')$q$, v1));
  if r not like '%could not be found%' then raise exception 'FAIL school two blacklisted school one''s vendor: %', r; end if;
  perform pg_temp.su();
  select count(*) into n from ops.pur_counter where school_id = s2; if n <> 0 then raise exception 'FAIL school two used numbers it never made'; end if;

  raise notice 'test-0850 OK: flow, approval chain, receipt into stock, issue and returns, refusals, visibility and school isolation';
end $$;

-- =====================================================================================================================
-- Part 2: editions, the store request (merged flow), the old per-store requests, and the Finance bill (books off, then on)
-- =====================================================================================================================
create function pg_temp.actf(p_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', p_uid, 'aal', 'aal2', 'session_id', gen_random_uuid(),
          'amr', jsonb_build_array(jsonb_build_object('method', 'totp')))::text, true);
  perform set_config('request.headers', '{}', true); perform set_config('role', 'postgres', true);
end $$;

do $$
#variable_conflict use_variable
declare
  s1 bigint; s2 bigint; a1 uuid; f1 uuid := gen_random_uuid(); fx uuid := gen_random_uuid();
  uo1 uuid; uk uuid; ut1 uuid; ut2 uuid; uf uuid := gen_random_uuid(); ufh uuid := gen_random_uuid();
  t2 bigint; d1 bigint; store bigint; rq bigint; rq2 bigint; po_id bigint; v1 bigint; pty bigint; pty2 bigint; b1 bigint; b2 bigint; vch bigint; vch2 bigint; pay bigint;
  r text; n int; v numeric; st text; j jsonb; legacy bigint; acc_exp bigint; bank bigint; uni bigint; k int;
begin
  select id into s1 from public.school where slug = 'sample-qa-0850-one'; select id into s2 from public.school where slug = 'sample-qa-0850-two';
  select id into uo1 from auth.users where email = 'qa-0850-o1@example.com'; select id into uk from auth.users where email = 'qa-0850-k@example.com';
  select id into ut1 from auth.users where email = 'qa-0850-t1@example.com'; select id into ut2 from auth.users where email = 'qa-0850-t2@example.com';
  select id into t2 from public.staff where email = 'qa-0850-t2@example.com'; select id into d1 from public.department where school_id = s1 and code = 'QA50';

  -- ---- editions: the chain and the titles follow the institution
  update public.school set institution_type = 'school' where id = s1;  -- part 1 ran it as a college
  -- in a school, positions carry no access: the store keeper holds the Operations inventory grant instead
  insert into ops.ops_role_grant (school_id, staff_id, role) select s1, id, 'inventory_head' from public.staff where email = 'qa-0850-k@example.com';
  if ops._pur_edition(s1) <> 'school' then raise exception 'FAIL edition of a school: %', ops._pur_edition(s1); end if;
  if ops._pur_chain(s2, 100) <> '{}'::text[] then raise exception 'FAIL approval must be off by default'; end if;
  insert into ops.pur_setting (school_id, approvals_on) values (s2, true) on conflict (school_id) do update set approvals_on = true;
  if ops._pur_chain(s2, 100) <> array['store_head', 'head'] or ops._pur_chain(s2, 60000) <> array['store_head', 'head', 'management'] then
    raise exception 'FAIL school default chain: % / %', ops._pur_chain(s2, 100), ops._pur_chain(s2, 60000); end if;
  if exists (select 1 from jsonb_array_elements(ops._pur_default_slabs(s2)) x, jsonb_array_elements_text(x -> 'chain') c where c in ('dept_head', 'dean', 'registrar', 'finance_head')) then
    raise exception 'FAIL a school default has a HoD, dean, registrar or finance step'; end if;
  if exists (select 1 from unnest(array['college', 'university']) e, jsonb_array_elements(ops._pur_default_slabs(s2)) x, jsonb_array_elements_text(x -> 'chain') c where c in ('dept_head', 'dean')) then
    raise exception 'FAIL a default chain has an academic head'; end if;
  if ops._pur_title(s2, 'head') <> 'Principal' or ops._pur_title(s2, 'management') <> 'Management or trust' then raise exception 'FAIL school titles'; end if;
  update public.school set institution_type = 'college' where id = s2;
  if ops._pur_edition(s2) <> 'college' or ops._pur_chain(s2, 100) <> array['store_head'] or ops._pur_chain(s2, 100000) <> array['store_head', 'finance_head']
     or ops._pur_chain(s2, 900000) <> array['store_head', 'finance_head', 'management'] then raise exception 'FAIL college default chain'; end if;
  if (ops._pur_rules(s2) ->> 'quote_min')::int <> 3 or (ops._pur_rules(s1) ->> 'quote_min')::int <> 2 then raise exception 'FAIL quotation rule per edition'; end if;
  begin
    insert into public.university (name, slug) values ('Sample - QA 0850 University', 'sample-qa-0850-uni') returning id into uni;
    update public.school set university_id = uni where id = s2;
    if ops._pur_edition(s2) <> 'university' or ops._pur_chain(s2, 2000000) <> array['store_head', 'registrar', 'finance_head', 'head']
       or ops._pur_title(s2, 'head') <> 'Vice-Chancellor' then raise exception 'FAIL university default chain or titles'; end if;
  exception when undefined_table or undefined_column or not_null_violation or check_violation then raise notice 'university part skipped (no university row could be made here)'; end;
  -- the institution's own title wins; its own slabs win over the edition's
  if ops._pur_title(s1, 'dept_head') <> 'QA Head of Department' then raise exception 'FAIL own title of a level: %', ops._pur_title(s1, 'dept_head'); end if;
  perform pg_temp.act(uk);
  j := public.pur_levels();
  if j ->> 'edition' <> 'school' or (j -> 'own_slabs')::text <> 'true' or jsonb_array_length(j -> 'slabs') <> 3 or j -> 'titles' ->> 'dept_head' <> 'QA Head of Department' then raise exception 'FAIL pur_levels: %', j; end if;
  perform pg_temp.su();

  -- ---- a store request (the merged flow): store staff raise it; a teacher who does not work at the store cannot
  select app.ops_main_unit(s1, 'store') into store;
  insert into ops.ops_unit_staff (school_id, unit_id, staff_id, unit_role) values (s1, store, t2, 'staff');
  perform pg_temp.act(ut1);
  r := pg_temp.try(format($q$select public.pur_request_save('{"store_unit_id":%s,"purpose":"Mess flour","lines":[{"description":"Flour","qty":10,"est_rate":40}]}')$q$, store));
  if r not like '%do not work at this store%' then raise exception 'FAIL a teacher raised a store request: %', r; end if;
  perform pg_temp.su(); perform pg_temp.act(ut2);
  rq := public.pur_request_save(format($q$ {"store_unit_id":%s,"purpose":"Stock up the store","lines":[{"description":"QA Brooms","qty":10,"est_rate":120}]} $q$, store)::jsonb);
  perform public.pur_request_submit(rq);
  select count(*) into n from ops.pur_request where id = rq; if n <> 1 then raise exception 'FAIL the store staff member does not see the store request'; end if;
  perform pg_temp.su();
  select status into st from ops.pur_request where id = rq; if st <> 'approved' then raise exception 'FAIL a small store request with nobody to approve in its chain should go through: %', st; end if;
  select count(*) into n from ops.pur_step where request_id = rq and status = 'skipped'; if n <> 1 then raise exception 'FAIL the HoD step of a store request is not skipped (%)', n; end if;
  perform pg_temp.act(ut1);
  if exists (select 1 from ops.pur_request where id = rq) then raise exception 'FAIL a teacher outside the store sees the store request'; end if;
  perform pg_temp.su();

  -- ---- the old per-store requests are copied once into the new flow; the old table is no longer writable
  perform pg_temp.actf(ut2);
  insert into ops.inventory_purchase_request (school_id, store_unit_id, item_name, qty, unit, est_cost, reason) values (s1, store, 'QA Old Chalk', 20, 'box', 400, 'Old style') returning id into legacy;
  perform pg_temp.su();
  n := ops._pur_backfill_legacy(); if n < 1 then raise exception 'FAIL legacy copy made % rows', n; end if;
  select r2.status, r2.est_total into st, v from ops.pur_request r2 where r2.legacy_id = legacy;
  if st is null then raise exception 'FAIL the old request was not copied'; end if;
  if v <> 400 then raise exception 'FAIL old estimate copied as %', v; end if;
  select count(*) into n from ops.pur_request_line l join ops.pur_request r2 on r2.id = l.request_id where r2.legacy_id = legacy and l.description = 'QA Old Chalk' and l.qty = 20;
  if n <> 1 then raise exception 'FAIL old request line'; end if;
  if ops._pur_backfill_legacy() <> 0 then raise exception 'FAIL the legacy copy ran twice'; end if;
  perform pg_temp.act(ut2);
  r := pg_temp.try(format($q$update ops.inventory_purchase_request set reason = 'x' where id = %s$q$, legacy));
  if r not like '%permission denied%' then raise exception 'FAIL the old table is still writable: %', r; end if;
  perform pg_temp.su();

  -- ---- Eternity Finance: the vendor bill against the PO. Books OFF first (Finance Basic), then books on.
  select id into v1 from ops.pur_vendor where school_id = s1 and name = 'QA Alpha Traders';
  select id into po_id from ops.pur_po where school_id = s1 and status = 'received' limit 1;
  a1 := core.account_of_school(s1);
  insert into core.subscription (org_id, product_code, status)
  select sc.org_id, 'campustwin', 'active' from public.school sc where sc.id = s1
     and not exists (select 1 from core.subscription x where x.org_id = sc.org_id and x.product_code = 'campustwin' and core.sub_live(x.status));
  insert into core.organisation (id, name, account_id) values (f1, 'QA 0850 Books', a1);
  insert into core.subscription (org_id, product_code, status) values (f1, 'finance', 'active');
  insert into core.organisation (id, name) values (fx, 'QA 0850 Other Books');
  insert into core.subscription (org_id, product_code, status) values (fx, 'finance', 'active');
  insert into core.membership (org_id, user_id, role, status) values (f1, uo1, 'owner', 'active');
  insert into auth.users (id, email, aud, role) values (uf, 'qa-0850-fa@example.com', 'authenticated', 'authenticated'), (ufh, 'qa-0850-fv@example.com', 'authenticated', 'authenticated');
  insert into fin.role_grant (org_id, user_id, role) values (f1, uf, 'accountant'), (f1, ufh, 'viewer');
  if fin.po_books_on(f1) then raise exception 'FAIL books reported on before set-up'; end if;
  if not exists (select 1 from fin._po_schools(f1) s where s = s1) then raise exception 'FAIL the campus is not routed to its Finance books'; end if;
  perform pg_temp.actf(uf);
  select count(*) into n from fin.po_list(f1) x where x.po_id = po_id and x.status = 'received'; if n <> 1 then raise exception 'FAIL Finance does not list the order (%)', n; end if;
  r := pg_temp.try(format($q$select fin.po_list(%L)$q$, fx));
  if r not like '%cannot read%' then raise exception 'FAIL another organisation read the orders: %', r; end if;
  -- books off: bill number, date, amount; paid with a reference
  r := pg_temp.try(format($q$select fin.po_bill_save(%L, '{"po_id":%s,"bill_no":"","bill_date":"%s","amount":100}')$q$, f1, po_id, current_date));
  if r not like '%bill number%' then raise exception 'FAIL a bill without a number: %', r; end if;
  r := pg_temp.try(format($q$select fin.po_bill_save(%L, '{"po_id":%s,"bill_no":"X1","bill_date":"%s","amount":100}')$q$, f1, po_id, current_date + 3));
  if r not like '%not in the future%' then raise exception 'FAIL a future bill date: %', r; end if;
  r := pg_temp.try(format($q$select fin.po_bill_save(%L, '{"po_id":%s,"bill_no":"X1","bill_date":"%s","amount":9999999}')$q$, f1, po_id, current_date));
  if r not like '%above the order value%' and r not like '%Enter the bill amount%' then raise exception 'FAIL a bill far above the order: %', r; end if;
  b1 := fin.po_bill_save(f1, jsonb_build_object('po_id', po_id, 'bill_no', 'INV-2201', 'bill_date', current_date, 'amount', 5000));
  r := pg_temp.try(format($q$select fin.po_bill_save(%L, '{"po_id":%s,"bill_no":"inv-2201","bill_date":"%s","amount":10}')$q$, f1, po_id, current_date));
  if r not like '%already recorded%' then raise exception 'FAIL duplicate bill number: %', r; end if;
  r := pg_temp.try(format($q$select fin.po_bill_pay(%L, %s, '', current_date)$q$, f1, b1));
  if r not like '%payment reference%' then raise exception 'FAIL paid without a reference: %', r; end if;
  perform pg_temp.actf(ufh);
  r := pg_temp.try(format($q$select fin.po_bill_save(%L, '{"po_id":%s,"bill_no":"V1","bill_date":"%s","amount":10}')$q$, f1, po_id, current_date));
  if r not like '%cannot record%' then raise exception 'FAIL a viewer recorded a bill: %', r; end if;
  r := pg_temp.try(format($q$select fin.po_bill_pay(%L, %s, 'UTR1234', current_date)$q$, f1, b1));
  if r not like '%cannot mark%' then raise exception 'FAIL a viewer marked a bill paid: %', r; end if;
  perform pg_temp.actf(uf);
  perform fin.po_bill_pay(f1, b1, 'UTR12345', current_date);
  r := pg_temp.try(format($q$select fin.po_bill_pay(%L, %s, 'UTR12345', current_date)$q$, f1, b1));
  if r not like '%already marked paid%' then raise exception 'FAIL paid twice: %', r; end if;
  r := pg_temp.try(format($q$select fin.po_bill_delete(%L, %s)$q$, f1, b1));
  if r not like '%unpaid bill%' then raise exception 'FAIL removed a paid bill: %', r; end if;
  select paid::text into st from fin.po_bill_list(f1) where id = b1;
  if st <> 'true' then raise exception 'FAIL the paid bill reads as %', st; end if;
  -- Operations sees the bill and payment status of its own orders only
  perform pg_temp.su(); perform pg_temp.act(uk);
  select bills, billed, paid into n, v, k from public.pur_bill_status(array[po_id]) limit 1;
  if n <> 1 or v <> 5000 then raise exception 'FAIL the store sees bills %, billed %', n, v; end if;
  perform pg_temp.su(); perform pg_temp.act(ut1);
  if exists (select 1 from public.pur_bill_status(array[po_id])) then raise exception 'FAIL a teacher reads bill status'; end if;
  perform pg_temp.su(); perform pg_temp.actf(uf);
  -- link the order's vendor to a Finance vendor (made from the vendor's details); again is the same one
  pty := fin.po_vendor_link_save(f1, v1);
  if pty is null or fin.po_vendor_link_save(f1, v1) <> pty then raise exception 'FAIL vendor link'; end if;
  if (select party_id from fin.po_vendors(f1) where vendor_id = v1) <> pty then raise exception 'FAIL linked vendor not listed'; end if;
  if (select gstin from fin.party where id = pty) <> '27AAPFU0939F1ZV' then raise exception 'FAIL the Finance vendor lacks the GSTIN'; end if;
  -- cancelling an order with a bill is refused in Operations
  perform pg_temp.su();

  -- books ON: the bill is Finance's own purchase bill, linked
  perform pg_temp.actf(uo1); perform fin.setup(f1, '29', null);
  perform pg_temp.su();
  if not fin.po_books_on(f1) then raise exception 'FAIL books not on after set-up'; end if;
  perform pg_temp.actf(uf);
  r := pg_temp.try(format($q$select fin.po_bill_save(%L, '{"po_id":%s,"bill_no":"M1","bill_date":"%s","amount":10}')$q$, f1, po_id, current_date));
  if r not like '%Bills first%' then raise exception 'FAIL a typed bill while the books are on: %', r; end if;
  perform pg_temp.su();
  select id into acc_exp from fin.account where org_id = f1 and not is_group and active and code like '5%' order by code limit 1;
  select id into bank from fin.account where org_id = f1 and code = '1121';
  insert into fin.voucher (org_id, kind, date, party_id, reference) values (f1, 'purchase_bill', current_date, pty, 'ALPHA/77') returning id into vch;
  insert into fin.voucher_item (org_id, voucher_id, line_no, description, account_id, qty, rate, tax_rate) values (f1, vch, 1, 'QA paper', acc_exp, 1, 1500, 0);
  perform pg_temp.actf(uf);
  r := pg_temp.try(format($q$select fin.po_bill_save(%L, '{"po_id":%s,"voucher_id":%s}')$q$, f1, po_id, vch));
  if r not like '%posted purchase bill%' then raise exception 'FAIL an unposted bill linked: %', r; end if;
  perform fin.post_voucher(vch);
  b2 := fin.po_bill_save(f1, jsonb_build_object('po_id', po_id, 'voucher_id', vch));
  perform pg_temp.su();
  select amount, bill_no into v, r from fin.po_bill where id = b2; if v <> 1500 or r <> 'ALPHA/77' then raise exception 'FAIL linked bill read %, %', v, r; end if;
  perform pg_temp.actf(uf);
  r := pg_temp.try(format($q$select fin.po_bill_save(%L, '{"po_id":%s,"voucher_id":%s}')$q$, f1, po_id, vch));
  if r not like '%already recorded%' then raise exception 'FAIL the same Finance bill linked twice: %', r; end if;
  r := pg_temp.try(format($q$select fin.po_bill_pay(%L, %s, 'UTR55555', current_date)$q$, f1, b2));
  if r not like '%pay it in Payments%' then raise exception 'FAIL a linked bill marked paid by hand: %', r; end if;
  if (select paid from fin.po_bill_list(f1) where id = b2) then raise exception 'FAIL an unpaid Finance bill reads as paid'; end if;
  -- another vendor's bill cannot be linked to this order
  perform pg_temp.su();
  insert into fin.party (org_id, kind, name) values (f1, 'vendor', 'QA Someone Else') returning id into pty2;
  insert into fin.voucher (org_id, kind, date, party_id, reference) values (f1, 'purchase_bill', current_date, pty2, 'ELSE/1') returning id into vch2;
  insert into fin.voucher_item (org_id, voucher_id, line_no, description, account_id, qty, rate, tax_rate) values (f1, vch2, 1, 'QA other', acc_exp, 1, 100, 0);
  perform pg_temp.actf(uf); perform fin.post_voucher(vch2);
  r := pg_temp.try(format($q$select fin.po_bill_save(%L, '{"po_id":%s,"voucher_id":%s}')$q$, f1, po_id, vch2));
  if r not like '%another vendor%' then raise exception 'FAIL another vendor''s bill linked: %', r; end if;
  -- pay the Finance bill in Payments (a payment voucher matched to it): the status follows
  perform pg_temp.su();
  insert into fin.voucher (org_id, kind, date, party_id, amount, cash_account_id) values (f1, 'payment', current_date, pty, 1500, bank) returning id into pay;
  insert into fin.allocation (org_id, voucher_id, against_id, amount) values (f1, pay, vch, 1500);
  perform pg_temp.actf(uf); perform fin.post_voucher(pay);
  if not (select paid from fin.po_bill_list(f1) where id = b2) then raise exception 'FAIL the Finance bill does not read as paid after its payment'; end if;
  perform pg_temp.su();
  -- an order that has bills cannot be cancelled in Operations (it is received, so it is refused either way)
  perform pg_temp.act(uk);
  r := pg_temp.try(format($q$select public.pur_po_cancel(%s, 'Too late')$q$, po_id));
  if r not like '%received against this order%' and r not like '%bill is recorded%' then raise exception 'FAIL cancelled an order with receipts and bills: %', r; end if;
  perform pg_temp.su();

  raise notice 'test-0850 part 2 OK: editions, merged store request, legacy copy, Finance bill (books off and on)';
end $$;
rollback;
