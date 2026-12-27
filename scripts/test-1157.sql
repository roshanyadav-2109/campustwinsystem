-- Self-test for 1157 (Operations keeps every column of an earlier file). Rolled back. Any failure raises 'FAIL ...'.
-- Two institutions, two stores, role visibility, Aadhaar and password, the same file twice, nothing lost.
begin;
create or replace function pg_temp.act_as(p_user uuid, p_email text, p_slug text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated', 'email', p_email)::text, true),
         set_config('request.headers', json_build_object('x-campustwin-school', p_slug)::text, true);
$$;
do $$
declare
  v1 bigint; v2 bigint; uk uuid := gen_random_uuid(); uo uuid := gen_random_uuid(); ux uuid := gen_random_uuid(); ut uuid := gen_random_uuid();
  sk bigint; so bigint; sx bigint; st bigint; lib bigint; store bigint; other bigint; b1 bigint; c1 bigint; i1 bigint; d bigint;
  f1 bigint; f2 bigint; r jsonb; n int;
begin
  insert into public.school (name, slug, is_sample) values ('Sample — keep ops one', 'sample-keep-ops-one', true) returning id into v1;
  insert into public.school (name, slug, is_sample) values ('Sample — keep ops two', 'sample-keep-ops-two', true) returning id into v2;
  insert into public.staff (school_id, full_name, email, role) values (v1, 'QA Keeper', 'qa-1157-k@example.com', 'support') returning id into sk;
  insert into public.staff (school_id, full_name, email, role) values (v1, 'QA Other Keeper', 'qa-1157-o@example.com', 'support') returning id into so;
  insert into public.staff (school_id, full_name, email, role) values (v1, 'QA Teacher', 'qa-1157-t@example.com', 'subject_teacher') returning id into st;
  insert into public.staff (school_id, full_name, email, role) values (v2, 'QA Elsewhere', 'qa-1157-x@example.com', 'support') returning id into sx;
  insert into auth.users (id, email, aud, role) values (uk, 'qa-1157-k@example.com', 'authenticated', 'authenticated'), (uo, 'qa-1157-o@example.com', 'authenticated', 'authenticated'),
    (ut, 'qa-1157-t@example.com', 'authenticated', 'authenticated'), (ux, 'qa-1157-x@example.com', 'authenticated', 'authenticated');
  insert into public.profile (id, role, full_name, school_id, staff_id) values (uk, 'staff', 'QA Keeper', v1, sk), (uo, 'staff', 'QA Other Keeper', v1, so),
    (ut, 'staff', 'QA Teacher', v1, st), (ux, 'staff', 'QA Elsewhere', v2, sx);
  insert into ops.ops_unit (school_id, kind, name) values (v1, 'library', 'QA Library') returning id into lib;
  insert into ops.ops_unit (school_id, kind, name) values (v1, 'store', 'QA Store') returning id into store;
  insert into ops.ops_unit (school_id, kind, name) values (v1, 'store', 'QA Other Store') returning id into other;
  insert into ops.ops_unit_staff (school_id, unit_id, staff_id, unit_role) values (v1, lib, sk, 'staff'), (v1, store, sk, 'staff'), (v1, other, so, 'staff');
  insert into ops.library_book (school_id, accession_no, title, author, category, library_branch_id) values (v1, 'QA-B1', 'QA Title', 'QA Author', 'General', lib) returning id into b1;

  perform pg_temp.act_as(uk, 'qa-1157-k@example.com', 'sample-keep-ops-one'); set local role authenticated;
  -- the existing imports add the records, then the file is kept
  perform public.ops_inv_import(store, '[{"name":"QA Paper","unit":"ream"}]');
  perform public.ops_lib_rfid_import(lib, 'tags.csv', '[{"accession":"QA-B1","tag":"QATAG0001","copy_no":"1"}]');
  f1 := public.ops_import_open(store, 'items', 'old-stock.csv', '["Item","Supplier","Adhar No","Password"]', '["name","extra","extra","out"]');
  r := public.ops_import_keep(f1, '[{"line":2,"saved":true,"name":"QA Paper","raw":["QA Paper","QA Traders","1234 5678 9012","abc123"],"extras":[{"heading":"Supplier","value":"QA Traders"},{"heading":"Adhar No","value":"1234 5678 9012"},{"heading":"Password","value":"abc123"}]},
    {"line":3,"saved":false,"note":"No item name","name":"","raw":["","x","",""],"extras":[{"heading":"Supplier","value":"x"}]}]');
  if (r ->> 'details')::int <> 2 then raise exception 'FAIL 1: %', r; end if;
  if (select count(*) from ops.kept_row where file_id = f1) <> 2 then raise exception 'FAIL 1: rows not all kept'; end if;
  if (select raw ->> 2 from ops.kept_row where file_id = f1 and line = 2) <> 'XXXX XXXX 9012' or (select raw ->> 3 from ops.kept_row where file_id = f1 and line = 2) <> '' then
    raise exception 'FAIL 2: Aadhaar or password kept in the row'; end if;
  select id into i1 from ops.inventory_item where store_unit_id = store and name = 'QA Paper';
  if (select value from ops.kept_detail where item_id = i1 and heading = 'Adhar No') <> 'XXXX XXXX 9012' then raise exception 'FAIL 2: Aadhaar kept in the detail'; end if;
  r := public.ops_import_keep(f1, '[{"line":2,"saved":true,"name":"QA Paper","raw":["QA Paper","QA Traders"],"extras":[{"heading":"Supplier","value":"QA Traders"}]}]');
  if (r ->> 'details')::int <> 0 then raise exception 'FAIL 3: same file twice %', r; end if;

  f2 := public.ops_import_open(lib, 'books', 'old-books.csv', '["Acc","Title","Price"]', '["accession","title","extra"]');
  r := public.ops_import_keep(f2, '[{"line":2,"saved":true,"accession":"QA-B1","title":"QA Title","raw":["QA-B1","QA Title","250"],"extras":[{"heading":"Price","value":"250"}]},
    {"line":3,"saved":true,"accession":"QA-B1","title":"Another Book","raw":["QA-B1","Another Book","999"],"extras":[{"heading":"Price","value":"999"}]}]');
  if (select value from ops.kept_detail where book_id = b1) <> '250' then raise exception 'FAIL 4: another book''s price landed'; end if;
  f2 := public.ops_import_open(lib, 'tags', 'tags.csv', '["Acc","Tag","Vendor"]', '["accession","tag","extra"]');
  perform public.ops_import_keep(f2, '[{"line":2,"saved":true,"accession":"QA-B1","tag":"QATAG0001","raw":["QA-B1","QATAG0001","QA Vendor"],"extras":[{"heading":"Vendor","value":"QA Vendor"}]}]');
  select id into c1 from ops.library_copy where book_id = b1 and copy_no = 1;
  if (select value from ops.kept_detail where copy_id = c1) <> 'QA Vendor' then raise exception 'FAIL 5: copy detail'; end if;
  perform public.ops_import_map_save(store, 'items', '{"supplier":"extra"}');

  -- another store's staff, a teacher, another institution
  reset role; perform pg_temp.act_as(uo, 'qa-1157-o@example.com', 'sample-keep-ops-one'); set local role authenticated;
  if exists (select 1 from ops.kept_detail) or exists (select 1 from ops.kept_file) or exists (select 1 from ops.kept_row) then raise exception 'FAIL 6: another store sees'; end if;
  begin perform public.ops_import_keep(f1, '[]'); raise exception 'FAIL 6: wrote into another file'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform public.ops_detail_save('item', i1, '{}'); raise exception 'FAIL 6: saved another store'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform public.ops_import_open(store, 'items', 'x', '[]', '[]'); raise exception 'FAIL 6: opened for another store'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role; perform pg_temp.act_as(ut, 'qa-1157-t@example.com', 'sample-keep-ops-one'); set local role authenticated;
  if exists (select 1 from ops.kept_detail) or exists (select 1 from ops.kept_row) or exists (select 1 from ops.import_map) then raise exception 'FAIL 7: a teacher sees'; end if;
  reset role; perform pg_temp.act_as(ux, 'qa-1157-x@example.com', 'sample-keep-ops-two'); set local role authenticated;
  if exists (select 1 from ops.kept_detail) or exists (select 1 from ops.kept_file) or exists (select 1 from ops.import_map) then raise exception 'FAIL 8: another institution sees'; end if;
  begin perform public.ops_detail_save('item', i1, '{}'); raise exception 'FAIL 8: saved'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform public.ops_import_open(store, 'items', 'x', '[]', '[]'); raise exception 'FAIL 8: opened'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;

  reset role; perform pg_temp.act_as(uk, 'qa-1157-k@example.com', 'sample-keep-ops-one'); set local role authenticated;
  select id into d from ops.kept_detail where item_id = i1 and heading = 'Supplier';
  n := public.ops_detail_save('item', i1, jsonb_build_object(d::text, ''));
  if n <> 1 or exists (select 1 from ops.kept_detail where id = d) then raise exception 'FAIL 9: remove'; end if;
  f1 := public.ops_import_open(store, 'items', 'old-stock.csv', '["Item","Supplier"]', '["name","extra"]');
  perform public.ops_import_keep(f1, '[{"line":2,"saved":true,"name":"QA Paper","raw":["QA Paper","QA Traders"],"extras":[{"heading":"Supplier","value":"QA Traders"}]}]');
  if exists (select 1 from ops.kept_detail where id = d) then raise exception 'FAIL 9: removed detail came back'; end if;
  reset role;
  if has_function_privilege('anon', 'public.ops_import_keep(bigint,jsonb)', 'execute')
     or has_table_privilege('authenticated', 'ops.kept_detail', 'insert') then raise exception 'FAIL 10: grants'; end if;
  raise notice 'test-1157 OK';
end $$;
rollback;
